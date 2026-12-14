import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireRole, requireUser, sameOrigin } from "../auth/session";

const reviewBody = z.object({
  reservationId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(1).max(500),
});

const codes = {
  reservationId: "invalid_reservation_id",
  rating: "invalid_rating",
  comment: "invalid_comment",
} as const;

const fields = Object.keys(codes) as (keyof typeof codes)[];

type ReviewRow = {
  id: number;
  reservation_id: number;
  experience_id: number;
  rating: number;
  comment: string;
  created_at: number;
};

// US-022.b: the client who held a finished, confirmed reservation rates it once.
export const reviews = new Hono<AuthEnv>().use(sameOrigin, requireUser, requireRole("client")).post(
  "/",
  zValidator("json", reviewBody, (result, c) => {
    if (result.success) return;
    const field = fields.find((f) => result.error.issues.some((issue) => issue.path[0] === f));
    return c.json({ error: field ? codes[field] : ("invalid_body" as const) }, 400);
  }),
  async (c) => {
    const { reservationId, rating, comment } = c.req.valid("json");
    const clientId = c.get("user").id;
    const now = Math.floor(Date.now() / 1000);
    try {
      // Owner, status and finished service are checked in the same statement that inserts,
      // and the UNIQUE reservation_id stops a second review even when two arrive at once.
      const created = await c.env.DB.prepare(
        `INSERT INTO reviews (reservation_id, experience_id, client_id, rating, comment, created_at)
         SELECT reservations.id, reservations.experience_id, reservations.client_id, ?, ?, ?
         FROM reservations
         JOIN experiences ON experiences.id = reservations.experience_id
         WHERE reservations.id = ? AND reservations.client_id = ?
           AND reservations.status = 'confirmed' AND experiences.service_at <= ?
         RETURNING id, reservation_id, experience_id, rating, comment, created_at`,
      )
        .bind(rating, comment, now, reservationId, clientId, now)
        .first<ReviewRow>();

      if (created) {
        return c.json(
          {
            id: created.id,
            reservationId: created.reservation_id,
            experienceId: created.experience_id,
            rating: created.rating,
            comment: created.comment,
            createdAt: new Date(created.created_at * 1000).toISOString(),
          },
          201,
        );
      }

      const existing = await c.env.DB.prepare(
        `SELECT reservations.client_id, reservations.status, experiences.service_at,
                reviews.id IS NOT NULL AS reviewed
         FROM reservations
         JOIN experiences ON experiences.id = reservations.experience_id
         LEFT JOIN reviews ON reviews.reservation_id = reservations.id
         WHERE reservations.id = ?`,
      )
        .bind(reservationId)
        .first<{ client_id: number; status: string; service_at: number; reviewed: 0 | 1 }>();
      if (!existing) return c.json({ error: "not_found" } as const, 404);
      // Another client's reservation: refused without telling anything about it.
      if (existing.client_id !== clientId) return c.json({ error: "forbidden" } as const, 403);
      if (existing.reviewed === 1) return c.json({ error: "already_reviewed" } as const, 409);
      if (existing.status !== "confirmed") {
        return c.json({ error: "invalid_reservation_status" } as const, 409);
      }
      return c.json({ error: "service_not_finished" } as const, 409);
    } catch (error) {
      if (String(error).includes("UNIQUE constraint failed: reviews.reservation_id")) {
        return c.json({ error: "already_reviewed" } as const, 409);
      }
      return c.json({ error: "internal_error" } as const, 500);
    }
  },
);
