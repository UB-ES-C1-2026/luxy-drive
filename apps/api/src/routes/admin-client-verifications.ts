import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireRole, requireUser, sameOrigin } from "../auth/session";

type VerificationStatus = "pending" | "verified" | "rejected";

type QueueRow = {
  user_id: number;
  user_name: string | null;
  full_name: string;
  document_number: string;
  birth_date: string;
  status: VerificationStatus;
  reason: string | null;
  submitted_at: number;
  resolved_at: number | null;
};

const clientIdParam = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

const resolveBody = z.object({
  status: z.enum(["verified", "rejected"]),
  reason: z.string().trim().max(500).optional(),
});

const toIso = (seconds: number) => new Date(seconds * 1000).toISOString();

// Only an admin sees the (fictitious) identity data, to compare it before deciding.
function toQueueItem(row: QueueRow) {
  return {
    id: row.user_id,
    name: row.user_name,
    fullName: row.full_name,
    documentNumber: row.document_number,
    birthDate: row.birth_date,
    status: row.status,
    reason: row.reason,
    submittedAt: toIso(row.submitted_at),
    resolvedAt: row.resolved_at === null ? null : toIso(row.resolved_at),
  };
}

// LEFT JOIN: client_verifications has no foreign key to users.
const QUEUE_SELECT = `SELECT client_verifications.user_id, users.name AS user_name,
         client_verifications.full_name, client_verifications.document_number,
         client_verifications.birth_date, client_verifications.status,
         client_verifications.reason, client_verifications.submitted_at,
         client_verifications.resolved_at
  FROM client_verifications
  LEFT JOIN users ON users.id = client_verifications.user_id`;

export const adminClientVerifications = new Hono<AuthEnv>()
  .use(sameOrigin, requireUser, requireRole("admin"))
  .get("/", async (c) => {
    try {
      const { results } = await c.env.DB.prepare(
        `${QUEUE_SELECT}
         ORDER BY CASE WHEN client_verifications.status = 'pending' THEN 0 ELSE 1 END,
                  client_verifications.submitted_at DESC,
                  client_verifications.user_id ASC`,
      ).all<QueueRow>();

      return c.json(results.map(toQueueItem), 200);
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  .patch(
    "/:id",
    zValidator("param", clientIdParam, (result, c) => {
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
      // A rejection always tells the client why, so they can fix it and send it again.
      if (status === "rejected" && (!reason || reason.length === 0)) {
        return c.json({ error: "invalid_reason" } as const, 400);
      }
      const now = Math.floor(Date.now() / 1000);
      try {
        // Only a pending request changes, so two admins resolving it at once cannot both win.
        const resolved = await c.env.DB.prepare(
          `UPDATE client_verifications SET status = ?, reason = ?, resolved_at = ?
           WHERE user_id = ? AND status = 'pending'
           RETURNING user_id`,
        )
          .bind(status, status === "rejected" ? reason : null, now, id)
          .first<{ user_id: number }>();

        if (!resolved) {
          const existing = await c.env.DB.prepare(
            "SELECT 1 FROM client_verifications WHERE user_id = ?",
          )
            .bind(id)
            .first();
          if (!existing) return c.json({ error: "not_found" } as const, 404);
          return c.json({ error: "already_resolved" } as const, 409);
        }

        const updated = await c.env.DB.prepare(
          `${QUEUE_SELECT} WHERE client_verifications.user_id = ?`,
        )
          .bind(id)
          .first<QueueRow>();

        if (!updated) return c.json({ error: "internal_error" } as const, 500);
        return c.json(toQueueItem(updated), 200);
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );
