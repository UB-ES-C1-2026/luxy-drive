import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireRole, requireUser, sameOrigin } from "../auth/session";

type InvitationStatus = "pending" | "accepted";

type InvitationRow = {
  id: number;
  reservation_id: number;
  invitee_email: string;
  invitee_user_id: number | null;
  status: InvitationStatus;
  created_at: number;
};

type ReceivedInvitationRow = {
  id: number;
  reservation_id: number;
  invitee_email: string;
  status: InvitationStatus;
  created_at: number;
  experience_title: string;
  service_at: number;
  price_cents: number;
  accepted_count: number;
};

const idParam = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

const inviteBody = z.object({
  email: z.string().trim().email().max(254),
});

// Guests pay their share rounded down to the cent and the organizer covers the cents left, so
// the sum is always the total and a guest's share does not depend on who joined first (BUG-006).
function splitGroupPrice(priceCents: number, participants: number) {
  const guestCents = Math.floor(priceCents / participants);
  return {
    pricePerPerson: guestCents / 100,
    organizerPrice: (priceCents - guestCents * (participants - 1)) / 100,
  };
}

async function isReservationActive(db: D1Database, reservationId: number) {
  const row = await db
    .prepare(
      `SELECT 1 AS active FROM reservations
       WHERE id = ? AND status IN ('pending', 'confirmed') AND cancelled_at IS NULL`,
    )
    .bind(reservationId)
    .first<{ active: number }>();
  return row !== null;
}

function toInvitation(row: Omit<InvitationRow, "invitee_user_id">) {
  return {
    id: row.id,
    reservationId: row.reservation_id,
    email: row.invitee_email,
    status: row.status,
    createdAt: new Date(row.created_at * 1000).toISOString(),
  };
}

