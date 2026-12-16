import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireRole, requireUser, sameOrigin } from "../auth/session";
import { AVAILABLE, AVAILABLE_SEATS_SQL, seatPriceCents } from "../availability";

export type ReservationRow = {
  id: number;
  experience_id: number;
  title: string;
  service_at: number;
  price_cents: number;
  seats: number;
  status: "pending" | "confirmed" | "rejected" | "cancelled";
  created_at: number;
  client_name: string;
  review_rating: number | null;
  review_comment: string | null;
  reviewed_at: number | null;
  payment_reference: string | null;
  payment_method: PaymentMethod | null;
  paid_at: number | null;
  // Only shown to the provider (US-031): whether the client's identity is verified.
  client_verified: 0 | 1;
};

const PAYMENT_METHODS = ["test_card", "test_transfer"] as const;
type PaymentMethod = (typeof PAYMENT_METHODS)[number];

// Every reservation query starts here, so client and provider see the same shape (SP-003).
export const RESERVATION_SELECT = `SELECT reservations.id, reservations.experience_id,
         experiences.title, experiences.service_at, reservations.price_cents,
         reservations.seats,
         CASE WHEN reservations.cancelled_at IS NOT NULL THEN 'cancelled'
              ELSE reservations.status END AS status,
         reservations.created_at, users.name AS client_name,
         EXISTS (
           SELECT 1 FROM client_verifications
           WHERE client_verifications.user_id = reservations.client_id
             AND client_verifications.status = 'verified'
         ) AS client_verified,
         reviews.rating AS review_rating, reviews.comment AS review_comment,
         reviews.created_at AS reviewed_at,
         reservation_payments.reference AS payment_reference,
         reservation_payments.method AS payment_method, reservation_payments.paid_at
  FROM reservations
  JOIN experiences ON experiences.id = reservations.experience_id
  JOIN users ON users.id = reservations.client_id
  LEFT JOIN reviews ON reviews.reservation_id = reservations.id
  LEFT JOIN reservation_payments ON reservation_payments.reservation_id = reservations.id`;

export function toReservation(row: ReservationRow) {
  return {
    id: row.id,
    experienceId: row.experience_id,
    experienceTitle: row.title,
    serviceAt: new Date(row.service_at * 1000).toISOString(),
    price: row.price_cents / 100,
    seats: row.seats,
    currency: "EUR" as const,
    status: row.status,
    createdAt: new Date(row.created_at * 1000).toISOString(),
    // The client's review of this reservation (US-022), or null while it has none.
    review:
      row.review_rating === null || row.review_comment === null || row.reviewed_at === null
        ? null
        : {
            rating: row.review_rating,
            comment: row.review_comment,
            createdAt: new Date(row.reviewed_at * 1000).toISOString(),
          },
    // The receipt of the simulated payment (US-021), or null while it is not paid.
    payment:
      row.paid_at === null || row.payment_reference === null || row.payment_method === null
        ? null
        : {
            reference: row.payment_reference,
            method: row.payment_method,
            paidAt: new Date(row.paid_at * 1000).toISOString(),
          },
  };
}

const requestBody = z.object({
  experienceId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  seats: z.number().int().positive().max(500).optional(),
});

type ListingForReservation = {
  published: 0 | 1;
  hidden_at: number | null;
  booking_mode: "private" | "shared";
  capacity: number | null;
  price_cents: number | null;
  available: 0 | 1;
  available_seats: number | null;
};
const reservationParams = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

const CANCELLATION_WINDOW_SECONDS = 24 * 60 * 60;

// The client confirms the exact amount they saw, so a different one is never charged.
const payBody = z.object({
  method: z.enum(PAYMENT_METHODS),
  // EUR, at most two decimals, like the listing price (US-011).
  amount: z
    .number()
    .min(0)
    .max(10_000_000)
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6),
});

// Without ambiguous characters (0/O, 1/I/L), so the reference can be read aloud.
const REFERENCE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function paymentReference() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const code = Array.from(bytes, (byte) => REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length]);
  return `LD-${code.join("")}`;
}

