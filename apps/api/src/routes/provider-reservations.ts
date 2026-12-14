import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireRole, requireUser, sameOrigin } from "../auth/session";
import { AVAILABLE, AVAILABLE_SEATS_SQL } from "../availability";
import { notifyReservationChanges } from "./notifications";
import { RESERVATION_SELECT, type ReservationRow, toReservation } from "./reservations";

const toRequest = (row: ReservationRow) => ({
  ...toReservation(row),
  clientName: row.client_name,
  clientVerified: row.client_verified === 1,
});

const params = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

const decision = z.object({ status: z.enum(["confirmed", "rejected"]) });

type Target = {
  status: ReservationRow["status"];
  seats: number;
  experience_id: number;
  provider_id: number | null;
  booking_mode: "private" | "shared";
  available: 0 | 1;
  available_seats: number;
};

// Mounted in index.ts before the provider router, with the same provider-only rules.
export const providerReservations = new Hono<AuthEnv>()
  .use(sameOrigin, requireUser, requireRole("provider"))
  .get("/", async (c) => {
    try {
      // Ownership is part of the WHERE: only requests on this provider's listings (SP-003).
      const { results } = await c.env.DB.prepare(
        `${RESERVATION_SELECT}
         WHERE experiences.provider_id = ?
         ORDER BY reservations.created_at DESC, reservations.id DESC`,
      )
        .bind(c.get("user").id)
        .all<ReservationRow>();
      return c.json(results.map(toRequest), 200);
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  .patch(
    "/:id",
    zValidator("param", params, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    zValidator("json", decision, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_status" } as const, 400);
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { status } = c.req.valid("json");
      const providerId = c.get("user").id;
      const now = Math.floor(Date.now() / 1000);
      try {
        const target = await c.env.DB.prepare(
          `SELECT reservations.status, reservations.seats, reservations.experience_id,
                  experiences.provider_id, experiences.booking_mode,
                  ${AVAILABLE} AS available,
                  ${AVAILABLE_SEATS_SQL} AS available_seats
           FROM reservations JOIN experiences ON experiences.id = reservations.experience_id
           WHERE reservations.id = ?`,
        )
          .bind(now, now, id)
          .first<Target>();
        if (!target) return c.json({ error: "not_found" } as const, 404);
        if (target.provider_id !== providerId) return c.json({ error: "forbidden" } as const, 403);
        if (target.status !== "pending") return c.json({ error: "already_resolved" } as const, 409);
        if (status === "confirmed") {
          if (target.available !== 1) return c.json({ error: "not_available" } as const, 409);
          if (target.booking_mode === "shared" && target.seats > target.available_seats) {
            return c.json({ error: "insufficient_seats" } as const, 409);
          }
        }

        // The WHEREs repeat the checks above, so a decision taken in between is not
        // overwritten. Confirming rejects incompatible pending requests in the same
        // transaction, and only if the confirmation itself went through.
        const statements = [
          c.env.DB.prepare(
            `UPDATE reservations SET status = ?, decided_at = ?
             WHERE id = ? AND status = 'pending'
               AND (? = 'rejected' OR EXISTS (
                 SELECT 1 FROM experiences
                 WHERE experiences.id = reservations.experience_id
                   AND ${AVAILABLE}
                   AND (experiences.booking_mode = 'private'
                        OR ${AVAILABLE_SEATS_SQL} >= reservations.seats)
               ))
             RETURNING id`,
          ).bind(status, now, id, status, now, now),
        ];
        if (status === "confirmed") {
          if (target.booking_mode === "shared") {
            statements.push(
              c.env.DB.prepare(
                `UPDATE reservations SET status = 'rejected', decided_at = ?
                 WHERE experience_id = ? AND status = 'pending' AND id <> ?
                   AND EXISTS (SELECT 1 FROM reservations AS chosen
                               WHERE chosen.id = ? AND chosen.status = 'confirmed')
                   AND seats > (
                     (SELECT capacity FROM experiences WHERE id = ?) - COALESCE((
                       SELECT SUM(r.seats) FROM reservations AS r
                       WHERE r.experience_id = ? AND r.status = 'confirmed'
                     ), 0)
                   )
                 RETURNING id`,
              ).bind(now, target.experience_id, id, id, target.experience_id, target.experience_id),
            );
          } else {
            statements.push(
              c.env.DB.prepare(
                `UPDATE reservations SET status = 'rejected', decided_at = ?
                 WHERE experience_id = ? AND status = 'pending' AND id <> ?
                   AND EXISTS (SELECT 1 FROM reservations AS chosen
                               WHERE chosen.id = ? AND chosen.status = 'confirmed')
                 RETURNING id`,
              ).bind(now, target.experience_id, id, id),
            );
          }
        }
        // Every request of this experience decided right now: the chosen one and, when
        // confirming, the others rejected with it (US-024).
        statements.push(
          notifyReservationChanges(
            c.env.DB,
            "reservations.experience_id = ? AND reservations.decided_at = ?",
            target.experience_id,
            now,
          ),
        );
        const [decided] = await c.env.DB.batch<{ id: number }>(statements);
        if (!decided?.results.length) return c.json({ error: "already_resolved" } as const, 409);

        const row = await c.env.DB.prepare(`${RESERVATION_SELECT} WHERE reservations.id = ?`)
          .bind(id)
          .first<ReservationRow>();
        if (!row) return c.json({ error: "internal_error" } as const, 500);
        return c.json(toRequest(row), 200);
      } catch (error) {
        if (String(error).includes("reservations.seats_capacity")) {
          return c.json({ error: "insufficient_seats" } as const, 409);
        }
        // Another request for this private experience was confirmed at the same time.
        if (String(error).includes("UNIQUE constraint failed")) {
          return c.json({ error: "not_available" } as const, 409);
        }
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );
