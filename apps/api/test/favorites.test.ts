import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";

const base = "https://example.com/api";
const origin = "https://example.com";
let now: number;
let clientCookie: string;
let otherClientCookie: string;
let providerId: number;

async function signup(kind: "client" | "provider", email: string) {
  const path = kind === "provider" ? "/auth/signup/provider" : "/auth/signup";
  const response = await SELF.fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ name: "Demo", email, password: "secret123" }),
  });
  const { id } = (await response.json()) as { id: number };
  return { id, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "" };
}

async function seedExperience({
  id = 1,
  title = "Velero en Palma",
  published = 1,
}: {
  id?: number;
  title?: string;
  published?: 0 | 1;
} = {}) {
  await env.DB.prepare(
    `INSERT INTO experiences
      (id, provider_id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, published, offer_active, offer_expires_at)
     VALUES (?, ?, ?, 'Ficticia', 'yacht', 'Velero', 'Palma', ?, 6, 90000, ?, 1, ?)`,
  )
    .bind(id, providerId, title, now + 86400, published, now + 86400)
    .run();
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM favorites").run();
  await env.DB.prepare("DELETE FROM reservations").run();
  await env.DB.prepare("DELETE FROM experiences").run();
  await env.DB.prepare("DELETE FROM sessions").run();
  await env.DB.prepare("DELETE FROM users").run();
  clientCookie = (await signup("client", "client@example.com")).cookie;
  otherClientCookie = (await signup("client", "other@example.com")).cookie;
  providerId = (await signup("provider", "provider@example.com")).id;
});

it("rejects unauthenticated requests with 401", async () => {
  await seedExperience({ id: 1 });

  const list = await SELF.fetch(`${base}/favorites`);
  expect(list.status).toBe(401);
  expect(await list.json()).toEqual({ error: "unauthorized" });

  const save = await SELF.fetch(`${base}/favorites/1`, {
    method: "POST",
    headers: { origin },
  });
  expect(save.status).toBe(401);
  expect(await save.json()).toEqual({ error: "unauthorized" });

  const remove = await SELF.fetch(`${base}/favorites/1`, {
    method: "DELETE",
    headers: { origin },
  });
  expect(remove.status).toBe(401);
  expect(await remove.json()).toEqual({ error: "unauthorized" });
});

it("rejects cross-origin mutations with 403", async () => {
  await seedExperience({ id: 1 });

  const save = await SELF.fetch(`${base}/favorites/1`, {
    method: "POST",
    headers: { origin: "https://evil.example", cookie: clientCookie },
  });
  expect(save.status).toBe(403);
  expect(await save.json()).toEqual({ error: "invalid_origin" });
});

it("rejects invalid experience ids with 400", async () => {
  const save = await SELF.fetch(`${base}/favorites/abc`, {
    method: "POST",
    headers: { origin, cookie: clientCookie },
  });
  expect(save.status).toBe(400);
  expect(await save.json()).toEqual({ error: "invalid_id" });

  const remove = await SELF.fetch(`${base}/favorites/0`, {
    method: "DELETE",
    headers: { origin, cookie: clientCookie },
  });
  expect(remove.status).toBe(400);
  expect(await remove.json()).toEqual({ error: "invalid_id" });
});

it("returns 404 when saving a missing or draft experience", async () => {
  await seedExperience({ id: 2, published: 0 });

  const missing = await SELF.fetch(`${base}/favorites/999`, {
    method: "POST",
    headers: { origin, cookie: clientCookie },
  });
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "not_found" });

  const draft = await SELF.fetch(`${base}/favorites/2`, {
    method: "POST",
    headers: { origin, cookie: clientCookie },
  });
  expect(draft.status).toBe(404);
  expect(await draft.json()).toEqual({ error: "not_found" });
});

it("saves, lists, isolates per user, and removes favorites idempotently", async () => {
  await seedExperience({ id: 1, title: "Velero en Palma" });
  await seedExperience({ id: 2, title: "Jet privado a Ibiza" });

  const initial = await SELF.fetch(`${base}/favorites`, {
    headers: { cookie: clientCookie },
  });
  expect(initial.status).toBe(200);
  expect(await initial.json()).toEqual([]);

  const firstSave = await SELF.fetch(`${base}/favorites/1`, {
    method: "POST",
    headers: { origin, cookie: clientCookie },
  });
  expect(firstSave.status).toBe(201);
  expect(await firstSave.json()).toEqual({ experienceId: 1, saved: true });

  // Saving the same favorite twice is idempotent.
  const duplicateSave = await SELF.fetch(`${base}/favorites/1`, {
    method: "POST",
    headers: { origin, cookie: clientCookie },
  });
  expect(duplicateSave.status).toBe(200);
  expect(await duplicateSave.json()).toEqual({ experienceId: 1, saved: true });

  const secondSave = await SELF.fetch(`${base}/favorites/2`, {
    method: "POST",
    headers: { origin, cookie: clientCookie },
  });
  expect(secondSave.status).toBe(201);

  const list = await SELF.fetch(`${base}/favorites`, {
    headers: { cookie: clientCookie },
  });
  expect(list.status).toBe(200);
  expect(await list.json()).toEqual([
    {
      id: 2,
      title: "Jet privado a Ibiza",
      category: "yacht",
      location: "Palma",
      serviceAt: new Date((now + 86400) * 1000).toISOString(),
      price: 900,
      currency: "EUR",
      priceUnit: "experiencia completa",
      offerType: "standard",
      bookingMode: "private",
      availableSeats: 6,
      pricePerSeat: 150,
      imageUrl: null,
      verified: false,
    },
    {
      id: 1,
      title: "Velero en Palma",
      category: "yacht",
      location: "Palma",
      serviceAt: new Date((now + 86400) * 1000).toISOString(),
      price: 900,
      currency: "EUR",
      priceUnit: "experiencia completa",
      offerType: "standard",
      bookingMode: "private",
      availableSeats: 6,
      pricePerSeat: 150,
      imageUrl: null,
      verified: false,
    },
  ]);

  // Another user does not see this user's favorites.
  const otherList = await SELF.fetch(`${base}/favorites`, {
    headers: { cookie: otherClientCookie },
  });
  expect(otherList.status).toBe(200);
  expect(await otherList.json()).toEqual([]);

  // Deleting removes only the selected favorite and is idempotent.
  const remove = await SELF.fetch(`${base}/favorites/1`, {
    method: "DELETE",
    headers: { origin, cookie: clientCookie },
  });
  expect(remove.status).toBe(204);

  const removeAgain = await SELF.fetch(`${base}/favorites/1`, {
    method: "DELETE",
    headers: { origin, cookie: clientCookie },
  });
  expect(removeAgain.status).toBe(204);

  const afterRemove = await SELF.fetch(`${base}/favorites`, {
    headers: { cookie: clientCookie },
  });
  expect(afterRemove.status).toBe(200);
  expect(((await afterRemove.json()) as { id: number }[]).map((item) => item.id)).toEqual([2]);
});
