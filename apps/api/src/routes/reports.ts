import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireUser, sameOrigin } from "../auth/session";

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
