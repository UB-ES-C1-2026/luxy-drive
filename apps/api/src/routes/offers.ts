import { Hono } from "hono";
import { AVAILABLE } from "../availability";
import type { Bindings } from "../env";

type OfferRow = {
  id: number;
  title: string;
  category: "jet" | "yacht" | "camper";
  location: string;
  service_at: number;
  price_cents: number;
  original_price_cents: number;
  offer_type: "empty_leg" | "last_minute";
  offer_expires_at: number;
  verified: 0 | 1;
  image_url: string | null;
};

export const offers = new Hono<{ Bindings: Bindings }>().get("/", async (c) => {
  const now = Math.floor(Date.now() / 1000);
  try {
    // Without an original price above the current one there is no discount to show.
    const { results } = await c.env.DB.prepare(
      `SELECT experiences.id, experiences.title, experiences.category, experiences.location,
              experiences.service_at, experiences.price_cents, experiences.original_price_cents,
              experiences.offer_type, experiences.offer_expires_at,
              CASE WHEN provider_verifications.status = 'verified' THEN 1 ELSE 0 END AS verified,
              experiences.image_url
       FROM experiences
       LEFT JOIN provider_verifications ON provider_verifications.user_id = experiences.provider_id
       WHERE ${AVAILABLE}
         AND experiences.offer_type IN ('last_minute', 'empty_leg')
         AND experiences.original_price_cents > experiences.price_cents
       ORDER BY experiences.offer_expires_at, experiences.id`,
    )
      .bind(now, now)
      .all<OfferRow>();

    return c.json(
      results.map((row) => ({
        id: row.id,
        title: row.title,
        category: row.category,
        location: row.location,
        serviceAt: new Date(row.service_at * 1000).toISOString(),
        price: row.price_cents / 100,
        originalPrice: row.original_price_cents / 100,
        currency: "EUR" as const,
        priceUnit: "experiencia completa" as const,
        offerType: row.offer_type,
        offerExpiresAt: new Date(row.offer_expires_at * 1000).toISOString(),
        verified: row.verified === 1,
        imageUrl: row.image_url,
      })),
      200,
    );
  } catch {
    return c.json({ error: "internal_error" } as const, 500);
  }
});
