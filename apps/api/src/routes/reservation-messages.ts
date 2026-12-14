import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireUser, sameOrigin } from "../auth/session";

type ReservationParticipantsRow = {
  client_id: number;
  provider_id: number;
};

type MessageRow = {
  id: number;
  reservation_id: number;
  sender_id: number;
  sender_name: string;
  body: string;
  created_at: number;
};

const reservationParam = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

const messageBody = z.object({
  body: z.string().trim().min(1).max(1000),
});

function toMessage(row: MessageRow) {
  return {
    id: row.id,
    reservationId: row.reservation_id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    body: row.body,
    createdAt: new Date(row.created_at * 1000).toISOString(),
  };
}

async function getParticipants(db: D1Database, reservationId: number) {
  return db
    .prepare(
      `SELECT reservations.client_id, experiences.provider_id
       FROM reservations
       JOIN experiences ON experiences.id = reservations.experience_id
       WHERE reservations.id = ?`,
    )
    .bind(reservationId)
    .first<ReservationParticipantsRow>();
}

// Mounted before "/reservations" without a router-level role guard so both client
// and provider participants can access their reservation conversation.
export const reservationMessages = new Hono<AuthEnv>()
  .get(
    "/:id/messages",
    requireUser,
    zValidator("param", reservationParam, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const userId = c.get("user").id;
      try {
        const participants = await getParticipants(c.env.DB, id);
        if (!participants) return c.json({ error: "not_found" } as const, 404);
        if (participants.client_id !== userId && participants.provider_id !== userId) {
          return c.json({ error: "forbidden" } as const, 403);
        }

        const { results } = await c.env.DB.prepare(
          `SELECT reservation_messages.id, reservation_messages.reservation_id,
                  reservation_messages.sender_id, users.name AS sender_name,
                  reservation_messages.body, reservation_messages.created_at
           FROM reservation_messages
           JOIN users ON users.id = reservation_messages.sender_id
           WHERE reservation_messages.reservation_id = ?
           ORDER BY reservation_messages.created_at ASC, reservation_messages.id ASC`,
        )
          .bind(id)
          .all<MessageRow>();

        return c.json(results.map(toMessage), 200);
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  )
  .post(
    "/:id/messages",
    sameOrigin,
    requireUser,
    zValidator("param", reservationParam, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    zValidator("json", messageBody, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_message" } as const, 400);
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const { body } = c.req.valid("json");
      const user = c.get("user");
      const now = Math.floor(Date.now() / 1000);
      try {
        const participants = await getParticipants(c.env.DB, id);
        if (!participants) return c.json({ error: "not_found" } as const, 404);
        if (participants.client_id !== user.id && participants.provider_id !== user.id) {
          return c.json({ error: "forbidden" } as const, 403);
        }

        const created = await c.env.DB.prepare(
          `INSERT INTO reservation_messages (reservation_id, sender_id, body, created_at)
           VALUES (?, ?, ?, ?)
           RETURNING id, reservation_id, sender_id, body, created_at`,
        )
          .bind(id, user.id, body, now)
          .first<Omit<MessageRow, "sender_name">>();

        if (!created) return c.json({ error: "internal_error" } as const, 500);

        return c.json(
          toMessage({
            ...created,
            sender_name: user.name,
          }),
          201,
        );
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );
