import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requireUser, sameOrigin } from "../auth/session";
import { AVAILABLE_SEATS_SQL } from "../availability";
import { type ExperienceSummaryRow, toSummary } from "./experiences";

const experienceParam = z.object({
  experienceId: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

export const favorites = new Hono<AuthEnv>()
  .use(sameOrigin, requireUser)
  .get("/", async (c) => {
    const userId = c.get("user").id;
    try {
      const { results } = await c.env.DB.prepare(
        `SELECT experiences.id, experiences.title, experiences.category, experiences.location,
                experiences.service_at, experiences.capacity, experiences.price_cents,
                experiences.offer_type, experiences.booking_mode, experiences.image_url,
                CASE WHEN provider_verifications.status = 'verified' THEN 1 ELSE 0 END AS verified,
                ${AVAILABLE_SEATS_SQL} AS available_seats
         FROM favorites
         JOIN experiences ON experiences.id = favorites.experience_id
         LEFT JOIN provider_verifications ON provider_verifications.user_id = experiences.provider_id
         WHERE favorites.user_id = ? AND experiences.published = 1 AND experiences.hidden_at IS NULL
         ORDER BY favorites.created_at DESC, favorites.experience_id DESC`,
      )
        .bind(userId)
        .all<ExperienceSummaryRow>();

      return c.json(results.map(toSummary), 200);
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  })
  .post(
    "/:experienceId",
    zValidator("param", experienceParam, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    async (c) => {
      const { experienceId } = c.req.valid("param");
      const userId = c.get("user").id;
      const now = Math.floor(Date.now() / 1000);
      try {
        const experience = await c.env.DB.prepare(
          "SELECT id FROM experiences WHERE id = ? AND published = 1 AND hidden_at IS NULL",
        )
          .bind(experienceId)
          .first<{ id: number }>();

        if (!experience) return c.json({ error: "not_found" } as const, 404);

        const inserted = await c.env.DB.prepare(
          "INSERT OR IGNORE INTO favorites (user_id, experience_id, created_at) VALUES (?, ?, ?)",
        )
          .bind(userId, experienceId, now)
          .run();

        const status = inserted.meta.changes > 0 ? 201 : 200;
        return c.json({ experienceId, saved: true } as const, status);
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  )
  .delete(
    "/:experienceId",
    zValidator("param", experienceParam, (result, c) => {
      if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
    }),
    async (c) => {
      const { experienceId } = c.req.valid("param");
      const userId = c.get("user").id;
      try {
        await c.env.DB.prepare("DELETE FROM favorites WHERE user_id = ? AND experience_id = ?")
          .bind(userId, experienceId)
          .run();

        return c.body(null, 204);
      } catch {
        return c.json({ error: "internal_error" } as const, 500);
      }
    },
  );
