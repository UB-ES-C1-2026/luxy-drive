import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Bindings } from "../env";

type PublicProviderRow = {
  id: number;
  name: string;
  trade_name: string | null;
  description: string | null;
  phone: string | null;
  verification_status: string | null;
};

const providerParam = z.object({
  id: z
    .string()
    .regex(/^[1-9]\d{0,14}$/)
    .transform(Number),
});

export const providers = new Hono<{ Bindings: Bindings }>().get(
  "/:id",
  zValidator("param", providerParam, (result, c) => {
    if (!result.success) return c.json({ error: "invalid_id" } as const, 400);
  }),
  async (c) => {
    const { id } = c.req.valid("param");
    try {
      const row = await c.env.DB.prepare(
        `SELECT users.id, users.name, provider_profiles.trade_name,
                provider_profiles.description, provider_profiles.phone,
                provider_verifications.status AS verification_status
         FROM users
         LEFT JOIN provider_profiles ON provider_profiles.user_id = users.id
         LEFT JOIN provider_verifications ON provider_verifications.user_id = users.id
         WHERE users.id = ? AND users.role = 'provider'`,
      )
        .bind(id)
        .first<PublicProviderRow>();

      if (!row) return c.json({ error: "not_found" } as const, 404);

      return c.json(
        {
          id: row.id,
          name: row.name,
          tradeName: row.trade_name,
          description: row.description,
          phone: row.phone,
          verified: row.verification_status === "verified",
        },
        200,
      );
    } catch {
      return c.json({ error: "internal_error" } as const, 500);
    }
  },
);
