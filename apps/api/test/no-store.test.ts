import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";

// BUG-005: Chrome keeps a 410 with no Cache-Control forever, so every API answer opts out.
const now = () => Math.floor(Date.now() / 1000);

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM experiences").run();
});

async function insert(id: number, offerExpiresAt: number) {
  await env.DB.prepare(
    `INSERT INTO experiences
      (id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, published, offer_active, offer_expires_at, offer_type)
     VALUES (?, 'Demo cruise', 'Fictitious sailing day', 'yacht', 'Demo yacht', 'Palma',
             ?, 8, 650000, 1, 1, ?, 'standard')`,
  )
    .bind(id, now() + 86400, offerExpiresAt)
    .run();
}

it("marks a successful answer as not storable", async () => {
  await insert(1, now() + 3600);
  const res = await SELF.fetch("https://example.com/api/experiences/1");
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
});

it("marks a 410 as not storable, and the listing is seen again once it is available", async () => {
  await insert(2, now() - 60);
  const gone = await SELF.fetch("https://example.com/api/experiences/2");
  expect(gone.status).toBe(410);
  expect(gone.headers.get("cache-control")).toBe("no-store");

  await env.DB.prepare("UPDATE experiences SET offer_expires_at = ? WHERE id = 2")
    .bind(now() + 3600)
    .run();
  const back = await SELF.fetch("https://example.com/api/experiences/2");
  expect(back.status).toBe(200);
  expect(back.headers.get("cache-control")).toBe("no-store");
});

it("marks errors and unknown API routes as not storable", async () => {
  const invalid = await SELF.fetch("https://example.com/api/experiences/abc");
  expect(invalid.status).toBe(400);
  expect(invalid.headers.get("cache-control")).toBe("no-store");

  const unknown = await SELF.fetch("https://example.com/api/no-existe");
  expect(unknown.status).toBe(404);
  expect(unknown.headers.get("cache-control")).toBe("no-store");
});