// Client side of the reservations: the client is always the session user, never a field.
export const reservations = new Hono<AuthEnv>()
  .use(sameOrigin, requireUser, requireRole("client"))
  .post(
    "/",
    zValidator("json", requestBody, (result, c) => {
      if (result.success) return;
      const field = result.error.issues[0]?.path[0];
      if (field === "seats") return c.json({ error: "invalid_seats" } as const, 400);
      return c.json({ error: "invalid_experience_id" } as const, 400);
    }),
    async (c) => {
      const { experienceId, seats } = c.req.valid("json");
      const clientId = c.get("user").id;
      const now = Math.floor(Date.now() / 1000);
      try {
        const listing = await c.env.DB.prepare(
          `SELECT published, hidden_at, booking_mode, capacity, price_cents,
                  ${AVAILABLE} AS available,
                  ${AVAILABLE_SEATS_SQL} AS available_seats
           FROM experiences WHERE id = ?`,
        )
          .bind(now, now, experienceId)
          .first<ListingForReservation>();

        // Drafts and hidden listings (US-030) answer as if they did not exist, like the
        // public detail.
        if (listing?.published !== 1 || listing.hidden_at !== null) {
          return c.json({ error: "not_found" } as const, 404);
        }
        if (listing.available !== 1) return c.json({ error: "not_available" } as const, 410);

        const requestedSeats = seats ?? 1;
        if (listing.booking_mode === "private" && seats !== undefined && seats !== 1) {
          return c.json({ error: "invalid_seats" } as const, 400);
        }
        if (listing.booking_mode === "shared" && requestedSeats > (listing.available_seats ?? 0)) {
          return c.json({ error: "insufficient_seats" } as const, 409);
        }

        const priceCents =
          listing.booking_mode === "shared"
            ? requestedSeats * seatPriceCents(listing.price_cents ?? 0, listing.capacity ?? 1)
            : (listing.price_cents ?? 0);

        // Availability and remaining seats are re-checked in the INSERT statement itself.
        const created = await c.env.DB.prepare(
          `INSERT INTO reservations (experience_id, client_id, status, price_cents, seats, created_at)
           SELECT id, ?, 'pending', ?, ?, ? FROM experiences
           WHERE id = ? AND ${AVAILABLE}
             AND (booking_mode = 'private' OR ${AVAILABLE_SEATS_SQL} >= ?)
           RETURNING id`,
        )
          .bind(clientId, priceCents, requestedSeats, now, experienceId, now, now, requestedSeats)
          .first<{ id: number }>();

        if (!created) {
          const refreshed = await c.env.DB.prepare(
            `SELECT published, hidden_at, ${AVAILABLE} AS available FROM experiences WHERE id = ?`,
          )
            .bind(now, now, experienceId)
            .first<{ published: 0 | 1; hidden_at: number | null; available: 0 | 1 }>();
          // Drafts and hidden listings (US-030) answer as if they did not exist, like the
          // public detail.
          if (refreshed?.published !== 1 || refreshed.hidden_at !== null) {
            return c.json({ error: "not_found" } as const, 404);
          }
          if (refreshed.available !== 1) {
            return c.json({ error: "not_available" } as const, 410);
          }
          return c.json({ error: "insufficient_seats" } as const, 409);
        }

        const row = await c.env.DB.prepare(`${RESERVATION_SELECT} WHERE reservations.id = ?`)
          .bind(created.id)
          .first<ReservationRow>();
        if (!row) return c.json({ error: "internal_error" } as const, 500);
        return c.json(toReservation(row), 201);
      } catch (error) {
        if (String(error).includes("UNIQUE constraint failed")) {
          return c.json({ error: "already_requested" } as const, 409);
        }
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  )
  // US-019.b: only the session client's own requests, soonest service first.
  .get("/", async (c) => {
    try {
      const { results } = await c.env.DB.prepare(
        `${RESERVATION_SELECT} WHERE reservations.client_id = ?
         ORDER BY experiences.service_at ASC, reservations.created_at DESC, reservations.id DESC`,
      )
        .bind(c.get("user").id)
        .all<ReservationRow>();
      return c.json(results.map(toReservation), 200);
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  // US-026.b: cancel an own pending reservation anytime, or a confirmed one >= 24h before service.
  .patch(
    "/:id/cancel",
    zValidator("param", reservationParams, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const clientId = c.get("user").id;
      const now = Math.floor(Date.now() / 1000);
      const minServiceAt = now + CANCELLATION_WINDOW_SECONDS;
      try {
        const updated = await c.env.DB.prepare(
          `UPDATE reservations
           SET status = 'rejected', cancelled_at = ?, decided_at = COALESCE(decided_at, ?)
           WHERE id = ? AND client_id = ?
             AND (
               status = 'pending'
               OR (
                 status = 'confirmed'
                 AND EXISTS (
                   SELECT 1 FROM experiences
                   WHERE experiences.id = reservations.experience_id
                     AND experiences.service_at >= ?
                 )
               )
             )
           RETURNING id`,
        )
          .bind(now, now, id, clientId, minServiceAt)
          .first<{ id: number }>();

        if (!updated) {
          const existing = await c.env.DB.prepare(
            "SELECT client_id, status FROM reservations WHERE id = ?",
          )
            .bind(id)
            .first<{ client_id: number; status: ReservationRow["status"] }>();
          if (!existing) return c.json({ error: "not_found" } as const, 404);
          if (existing.client_id !== clientId) return c.json({ error: "forbidden" } as const, 403);
          if (existing.status === "confirmed") {
            return c.json({ error: "cancellation_window_closed" } as const, 409);
          }
          return c.json({ error: "not_cancellable" } as const, 409);
        }

        const row = await c.env.DB.prepare(`${RESERVATION_SELECT} WHERE reservations.id = ?`)
          .bind(updated.id)
          .first<ReservationRow>();
        if (!row) return c.json({ error: "internal_error" } as const, 500);
        return c.json(toReservation(row), 200);
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  )
  // US-021.b: simulated (sandbox) payment of an own confirmed reservation.
  .post(
    "/:id/pay",
    zValidator("param", reservationParams, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    zValidator("json", payBody, (result, c) => {
      if (result.success) return;
      const field = result.error.issues[0]?.path[0];
      if (field === "amount") return c.json({ error: "invalid_amount" } as const, 400);
      return c.json({ error: "invalid_payment_method" } as const, 400);
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { method, amount } = c.req.valid("json");
      const clientId = c.get("user").id;
      const amountCents = Math.round(amount * 100);
      const now = Math.floor(Date.now() / 1000);
      try {
        // Owner, status and amount are checked in the same statement that pays, and the
        // UNIQUE reservation_id stops a second payment even when two arrive at once.
        const paid = await c.env.DB.prepare(
          `INSERT INTO reservation_payments (reservation_id, reference, method, amount_cents, paid_at)
           SELECT id, ?, ?, price_cents, ? FROM reservations
           WHERE id = ? AND client_id = ? AND status = 'confirmed' AND price_cents = ?
           RETURNING reservation_id`,
        )
          .bind(paymentReference(), method, now, id, clientId, amountCents)
          .first<{ reservation_id: number }>();

        if (!paid) {
          const existing = await c.env.DB.prepare(
            `SELECT reservations.client_id, reservations.status, reservations.price_cents,
                    reservation_payments.id IS NOT NULL AS paid
             FROM reservations
             LEFT JOIN reservation_payments
               ON reservation_payments.reservation_id = reservations.id
             WHERE reservations.id = ?`,
          )
            .bind(id)
            .first<{ client_id: number; status: string; price_cents: number; paid: 0 | 1 }>();
          if (!existing) return c.json({ error: "not_found" } as const, 404);
          // Another client's reservation: refused without telling anything about it.
          if (existing.client_id !== clientId) {
            return c.json({ error: "forbidden" } as const, 403);
          }
          if (existing.paid === 1) return c.json({ error: "already_paid" } as const, 409);
          if (existing.status !== "confirmed") {
            return c.json({ error: "invalid_reservation_status" } as const, 409);
          }
          return c.json({ error: "amount_mismatch" } as const, 400);
        }

        const row = await c.env.DB.prepare(`${RESERVATION_SELECT} WHERE reservations.id = ?`)
          .bind(id)
          .first<ReservationRow>();
        if (!row) return c.json({ error: "internal_error" } as const, 500);
        return c.json(toReservation(row), 201);
      } catch (error) {
        if (
          String(error).includes("UNIQUE constraint failed: reservation_payments.reservation_id")
        ) {
          return c.json({ error: "already_paid" } as const, 409);
        }
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );
