import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireRole, requireUser, sameOrigin } from "../auth/session";

type VerificationStatus = "unverified" | "pending" | "verified" | "rejected";

type QueueRow = {
  user_id: number;
  user_name: string;
  trade_name: string | null;
  legal_name: string;
  tax_id: string;
  status: VerificationStatus;
  reason: string | null;
  submitted_at: number;
  resolved_at: number | null;
};

const providerIdParam = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

const resolveBody = z.object({
  status: z.enum(["verified", "rejected"]),
  reason: z.string().trim().max(500).optional(),
});

function toQueueItem(row: QueueRow) {
  return {
    id: row.user_id,
    name: row.trade_name ?? row.user_name,
    tradeName: row.trade_name,
    legalName: row.legal_name,
    taxId: row.tax_id,
    status: row.status,
    reason: row.reason,
    submittedAt: new Date(row.submitted_at * 1000).toISOString(),
    resolvedAt: row.resolved_at === null ? null : new Date(row.resolved_at * 1000).toISOString(),
  };
}

const QUEUE_SELECT = `SELECT provider_verifications.user_id, users.name AS user_name,
         provider_profiles.trade_name, provider_verifications.legal_name,
         provider_verifications.tax_id, provider_verifications.status,
         provider_verifications.reason, provider_verifications.submitted_at,
         provider_verifications.resolved_at
  FROM provider_verifications
  JOIN users ON users.id = provider_verifications.user_id
  LEFT JOIN provider_profiles ON provider_profiles.user_id = provider_verifications.user_id`;

export const adminProviderVerifications = new Hono<AuthEnv>()
  .use(sameOrigin, requireUser, requireRole("admin"))
  .get("/", async (c) => {
    try {
      const { results } = await c.env.DB.prepare(
        `${QUEUE_SELECT}
         ORDER BY CASE WHEN provider_verifications.status = 'pending' THEN 0 ELSE 1 END,
                  provider_verifications.submitted_at DESC,
                  provider_verifications.user_id ASC`,
      ).all<QueueRow>();

      return c.json(results.map(toQueueItem), 200);
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  .patch(
    "/:id",
    zValidator("param", providerIdParam, (result, c) => {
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
      if (status === "rejected" && (!reason || reason.length === 0)) {
        return c.json({ error: "invalid_reason" } as const, 400);
      }
      const resolvedReason = status === "rejected" ? (reason ?? null) : null;
      const now = Math.floor(Date.now() / 1000);
      try {
        const existing = await c.env.DB.prepare(
          "SELECT status FROM provider_verifications WHERE user_id = ?",
        )
          .bind(id)
          .first<{ status: VerificationStatus }>();

        if (!existing) return c.json({ error: "not_found" } as const, 404);
        if (existing.status !== "pending") {
          return c.json({ error: "already_resolved" } as const, 409);
        }

        await c.env.DB.prepare(
          `UPDATE provider_verifications
           SET status = ?, reason = ?, resolved_at = ?
           WHERE user_id = ? AND status = 'pending'`,
        )
          .bind(status, resolvedReason, now, id)
          .run();

        const updated = await c.env.DB.prepare(
          `${QUEUE_SELECT} WHERE provider_verifications.user_id = ?`,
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
