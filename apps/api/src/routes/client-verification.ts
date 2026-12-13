import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireRole, requireUser, sameOrigin } from "../auth/session";

// Fictitious identity data for the academic demo (US-031): no real documents are kept.
const isPastDate = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`);
  // Rejects impossible days such as 2000-02-30 instead of rolling them over.
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(value)) return false;
  return value >= "1900-01-01" && date.getTime() < Date.now();
};

const verificationBody = z.object({
  fullName: z.string().trim().min(3).max(120),
  documentNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{5,20}$/),
  birthDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(isPastDate),
});

const codes = {
  fullName: "invalid_full_name",
  documentNumber: "invalid_document_number",
  birthDate: "invalid_birth_date",
} as const;

const fields = Object.keys(codes) as (keyof typeof codes)[];

type VerificationRow = {
  status: "pending" | "verified" | "rejected";
  reason: string | null;
  submitted_at: number;
  resolved_at: number | null;
};

// What the client sees of their own request: never the identity data sent back.
function toVerification(row: VerificationRow | null) {
  if (!row) {
    return { status: "unverified" as const, reason: null, submittedAt: null, resolvedAt: null };
  }
  return {
    status: row.status,
    reason: row.reason,
    submittedAt: new Date(row.submitted_at * 1000).toISOString(),
    resolvedAt: row.resolved_at === null ? null : new Date(row.resolved_at * 1000).toISOString(),
  };
}

const COLUMNS = "status, reason, submitted_at, resolved_at";

// US-031.b: the session client's own identity verification. The client is always the
// session user, never a field.
export const clientVerification = new Hono<AuthEnv>()
  .use(sameOrigin, requireUser, requireRole("client"))
  .get("/verification", async (c) => {
    try {
      const row = await c.env.DB.prepare(
        `SELECT ${COLUMNS} FROM client_verifications WHERE user_id = ?`,
      )
        .bind(c.get("user").id)
        .first<VerificationRow>();
      return c.json(toVerification(row), 200);
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  .post(
    "/verification",
    zValidator("json", verificationBody, (result, c) => {
      if (result.success) return;
      const field = fields.find((f) => result.error.issues.some((issue) => issue.path[0] === f));
      return c.json({ error: field ? codes[field] : ("invalid_body" as const) }, 400);
    }),
    async (c) => {
      const { fullName, documentNumber, birthDate } = c.req.valid("json");
      const userId = c.get("user").id;
      const now = Math.floor(Date.now() / 1000);
      try {
        // A first request, or a new one after a rejection. The WHERE of the upsert stops a
        // duplicate while one is pending or once verified, even when two arrive at once.
        const row = await c.env.DB.prepare(
          `INSERT INTO client_verifications
             (user_id, status, full_name, document_number, birth_date, reason, submitted_at,
              resolved_at)
           VALUES (?, 'pending', ?, ?, ?, NULL, ?, NULL)
           ON CONFLICT (user_id) DO UPDATE SET
             status = 'pending', full_name = excluded.full_name,
             document_number = excluded.document_number, birth_date = excluded.birth_date,
             reason = NULL, submitted_at = excluded.submitted_at, resolved_at = NULL
           WHERE client_verifications.status = 'rejected'
           RETURNING ${COLUMNS}`,
        )
          .bind(userId, fullName, documentNumber, birthDate, now)
          .first<VerificationRow>();
        if (row) return c.json(toVerification(row), 201);

        const existing = await c.env.DB.prepare(
          "SELECT status FROM client_verifications WHERE user_id = ?",
        )
          .bind(userId)
          .first<Pick<VerificationRow, "status">>();
        return existing?.status === "verified"
          ? c.json({ error: "already_verified" } as const, 409)
          : c.json({ error: "already_pending" } as const, 409);
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );
