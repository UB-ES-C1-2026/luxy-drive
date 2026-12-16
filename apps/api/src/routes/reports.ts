import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireRole, requireUser, sameOrigin } from "../auth/session";

const params = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

const reportBody = z.object({ reason: z.string().trim().min(10).max(500) });

// US-030.b: anyone with a session reports a published listing for an admin to review.
// Reporting never hides it by itself. Mounted after `experiences`, with its middlewares on
// the route, so the public GET routes stay public.
export const experienceReports = new Hono<AuthEnv>().post(
  "/:id/report",
  sameOrigin,
  requireUser,
  zValidator("param", params, (result, c) => {
    if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
  }),
  zValidator("json", reportBody, (result, c) => {
    if (!result.success) return c.json({ error: "invalid_reason" } as const, 400);
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    const { reason } = c.req.valid("json");
    const now = Math.floor(Date.now() / 1000);
    try {
      // Only a listing people can see: published and not hidden already.
      const row = await c.env.DB.prepare(
        `INSERT INTO reports (experience_id, reporter_id, reason, created_at)
         SELECT id, ?, ?, ? FROM experiences
         WHERE id = ? AND published = 1 AND hidden_at IS NULL
         RETURNING id, experience_id, reason, status, created_at`,
      )
        .bind(c.get("user").id, reason, now, id)
        .first<{
          id: number;
          experience_id: number;
          reason: string;
          status: "pending";
          created_at: number;
        }>();
      if (!row) return c.json({ error: "not_found" } as const, 404);
      return c.json(
        {
          id: row.id,
          experienceId: row.experience_id,
          reason: row.reason,
          status: row.status,
          createdAt: new Date(row.created_at * 1000).toISOString(),
        },
        201,
      );
    } catch (error) {
      if (String(error).includes("UNIQUE constraint failed")) {
        return c.json({ error: "already_reported" } as const, 409);
      }
      return c.json({ error: "internal_error" } as const, 500);
    }
  },
);

// US-030.b: an admin reviews the reports and hides the listing or dismisses the report.
type ReportStatus = "pending" | "hidden" | "dismissed";

type ReportRow = {
  id: number;
  experience_id: number;
  experience_title: string | null;
  reporter_name: string | null;
  reason: string;
  status: ReportStatus;
  created_at: number;
  resolved_at: number | null;
  hidden_reason: string | null;
};

const resolveBody = z.object({
  status: z.enum(["hidden", "dismissed"]),
  reason: z.string().trim().max(500).optional(),
});

const toIso = (seconds: number) => new Date(seconds * 1000).toISOString();

function toReport(row: ReportRow) {
  return {
    id: row.id,
    experienceId: row.experience_id,
    experienceTitle: row.experience_title,
    reporterName: row.reporter_name,
    reason: row.reason,
    status: row.status,
    createdAt: toIso(row.created_at),
    resolvedAt: row.resolved_at === null ? null : toIso(row.resolved_at),
    hiddenReason: row.hidden_reason,
  };
}

// LEFT JOIN: reports has no foreign keys, so the listing or the reporter may be gone.
const REPORT_SELECT = `SELECT reports.id, reports.experience_id,
         experiences.title AS experience_title, users.name AS reporter_name,
         reports.reason, reports.status, reports.created_at, reports.resolved_at,
         experiences.hidden_reason
  FROM reports
  LEFT JOIN experiences ON experiences.id = reports.experience_id
  LEFT JOIN users ON users.id = reports.reporter_id`;

export const adminReports = new Hono<AuthEnv>()
  .use(sameOrigin, requireUser, requireRole("admin"))
  .get("/", async (c) => {
    try {
      const { results } = await c.env.DB.prepare(
        `${REPORT_SELECT}
         ORDER BY CASE WHEN reports.status = 'pending' THEN 0 ELSE 1 END,
                  reports.created_at DESC, reports.id DESC`,
      ).all<ReportRow>();

      return c.json(results.map(toReport), 200);
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  .patch(
    "/:id",
    zValidator("param", params, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    zValidator("json", resolveBody, (result, c) => {
      if (result.success) return;
      const field = result.error.issues[0]?.path[0];
      if (field === "reason") return c.json({ error: "invalid_reason" } as const, 400);
      return c.json({ error: "invalid_status" } as const, 400);
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { status, reason } = c.req.valid("json");
      // Hiding a listing always needs a reason; dismissing a report does not.
      if (status === "hidden" && (!reason || reason.length === 0)) {
        return c.json({ error: "invalid_reason" } as const, 400);
      }
      const now = Math.floor(Date.now() / 1000);
      try {
        const db = c.env.DB;
        const pendingListing =
          "SELECT experience_id FROM reports WHERE id = ? AND status = 'pending'";
        const statements =
          status === "hidden"
            ? [
                db
                  .prepare(
                    `UPDATE experiences SET hidden_at = ?, hidden_reason = ?
                 WHERE id = (${pendingListing}) AND hidden_at IS NULL`,
                  )
                  .bind(now, reason, id),
                db
                  .prepare(
                    `UPDATE reports SET status = 'hidden', resolved_at = ?
                 WHERE experience_id = (${pendingListing}) AND status = 'pending'
                   AND EXISTS (SELECT 1 FROM experiences WHERE id = reports.experience_id AND hidden_at IS NOT NULL)`,
                  )
                  .bind(now, id),
              ]
            : [
                db
                  .prepare(
                    "UPDATE reports SET status = 'dismissed', resolved_at = ? WHERE id = ? AND status = 'pending'",
                  )
                  .bind(now, id),
              ];
        const results = await db.batch(statements);
        if (!results.at(-1)?.meta.changes) {
          const existing = await db.prepare("SELECT 1 FROM reports WHERE id = ?").bind(id).first();
          if (!existing) return c.json({ error: "not_found" } as const, 404);
          return c.json({ error: "already_resolved" } as const, 409);
        }

        const updated = await c.env.DB.prepare(`${REPORT_SELECT} WHERE reports.id = ?`)
          .bind(id)
          .first<ReportRow>();

        if (!updated) return c.json({ error: "internal_error" } as const, 500);
        return c.json(toReport(updated), 200);
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );
