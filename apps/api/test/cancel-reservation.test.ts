import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import app from "../src/index";

const base = "https://example.com/api";
const origin = "https://example.com";
const DAY = 24 * 60 * 60;
let now: number;
let client: string;
let otherClient: string;
let provider: string;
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

async function listing({
  id = 1,
  serviceAt = now + 3 * DAY,
  expiresAt = now + 3 * DAY,
  active = 1,
} = {}) {
  await env.DB.prepare(
    `INSERT INTO experiences
      (id, provider_id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, published, offer_active, offer_expires_at)
     VALUES (?, ?, 'Velero en Palma', 'Ficticia', 'yacht', 'Velero', 'Palma', ?, 6, 90000, 1, ?, ?)`,
  )
    .bind(id, providerId, serviceAt, active, expiresAt)
    .run();
}

async function createReservation(experienceId = 1, cookie = client) {
  const response = await SELF.fetch(`${base}/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie },
    body: JSON.stringify({ experienceId }),
  });
  return ((await response.json()) as { id: number }).id;
}

async function setStatus(id: number, status: "confirmed" | "rejected") {
  await env.DB.prepare("UPDATE reservations SET status = ?, decided_at = ? WHERE id = ?")
    .bind(status, now, id)
    .run();
}

function cancel(id: string | number, cookie = client, headers: Record<string, string> = {}) {
  return SELF.fetch(`${base}/reservations/${id}/cancel`, {
    method: "PATCH",
    headers: { origin, cookie, ...headers },
  });
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM reservations").run();
  await env.DB.prepare("DELETE FROM experiences").run();
  await env.DB.prepare("DELETE FROM sessions").run();
  await env.DB.prepare("DELETE FROM users").run();
  client = (await signup("client", "client@example.com")).cookie;
  otherClient = (await signup("client", "other@example.com")).cookie;
  const prov = await signup("provider", "provider@example.com");
  provider = prov.cookie;
  providerId = prov.id;
});

afterEach(() => {
  vi.restoreAllMocks();
});

it("cancels a pending reservation anytime and lets the client request again", async () => {
  // Even within 24h of service, a pending request can be cancelled.
  await listing({ serviceAt: now + 6 * 3600, expiresAt: now + 6 * 3600 });
  const id = await createReservation();

  const response = await cancel(id);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(expect.objectContaining({ id, status: "cancelled" }));

  const again = await SELF.fetch(`${base}/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: client },
    body: JSON.stringify({ experienceId: 1 }),
  });
  expect(again.status).toBe(201);
});

it("cancels a confirmed reservation with more than 24h left and returns the experience to the catalog", async () => {
  await listing({ serviceAt: now + 3 * DAY, expiresAt: now + 3 * DAY });
  const id = await createReservation();
  await setStatus(id, "confirmed");

  expect(await (await SELF.fetch(`${base}/experiences`)).json()).toEqual([]);
  expect((await SELF.fetch(`${base}/experiences/1`)).status).toBe(410);

  const response = await cancel(id);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(expect.objectContaining({ id, status: "cancelled" }));

  const catalog = (await (await SELF.fetch(`${base}/experiences`)).json()) as { id: number }[];
  expect(catalog.map((e) => e.id)).toEqual([1]);
  expect((await SELF.fetch(`${base}/experiences/1`)).status).toBe(200);
});

it("keeps a withdrawn experience unavailable after cancelling its confirmed reservation", async () => {
  await listing({ serviceAt: now + 3 * DAY, expiresAt: now + 3 * DAY });
  const id = await createReservation();
  await setStatus(id, "confirmed");
  await env.DB.prepare("UPDATE experiences SET offer_active = 0 WHERE id = 1").run();

  const response = await cancel(id);
  expect(response.status).toBe(200);
  expect((await SELF.fetch(`${base}/experiences/1`)).status).toBe(410);
});

it("refuses cancelling a confirmed reservation within 24h of service", async () => {
  await listing({ serviceAt: now + 12 * 3600, expiresAt: now + 12 * 3600 });
  const id = await createReservation();
  await setStatus(id, "confirmed");

  const response = await cancel(id);
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "cancellation_window_closed" });

  const row = await env.DB.prepare("SELECT status FROM reservations WHERE id = ?").bind(id).first();
  expect(row).toEqual({ status: "confirmed" });
});

it("refuses cancelling a confirmed reservation whose service has already passed", async () => {
  await listing({ serviceAt: now + 3 * DAY, expiresAt: now + 3 * DAY });
  const id = await createReservation();
  await setStatus(id, "confirmed");
  await env.DB.prepare("UPDATE experiences SET service_at = ? WHERE id = 1")
    .bind(now - 3600)
    .run();

  const response = await cancel(id);
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "cancellation_window_closed" });
});

it("refuses cancelling an already rejected or cancelled reservation", async () => {
  await listing();
  const id = await createReservation();
  await setStatus(id, "rejected");
  expect((await cancel(id)).status).toBe(409);

  const id2 = await createReservation(1, otherClient);
  expect((await cancel(id2, otherClient)).status).toBe(200);
  const twice = await cancel(id2, otherClient);
  expect(twice.status).toBe(409);
  expect(await twice.json()).toEqual({ error: "not_cancellable" });
});

it("rejects another client, a provider, anonymous callers and foreign origins", async () => {
  await listing();
  const id = await createReservation();

  const byOther = await cancel(id, otherClient);
  expect(byOther.status).toBe(403);
  expect(await byOther.json()).toEqual({ error: "forbidden" });

  const byProvider = await cancel(id, provider);
  expect(byProvider.status).toBe(403);
  expect(await byProvider.json()).toEqual({ error: "forbidden" });

  const anonymous = await cancel(id, "");
  expect(anonymous.status).toBe(401);
  expect(await anonymous.json()).toEqual({ error: "unauthorized" });

  const badOrigin = await cancel(id, client, { origin: "https://evil.example" });
  expect(badOrigin.status).toBe(403);
  expect(await badOrigin.json()).toEqual({ error: "invalid_origin" });

  const row = await env.DB.prepare("SELECT status FROM reservations WHERE id = ?").bind(id).first();
  expect(row).toEqual({ status: "pending" });
});

it("returns 404 for a missing reservation and 400 for an invalid id", async () => {
  const missing = await cancel(999);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "not_found" });

  for (const id of ["abc", "0", "-1", "1.5"]) {
    const response = await cancel(id);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_id" });
  }
});

it("returns 500 without leaking database details", async () => {
  await listing();
  const id = await createReservation();
  const originalPrepare = env.DB.prepare.bind(env.DB);
  vi.spyOn(env.DB, "prepare").mockImplementation((sql) => {
    if (sql.includes("UPDATE reservations")) throw new Error("internal db failure");
    return originalPrepare(sql);
  });
  const response = await app.request(
    `${base}/reservations/${id}/cancel`,
    { method: "PATCH", headers: { origin, cookie: client } },
    env,
  );
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: "internal_error" });
});