// Mounted before "/reservations" without a router-level guard so only invitation/group
// sub-routes are handled here while existing reservation endpoints keep working as before.
export const reservationInvitations = new Hono<AuthEnv>()
  .post(
    "/:id/invitations",
    sameOrigin,
    requireUser,
    requireRole("client"),
    zValidator("param", idParam, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    zValidator("json", inviteBody, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_email" } as const, 400);
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const normalizedEmail = c.req.valid("json").email.toLowerCase();
      const userId = c.get("user").id;
      const now = Math.floor(Date.now() / 1000);
      try {
        const reservation = await c.env.DB.prepare(
          `SELECT reservations.id, reservations.client_id, reservations.status,
                  experiences.capacity, users.email AS organizer_email
           FROM reservations
           JOIN experiences ON experiences.id = reservations.experience_id
           JOIN users ON users.id = reservations.client_id
           WHERE reservations.id = ?`,
        )
          .bind(id)
          .first<{
            id: number;
            client_id: number;
            status: string;
            capacity: number;
            organizer_email: string;
          }>();

        if (!reservation) return c.json({ error: "not_found" } as const, 404);
        if (reservation.client_id !== userId) return c.json({ error: "forbidden" } as const, 403);
        if (reservation.status !== "pending" && reservation.status !== "confirmed") {
          return c.json({ error: "invalid_reservation_status" } as const, 409);
        }

        // Duplicate check runs before capacity so repeating an invite always reports already_invited.
        if (normalizedEmail === reservation.organizer_email.toLowerCase()) {
          return c.json({ error: "already_invited" } as const, 409);
        }

        const existingInvite = await c.env.DB.prepare(
          "SELECT id FROM reservation_invitations WHERE reservation_id = ? AND invitee_email = ?",
        )
          .bind(id, normalizedEmail)
          .first<{ id: number }>();

        if (existingInvite) return c.json({ error: "already_invited" } as const, 409);

        const inviteeUser = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?")
          .bind(normalizedEmail)
          .first<{ id: number }>();

        // Capacity and status are checked inside the INSERT so concurrent invites cannot
        // overfill the group or land on a reservation cancelled in the meantime.
        const created = await c.env.DB.prepare(
          `INSERT INTO reservation_invitations
             (reservation_id, invitee_email, invitee_user_id, status, created_at)
           SELECT ?, ?, ?, 'pending', ?
           WHERE 1 + (SELECT COUNT(*) FROM reservation_invitations WHERE reservation_id = ?) < ?
             AND EXISTS (
               SELECT 1 FROM reservations
               WHERE id = ? AND status IN ('pending', 'confirmed') AND cancelled_at IS NULL
             )
           RETURNING id, reservation_id, invitee_email, status, created_at`,
        )
          .bind(id, normalizedEmail, inviteeUser?.id ?? null, now, id, reservation.capacity, id)
          .first<Omit<InvitationRow, "invitee_user_id">>();

        if (!created) {
          const active = await isReservationActive(c.env.DB, id);
          return active
            ? c.json({ error: "capacity_exceeded" } as const, 409)
            : c.json({ error: "invalid_reservation_status" } as const, 409);
        }
        return c.json(toInvitation(created), 201);
      } catch (error) {
        if (String(error).includes("UNIQUE constraint failed")) {
          return c.json({ error: "already_invited" } as const, 409);
        }
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  )
  .get(
    "/:id/group",
    requireUser,
    zValidator("param", idParam, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const userId = c.get("user").id;
      try {
        const reservation = await c.env.DB.prepare(
          `SELECT reservations.id, reservations.client_id, reservations.price_cents,
                  experiences.capacity
           FROM reservations
           JOIN experiences ON experiences.id = reservations.experience_id
           WHERE reservations.id = ?`,
        )
          .bind(id)
          .first<{
            id: number;
            client_id: number;
            price_cents: number;
            capacity: number;
          }>();

        if (!reservation) return c.json({ error: "not_found" } as const, 404);

        const currentUser = await c.env.DB.prepare("SELECT email FROM users WHERE id = ?")
          .bind(userId)
          .first<{ email: string }>();
        const currentEmail = currentUser?.email.toLowerCase() ?? "";

        const { results: rows } = await c.env.DB.prepare(
          `SELECT id, reservation_id, invitee_email, invitee_user_id, status, created_at
           FROM reservation_invitations
           WHERE reservation_id = ?
           ORDER BY created_at ASC, id ASC`,
        )
          .bind(id)
          .all<InvitationRow>();

        const isOrganizer = reservation.client_id === userId;
        const isInvited = rows.some(
          (row) => row.invitee_user_id === userId || row.invitee_email === currentEmail,
        );
        if (!isOrganizer && !isInvited) return c.json({ error: "forbidden" } as const, 403);

        const acceptedCount = rows.filter((row) => row.status === "accepted").length;
        const participants = 1 + acceptedCount;
        const remainingSlots = Math.max(0, reservation.capacity - (1 + rows.length));

        return c.json(
          {
            reservationId: reservation.id,
            capacity: reservation.capacity,
            remainingSlots,
            totalPrice: reservation.price_cents / 100,
            currency: "EUR" as const,
            participants,
            ...splitGroupPrice(reservation.price_cents, participants),
            invitations: rows.map(toInvitation),
          },
          200,
        );
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );

export const invitations = new Hono<AuthEnv>()
  .use(sameOrigin, requireUser, requireRole("client"))
  .get("/", async (c) => {
    const userId = c.get("user").id;
    try {
      const currentUser = await c.env.DB.prepare("SELECT email FROM users WHERE id = ?")
        .bind(userId)
        .first<{ email: string }>();
      const currentEmail = currentUser?.email.toLowerCase() ?? "";

      const { results } = await c.env.DB.prepare(
        `SELECT ri.id, ri.reservation_id, ri.invitee_email, ri.status, ri.created_at,
                experiences.title AS experience_title, experiences.service_at,
                reservations.price_cents,
                (SELECT COUNT(*) FROM reservation_invitations acc
                 WHERE acc.reservation_id = ri.reservation_id AND acc.status = 'accepted') AS accepted_count
         FROM reservation_invitations ri
         JOIN reservations ON reservations.id = ri.reservation_id
         JOIN experiences ON experiences.id = reservations.experience_id
         WHERE ri.invitee_user_id = ? OR ri.invitee_email = ?
         ORDER BY ri.created_at DESC, ri.id DESC`,
      )
        .bind(userId, currentEmail)
        .all<ReceivedInvitationRow>();

      return c.json(
        results.map((row) => {
          const currentParticipants = 1 + row.accepted_count;
          // For pending invites, show the share the invitee would pay upon joining.
          const shareDivisor =
            row.status === "pending" ? currentParticipants + 1 : currentParticipants;
          return {
            id: row.id,
            reservationId: row.reservation_id,
            email: row.invitee_email,
            status: row.status,
            experienceTitle: row.experience_title,
            serviceAt: new Date(row.service_at * 1000).toISOString(),
            totalPrice: row.price_cents / 100,
            currency: "EUR" as const,
            participants: currentParticipants,
            pricePerPerson: splitGroupPrice(row.price_cents, shareDivisor).pricePerPerson,
            createdAt: new Date(row.created_at * 1000).toISOString(),
          };
        }),
        200,
      );
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  .post(
    "/:id/accept",
    zValidator("param", idParam, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const userId = c.get("user").id;
      try {
        const currentUser = await c.env.DB.prepare("SELECT email FROM users WHERE id = ?")
          .bind(userId)
          .first<{ email: string }>();
        const currentEmail = currentUser?.email.toLowerCase() ?? "";

        const invitation = await c.env.DB.prepare(
          `SELECT ri.id, ri.reservation_id, ri.invitee_email, ri.invitee_user_id,
                  ri.status, ri.created_at, reservations.price_cents
           FROM reservation_invitations ri
           JOIN reservations ON reservations.id = ri.reservation_id
           WHERE ri.id = ?`,
        )
          .bind(id)
          .first<InvitationRow & { price_cents: number }>();

        if (!invitation) return c.json({ error: "not_found" } as const, 404);
        const matchesUser =
          invitation.invitee_user_id === userId || invitation.invitee_email === currentEmail;
        if (!matchesUser) return c.json({ error: "forbidden" } as const, 403);
        if (invitation.status === "accepted") {
          return c.json({ error: "already_accepted" } as const, 409);
        }

        // The reservation must still be active when the invitation is accepted: a cancelled
        // or rejected reservation has no group to join.
        const updated = await c.env.DB.prepare(
          `UPDATE reservation_invitations
           SET status = 'accepted', invitee_user_id = ?
           WHERE id = ? AND status = 'pending'
             AND EXISTS (
               SELECT 1 FROM reservations
               WHERE id = ? AND status IN ('pending', 'confirmed') AND cancelled_at IS NULL
             )`,
        )
          .bind(userId, id, invitation.reservation_id)
          .run();

        if (updated.meta.changes === 0) {
          const active = await isReservationActive(c.env.DB, invitation.reservation_id);
          return active
            ? c.json({ error: "already_accepted" } as const, 409)
            : c.json({ error: "invalid_reservation_status" } as const, 409);
        }

        const acceptedRow = await c.env.DB.prepare(
          `SELECT COUNT(*) AS accepted_count
           FROM reservation_invitations
           WHERE reservation_id = ? AND status = 'accepted'`,
        )
          .bind(invitation.reservation_id)
          .first<{ accepted_count: number }>();

        const participants = 1 + (acceptedRow?.accepted_count ?? 0);
        return c.json(
          {
            ...toInvitation({ ...invitation, status: "accepted" }),
            participants,
            pricePerPerson: splitGroupPrice(invitation.price_cents, participants).pricePerPerson,
          },
          200,
        );
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );
