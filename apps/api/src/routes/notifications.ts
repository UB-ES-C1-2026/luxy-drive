import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireRole, requireUser, sameOrigin } from "../auth/session";

// Tells each client whose reservation matches `where` about its current status, unless
// they turned the notices off (US-024). It goes in the same batch as the change, after
// it, so a change that did not happen never notifies. One notice per reservation and
// status (UNIQUE), even when two requests compete.
export function notifyReservationChanges(db: D1Database, where: string, ...values: unknown[]) {
  return db
    .prepare(
      `INSERT OR IGNORE INTO notifications
         (user_id, reservation_id, experience_id, experience_title, status, created_at)
       SELECT reservations.client_id, reservations.id, experiences.id, experiences.title,
              reservations.status, reservations.decided_at
       FROM reservations
       JOIN experiences ON experiences.id = reservations.experience_id
       WHERE (${where})
         AND reservations.status IN ('confirmed', 'rejected', 'cancelled')
         AND NOT EXISTS (
           SELECT 1 FROM notification_preferences
           WHERE notification_preferences.user_id = reservations.client_id
             AND notification_preferences.reservation_changes = 0
         )`,
    )
    .bind(...values);
}

type NotificationRow = {
  id: number;
  reservation_id: number;
  experience_id: number;
  experience_title: string;
  status: "confirmed" | "rejected" | "cancelled";
  created_at: number;
  read_at: number | null;
};

const COLUMNS = "id, reservation_id, experience_id, experience_title, status, created_at, read_at";

function toNotification(row: NotificationRow) {
  return {
    id: row.id,
    reservationId: row.reservation_id,
    experienceId: row.experience_id,
    experienceTitle: row.experience_title,
    status: row.status,
    // UTC: the front shows it in Madrid time.
    createdAt: new Date(row.created_at * 1000).toISOString(),
    read: row.read_at !== null,
  };
}

const params = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

const preferencesBody = z.object({ reservationChanges: z.boolean() });

async function unreadCount(db: D1Database, userId: number) {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL")
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

// The session client's own notices: the user is always the session, never a field.
export const notifications = new Hono<AuthEnv>()
  .use(sameOrigin, requireUser, requireRole("client"))
  .get("/", async (c) => {
    const userId = c.get("user").id;
    try {
      const [list, preference] = await c.env.DB.batch([
        c.env.DB.prepare(
          `SELECT ${COLUMNS} FROM notifications WHERE user_id = ?
           ORDER BY created_at DESC, id DESC`,
        ).bind(userId),
        c.env.DB.prepare(
          "SELECT reservation_changes FROM notification_preferences WHERE user_id = ?",
        ).bind(userId),
      ]);
      const rows = (list?.results ?? []) as NotificationRow[];
      const stored = preference?.results[0] as { reservation_changes: 0 | 1 } | undefined;
      return c.json(
        {
          unreadCount: rows.filter((row) => row.read_at === null).length,
          // On by default: no stored preference means the client never turned them off.
          preferences: { reservationChanges: (stored?.reservation_changes ?? 1) === 1 },
          notifications: rows.map(toNotification),
        },
        200,
      );
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  .patch("/read-all", async (c) => {
    const userId = c.get("user").id;
    try {
      const { meta } = await c.env.DB.prepare(
        "UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL",
      )
        .bind(Math.floor(Date.now() / 1000), userId)
        .run();
      return c.json({ updated: meta.changes ?? 0, unreadCount: 0 }, 200);
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  .patch(
    "/preferences",
    zValidator("json", preferencesBody, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_preferences" } as const, 400);
    }),
    async (c) => {
      const { reservationChanges } = c.req.valid("json");
      try {
        await c.env.DB.prepare(
          `INSERT INTO notification_preferences (user_id, reservation_changes) VALUES (?, ?)
           ON CONFLICT (user_id) DO UPDATE SET reservation_changes = excluded.reservation_changes`,
        )
          .bind(c.get("user").id, reservationChanges ? 1 : 0)
          .run();
        return c.json({ reservationChanges }, 200);
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  )
  .patch(
    "/:id/read",
    zValidator("param", params, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    async (c) => {
      const { id } = c.req.valid("param");
      const userId = c.get("user").id;
      try {
        // Ownership is part of the WHERE; reading it again keeps the first read time.
        const row = await c.env.DB.prepare(
          `UPDATE notifications SET read_at = COALESCE(read_at, ?)
           WHERE id = ? AND user_id = ? RETURNING ${COLUMNS}`,
        )
          .bind(Math.floor(Date.now() / 1000), id, userId)
          .first<NotificationRow>();
        if (row) {
          return c.json(
            { ...toNotification(row), unreadCount: await unreadCount(c.env.DB, userId) },
            200,
          );
        }
        const exists = await c.env.DB.prepare("SELECT 1 FROM notifications WHERE id = ?")
          .bind(id)
          .first();
        return exists
          ? c.json({ error: "forbidden" } as const, 403)
          : c.json({ error: "not_found" } as const, 404);
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );
