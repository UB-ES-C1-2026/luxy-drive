import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireRole, requireUser, sameOrigin } from "../auth/session";

type VerificationStatus = "unverified" | "pending" | "verified" | "rejected";

type VerificationRow = {
  user_id: number;
  status: VerificationStatus;
  legal_name: string;
  tax_id: string;
  reason: string | null;
  submitted_at: number;
  resolved_at: number | null;
};

const verificationBody = z.object({
  legalName: z.string().trim().min(1).max(120),
  taxId: z.string().trim().min(1).max(40),
});

function toVerification(row: VerificationRow) {
  return {
    status: row.status,
    legalName: row.legal_name,
    taxId: row.tax_id,
    reason: row.reason,
    submittedAt: new Date(row.submitted_at * 1000).toISOString(),
    resolvedAt: row.resolved_at === null ? null : new Date(row.resolved_at * 1000).toISOString(),
  };
}

export const providerVerification = new Hono<AuthEnv>()
  .use(sameOrigin, requireUser, requireRole("provider"))
  .get("/", async (c) => {
    const userId = c.get("user").id;
    try {
      const row = await c.env.DB.prepare(
        `SELECT user_id, status, legal_name, tax_id, reason, submitted_at, resolved_at
         FROM provider_verifications
         WHERE user_id = ?`,
      )
        .bind(userId)
        .first<VerificationRow>();

      if (!row) {
        return c.json(
          {
            status: "unverified" as const,
            legalName: null,
            taxId: null,
            reason: null,
            submittedAt: null,
            resolvedAt: null,
          },
          200,
        );
      }

      return c.json(toVerification(row), 200);
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  .post(
    "/",
    zValidator("json", verificationBody, (result, c) => {
      if (result.success) return;
      const field = result.error.issues[0]?.path[0];
      if (field === "taxId") return c.json({ error: "invalid_tax_id" } as const, 400);
      return c.json({ error: "invalid_legal_name" } as const, 400);
    }),
    async (c) => {
      const { legalName, taxId } = c.req.valid("json");
      const userId = c.get("user").id;
      const now = Math.floor(Date.now() / 1000);
      try {
        const existing = await c.env.DB.prepare(
          "SELECT status FROM provider_verifications WHERE user_id = ?",
        )
          .bind(userId)
          .first<{ status: VerificationStatus }>();

        if (existing && (existing.status === "pending" || existing.status === "verified")) {
          return c.json({ error: "verification_exists" } as const, 409);
        }

        const saved = await c.env.DB.prepare(
          `INSERT INTO provider_verifications
             (user_id, status, legal_name, tax_id, reason, submitted_at, resolved_at)
           VALUES (?, 'pending', ?, ?, NULL, ?, NULL)
           ON CONFLICT(user_id) DO UPDATE SET
             status = 'pending',
             legal_name = excluded.legal_name,
             tax_id = excluded.tax_id,
             reason = NULL,
             submitted_at = excluded.submitted_at,
             resolved_at = NULL
           RETURNING user_id, status, legal_name, tax_id, reason, submitted_at, resolved_at`,
        )
          .bind(userId, legalName, taxId, now)
          .first<VerificationRow>();

        if (!saved) return c.json({ error: "internal_error" } as const, 500);
        return c.json(toVerification(saved), 201);
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );
