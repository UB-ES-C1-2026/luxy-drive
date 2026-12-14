import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";

const base = "https://example.com/api";
const origin = "https://example.com";
let now: number;
let providerId: number;
let clientId: number;

async function signup(kind: "client" | "provider", email: string) {
  const path = kind === "provider" ? "/auth/signup/provider" : "/auth/signup";
  const response = await SELF.fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ name: "Demo", email, password: "secret123" }),
  });
  const { id } = (await response.json()) as { id: number };
  return id;
}

async function seedExperience({
  id,
  title = `Experiencia ${id}`,
  category = "yacht",
  serviceAt = now + 86400 * 5,
  published = 1,
  active = 1,
  expiresAt = now + 86400 * 10,
}: {
  id: number;
  title?: string;
  category?: "jet" | "yacht" | "camper";
  serviceAt?: number;
  published?: 0 | 1;
  active?: 0 | 1;
  expiresAt?: number;
}) {
  await env.DB.prepare(
    `INSERT INTO experiences
      (id, provider_id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, published, offer_active, offer_expires_at)
     VALUES (?, ?, ?, 'Ficticia', ?, 'Vehiculo', 'Palma', ?, 6, 90000, ?, ?, ?)`,
  )
    .bind(id, providerId, title, category, serviceAt, published, active, expiresAt)
    .run();
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM reservations").run();
  await env.DB.prepare("DELETE FROM experiences").run();
  await env.DB.prepare("DELETE FROM sessions").run();
  await env.DB.prepare("DELETE FROM users").run();
  providerId = await signup("provider", "provider@example.com");
  clientId = await signup("client", "client@example.com");
});

it("rejects invalid ids with 400 and missing or draft experiences with 404", async () => {
  await seedExperience({ id: 2, published: 0 });

  const invalid = await SELF.fetch(`${base}/experiences/abc/suggestions`);
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ error: "invalid_id" });

  const missing = await SELF.fetch(`${base}/experiences/999/suggestions`);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "not_found" });

  const draft = await SELF.fetch(`${base}/experiences/2/suggestions`);
  expect(draft.status).toBe(404);
  expect(await draft.json()).toEqual({ error: "not_found" });
});

it("returns up to 3 available suggestions prioritizing same category and closest date", async () => {
  await seedExperience({ id: 1, category: "yacht", serviceAt: now + 86400 * 5 });
  // Same category, closest date (+1 day)
  await seedExperience({ id: 2, category: "yacht", serviceAt: now + 86400 * 6 });
  // Same category, further date (+4 days)
  await seedExperience({ id: 3, category: "yacht", serviceAt: now + 86400 * 9 });
  // Different category, exact same date (should come after same category)
  await seedExperience({ id: 4, category: "jet", serviceAt: now + 86400 * 5 });
  // Different category, further date (4th available, should be excluded by LIMIT 3)
  await seedExperience({ id: 5, category: "camper", serviceAt: now + 86400 * 12 });
  // Unavailable listings (draft, withdrawn, expired, confirmed) must never appear
  await seedExperience({ id: 6, category: "yacht", serviceAt: now + 86400 * 5, published: 0 });
  await seedExperience({ id: 7, category: "yacht", serviceAt: now + 86400 * 5, active: 0 });
  await seedExperience({
    id: 8,
    category: "yacht",
    serviceAt: now + 86400 * 5,
    expiresAt: now - 60,
  });
  await seedExperience({ id: 9, category: "yacht", serviceAt: now + 86400 * 5 });
  await env.DB.prepare(
    `INSERT INTO reservations (experience_id, client_id, status, price_cents, created_at, decided_at)
     VALUES (9, ?, 'confirmed', 90000, ?, ?)`,
  )
    .bind(clientId, now, now)
    .run();

  const res = await SELF.fetch(`${base}/experiences/1/suggestions`);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { id: number }[];
  expect(body.map((item) => item.id)).toEqual([2, 3, 4]);
});

it("still returns available suggestions when the target experience is unavailable (410)", async () => {
  // Withdrawn experience
  await seedExperience({ id: 10, category: "jet", active: 0, serviceAt: now + 86400 * 3 });
  // Reserved experience
  await seedExperience({ id: 11, category: "jet", serviceAt: now + 86400 * 3 });
  await env.DB.prepare(
    `INSERT INTO reservations (experience_id, client_id, status, price_cents, created_at, decided_at)
     VALUES (11, ?, 'confirmed', 90000, ?, ?)`,
  )
    .bind(clientId, now, now)
    .run();
  // Past experience
  await seedExperience({ id: 12, category: "jet", serviceAt: now - 3600 });
  // Available alternative
  await seedExperience({ id: 13, category: "jet", serviceAt: now + 86400 * 4 });

  for (const id of [10, 11, 12]) {
    const detail = await SELF.fetch(`${base}/experiences/${id}`);
    expect(detail.status).toBe(410);

    const suggestions = await SELF.fetch(`${base}/experiences/${id}/suggestions`);
    expect(suggestions.status).toBe(200);
    const body = (await suggestions.json()) as { id: number }[];
    expect(body.map((item) => item.id)).toEqual([13]);
  }
});

it("returns an empty array when no other available experiences exist", async () => {
  await seedExperience({ id: 20, category: "camper" });

  const res = await SELF.fetch(`${base}/experiences/20/suggestions`);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual([]);
});
