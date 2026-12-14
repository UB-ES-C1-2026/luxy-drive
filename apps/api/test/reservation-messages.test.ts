import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";

const base = "https://example.com/api";
const origin = "https://example.com";
let now: number;
let clientCookie: string;
let clientId: number;
let providerCookie: string;
let providerId: number;
let otherClientCookie: string;
let otherProviderCookie: string;
let reservationId: number;

async function signup(kind: "client" | "provider", name: string, email: string) {
  const path = kind === "provider" ? "/auth/signup/provider" : "/auth/signup";
  const response = await SELF.fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ name, email, password: "secret123" }),
  });
  const { id } = (await response.json()) as { id: number };
  return { id, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "" };
}

function send(id: number | string, body: unknown, cookie?: string, reqOrigin = origin) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: reqOrigin,
  };
  if (cookie) headers.cookie = cookie;
  return SELF.fetch(`${base}/reservations/${id}/messages`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM reservation_messages").run();
  await env.DB.prepare("DELETE FROM reservations").run();
  await env.DB.prepare("DELETE FROM experiences").run();
  await env.DB.prepare("DELETE FROM sessions").run();
  await env.DB.prepare("DELETE FROM users").run();

  const client = await signup("client", "Ana Cliente", "ana@example.com");
  clientId = client.id;
  clientCookie = client.cookie;

  const provider = await signup("provider", "Carlos Proveedor", "carlos@example.com");
  providerId = provider.id;
  providerCookie = provider.cookie;

  otherClientCookie = (await signup("client", "Otro Cliente", "otro-c@example.com")).cookie;
  otherProviderCookie = (await signup("provider", "Otro Proveedor", "otro-p@example.com")).cookie;

  await env.DB.prepare(
    `INSERT INTO experiences
      (id, provider_id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, published, offer_active, offer_expires_at)
     VALUES (1, ?, 'Velero en Palma', 'Ficticia', 'yacht', 'Velero', 'Palma', ?, 6, 90000, 1, 1, ?)`,
  )
    .bind(providerId, now + 86400, now + 86400)
    .run();

  const created = await env.DB.prepare(
    `INSERT INTO reservations (experience_id, client_id, status, price_cents, created_at)
     VALUES (1, ?, 'pending', 90000, ?)
     RETURNING id`,
  )
    .bind(clientId, now)
    .first<{ id: number }>();

  reservationId = created?.id ?? 0;
});

it("rejects unauthenticated requests with 401 and cross-origin POST with 403", async () => {
  const read = await SELF.fetch(`${base}/reservations/${reservationId}/messages`);
  expect(read.status).toBe(401);
  expect(await read.json()).toEqual({ error: "unauthorized" });

  const write = await send(reservationId, { body: "Hola" });
  expect(write.status).toBe(401);
  expect(await write.json()).toEqual({ error: "unauthorized" });

  const badOrigin = await send(reservationId, { body: "Hola" }, clientCookie, "https://evil.test");
  expect(badOrigin.status).toBe(403);
  expect(await badOrigin.json()).toEqual({ error: "invalid_origin" });
});

it("rejects invalid ids with 400 and missing reservations with 404", async () => {
  const badGet = await SELF.fetch(`${base}/reservations/abc/messages`, {
    headers: { cookie: clientCookie },
  });
  expect(badGet.status).toBe(400);
  expect(await badGet.json()).toEqual({ error: "invalid_id" });

  const badPost = await send("0", { body: "Hola" }, clientCookie);
  expect(badPost.status).toBe(400);
  expect(await badPost.json()).toEqual({ error: "invalid_id" });

  const missingGet = await SELF.fetch(`${base}/reservations/999999/messages`, {
    headers: { cookie: clientCookie },
  });
  expect(missingGet.status).toBe(404);
  expect(await missingGet.json()).toEqual({ error: "not_found" });

  const missingPost = await send(999999, { body: "Hola" }, providerCookie);
  expect(missingPost.status).toBe(404);
  expect(await missingPost.json()).toEqual({ error: "not_found" });
});

it("forbids non-participating clients and providers from reading or writing", async () => {
  const created = await send(reservationId, { body: "Mensaje privado" }, clientCookie);
  expect(created.status).toBe(201);

  for (const intruder of [otherClientCookie, otherProviderCookie]) {
    const read = await SELF.fetch(`${base}/reservations/${reservationId}/messages`, {
      headers: { cookie: intruder },
    });
    expect(read.status).toBe(403);
    expect(await read.json()).toEqual({ error: "forbidden" });

    const write = await send(reservationId, { body: "Intruso" }, intruder);
    expect(write.status).toBe(403);
    expect(await write.json()).toEqual({ error: "forbidden" });
  }
});

it("validates message length (empty, whitespace-only, > 1000 rejected; 1000 allowed)", async () => {
  for (const invalidBody of ["", "   ", "a".repeat(1001)]) {
    for (const cookie of [clientCookie, providerCookie]) {
      const res = await send(reservationId, { body: invalidBody }, cookie);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "invalid_message" });
    }
  }

  const maxAllowed = "a".repeat(1000);
  const ok = await send(reservationId, { body: maxAllowed }, clientCookie);
  expect(ok.status).toBe(201);
  const saved = (await ok.json()) as { body: string };
  expect(saved.body).toBe(maxAllowed);
});

it("allows client and provider to exchange messages in chronological order without exposing emails", async () => {
  const first = await send(reservationId, { body: "¿Dónde nos vemos?" }, clientCookie);
  expect(first.status).toBe(201);
  const firstJson = (await first.json()) as Record<string, unknown>;
  expect(firstJson).toEqual({
    id: expect.any(Number),
    reservationId,
    senderId: clientId,
    senderName: "Ana Cliente",
    body: "¿Dónde nos vemos?",
    createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
  });
  expect(firstJson).not.toHaveProperty("email");

  const second = await send(reservationId, { body: "En el pantalán 3." }, providerCookie);
  expect(second.status).toBe(201);
  const secondJson = (await second.json()) as Record<string, unknown>;
  expect(secondJson).toMatchObject({
    reservationId,
    senderId: providerId,
    senderName: "Carlos Proveedor",
    body: "En el pantalán 3.",
  });

  for (const cookie of [clientCookie, providerCookie]) {
    const history = await SELF.fetch(`${base}/reservations/${reservationId}/messages`, {
      headers: { cookie },
    });
    expect(history.status).toBe(200);
    const messages = (await history.json()) as { senderName: string; body: string }[];
    expect(messages.map((m) => [m.senderName, m.body])).toEqual([
      ["Ana Cliente", "¿Dónde nos vemos?"],
      ["Carlos Proveedor", "En el pantalán 3."],
    ]);
  }
});
