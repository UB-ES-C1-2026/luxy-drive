import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";
import { hashPassword } from "../src/auth/password";

// US-031.b: a client sends their (fictitious) identity data and follows its review; the
// provider sees whether the client of a request is verified.
const base = "https://example.com/api";
const origin = "https://example.com";
let now: number;
let client: { id: number; cookie: string };
let other: { id: number; cookie: string };
let provider: { id: number; cookie: string };

const identity = {
  fullName: "Lucía Demo Ficticia",
  documentNumber: "x1234567l",
  birthDate: "1990-05-17",
};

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

function submit(body: unknown = identity, cookie = client.cookie) {
  return SELF.fetch(`${base}/client/verification`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

async function status(cookie = client.cookie) {
  const response = await SELF.fetch(`${base}/client/verification`, {
    headers: cookie ? { cookie } : {},
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function stored(userId = client.id) {
  return env.DB.prepare("SELECT * FROM client_verifications WHERE user_id = ?")
    .bind(userId)
    .first<Record<string, unknown>>();
}

async function resolve(userId: number, decision: "verified" | "rejected", reason?: string) {
  await env.DB.prepare(
    "UPDATE client_verifications SET status = ?, reason = ?, resolved_at = ? WHERE user_id = ?",
  )
    .bind(decision, reason ?? null, now, userId)
    .run();
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  for (const table of [
    "client_verifications",
    "reservations",
    "experiences",
    "sessions",
    "users",
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
  client = await signup("client", "client@example.com");
  other = await signup("client", "other@example.com");
  provider = await signup("provider", "provider@example.com");
});

it("starts unverified", async () => {
  expect(await status()).toEqual({
    status: 200,
    body: { status: "unverified", reason: null, submittedAt: null, resolvedAt: null },
  });
});

it("sends a request that stays pending, without returning the identity data", async () => {
  const response = await submit();
  expect(response.status).toBe(201);
  const body = await response.json();
  expect(body).toEqual({
    status: "pending",
    reason: null,
    submittedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/),
    resolvedAt: null,
  });
  expect((await status()).body).toEqual(body);
  expect(await stored()).toEqual(
    expect.objectContaining({
      status: "pending",
      full_name: "Lucía Demo Ficticia",
      document_number: "X1234567L",
      birth_date: "1990-05-17",
    }),
  );
});

it("refuses a duplicate while one is pending, without changing it", async () => {
  await submit();
  const before = await stored();
  const again = await submit({ ...identity, fullName: "Otro Nombre" });
  expect(again.status).toBe(409);
  expect(await again.json()).toEqual({ error: "already_pending" });
  expect(await stored()).toEqual(before);
});

it("registers only one request when several arrive at the same time", async () => {
  const responses = await Promise.all([submit(), submit(), submit()]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409]);
});

it("shows a verified identity and refuses a new request", async () => {
  await submit();
  await resolve(client.id, "verified");
  expect((await status()).body).toEqual(
    expect.objectContaining({ status: "verified", reason: null, resolvedAt: expect.any(String) }),
  );
  const again = await submit();
  expect(again.status).toBe(409);
  expect(await again.json()).toEqual({ error: "already_verified" });
});

it("shows the reason of a rejection and lets the client send it again", async () => {
  await submit();
  await resolve(client.id, "rejected", "El documento no coincide con el nombre");
  expect((await status()).body).toEqual(
    expect.objectContaining({
      status: "rejected",
      reason: "El documento no coincide con el nombre",
    }),
  );

  const again = await submit({ ...identity, documentNumber: "Y7654321Z" });
  expect(again.status).toBe(201);
  expect(await again.json()).toEqual(
    expect.objectContaining({ status: "pending", reason: null, resolvedAt: null }),
  );
  expect(await stored()).toEqual(expect.objectContaining({ document_number: "Y7654321Z" }));
});

it("shows the provider whether the client of each request is verified", async () => {
  await env.DB.prepare(
    `INSERT INTO experiences
      (id, provider_id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, published, offer_active, offer_expires_at)
     VALUES (1, ?, 'Velero en Palma', 'Ficticia', 'yacht', 'Velero', 'Palma', ?, 6, 90000, 1, 1, ?)`,
  )
    .bind(provider.id, now + 86400, now + 86400)
    .run();
  for (const user of [client, other]) {
    await env.DB.prepare(
      `INSERT INTO reservations (experience_id, client_id, status, price_cents, created_at)
       VALUES (1, ?, 'pending', 90000, ?)`,
    )
      .bind(user.id, now)
      .run();
  }
  await submit();
  await resolve(client.id, "verified");
  // A pending request is not a verified identity.
  await submit(identity, other.cookie);

  const response = await SELF.fetch(`${base}/provider/reservations`, {
    headers: { cookie: provider.cookie },
  });
  const requests = (await response.json()) as { clientVerified: boolean }[];
  expect(requests).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ clientVerified: true }),
      expect.objectContaining({ clientVerified: false }),
    ]),
  );

  // The client's own list does not carry it.
  const mine = await SELF.fetch(`${base}/reservations`, { headers: { cookie: client.cookie } });
  expect(JSON.stringify(await mine.json())).not.toContain("clientVerified");
});

it.each([
  [{ ...identity, fullName: "" }, "invalid_full_name"],
  [{ ...identity, fullName: "  A " }, "invalid_full_name"],
  [{ documentNumber: identity.documentNumber, birthDate: identity.birthDate }, "invalid_full_name"],
  [{ ...identity, documentNumber: "" }, "invalid_document_number"],
  [{ ...identity, documentNumber: "12 34" }, "invalid_document_number"],
  [{ ...identity, documentNumber: "<script>" }, "invalid_document_number"],
  [{ fullName: identity.fullName, birthDate: identity.birthDate }, "invalid_document_number"],
  [{ ...identity, birthDate: "" }, "invalid_birth_date"],
  [{ ...identity, birthDate: "17/05/1990" }, "invalid_birth_date"],
  [{ ...identity, birthDate: "1990-02-30" }, "invalid_birth_date"],
  [{ ...identity, birthDate: "2999-01-01" }, "invalid_birth_date"],
  [{ ...identity, birthDate: "1850-01-01" }, "invalid_birth_date"],
])("refuses incomplete or invalid data %j without changing the status", async (body, error) => {
  const response = await submit(body);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error });
  expect(await stored()).toBeNull();
  expect((await status()).body).toEqual(expect.objectContaining({ status: "unverified" }));
});

it("answers 401 without a session and 403 to a provider or another origin", async () => {
  expect(await status("")).toEqual({ status: 401, body: { error: "unauthorized" } });
  const anonymous = await submit(identity, "");
  expect(anonymous.status).toBe(401);

  expect((await status(provider.cookie)).status).toBe(403);
  const asProvider = await submit(identity, provider.cookie);
  expect(asProvider.status).toBe(403);
  expect(await asProvider.json()).toEqual({ error: "forbidden" });

  const foreign = await SELF.fetch(`${base}/client/verification`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://evil.example",
      cookie: client.cookie,
    },
    body: JSON.stringify(identity),
  });
  expect(foreign.status).toBe(403);
  expect(await stored()).toBeNull();
});

it("keeps each client's request apart", async () => {
  await submit();
  expect((await status(other.cookie)).body).toEqual(
    expect.objectContaining({ status: "unverified" }),
  );
});

// Admin review (US-031.b): list the requests and verify or reject them with a reason.
async function createAdmin(email: string) {
  const passwordHash = await hashPassword("adminpass123", env.AUTH_PEPPER);
  await env.DB.prepare(
    "INSERT INTO users (name, email, password_hash, role, is_admin) VALUES ('Admin', ?, ?, 'client', 1)",
  )
    .bind(email, passwordHash)
    .run();
  const login = await SELF.fetch(`${base}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email, password: "adminpass123" }),
  });
  return (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

function decide(userId: number | string, body: unknown, cookie: string) {
  return SELF.fetch(`${base}/admin/verifications/clients/${userId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie },
    body: JSON.stringify(body),
  });
}

it("lists the requests for an admin with the identity data, pending first", async () => {
  const admin = await createAdmin("admin@example.com");
  await submit();
  await submit(identity, other.cookie);
  await resolve(client.id, "verified");

  const response = await SELF.fetch(`${base}/admin/verifications/clients`, {
    headers: { cookie: admin },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([
    expect.objectContaining({
      id: other.id,
      name: "Demo",
      fullName: identity.fullName,
      documentNumber: "X1234567L",
      birthDate: identity.birthDate,
      status: "pending",
      reason: null,
      resolvedAt: null,
    }),
    expect.objectContaining({ id: client.id, status: "verified" }),
  ]);
});

it("lets an admin verify a pending request", async () => {
  const admin = await createAdmin("admin@example.com");
  await submit();
  const response = await decide(client.id, { status: "verified" }, admin);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(
    expect.objectContaining({ id: client.id, status: "verified", reason: null }),
  );
  expect((await status()).body).toEqual(expect.objectContaining({ status: "verified" }));
});

it("lets an admin reject with a reason that the client then sees", async () => {
  const admin = await createAdmin("admin@example.com");
  await submit();
  const response = await decide(
    client.id,
    { status: "rejected", reason: "El documento no coincide con el nombre." },
    admin,
  );
  expect(response.status).toBe(200);
  expect((await status()).body).toEqual(
    expect.objectContaining({
      status: "rejected",
      reason: "El documento no coincide con el nombre.",
    }),
  );
});

it("answers 409 when the request is already resolved, without changing it", async () => {
  const admin = await createAdmin("admin@example.com");
  await submit();
  await resolve(client.id, "verified");
  const response = await decide(client.id, { status: "rejected", reason: "Tarde" }, admin);
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "already_resolved" });
  expect(await stored()).toEqual(expect.objectContaining({ status: "verified" }));
});

it.each([
  ["a rejection without a reason", { status: "rejected" }, "invalid_reason"],
  ["a blank reason", { status: "rejected", reason: "  " }, "invalid_reason"],
  ["a reason that is too long", { status: "rejected", reason: "x".repeat(501) }, "invalid_reason"],
  ["an unknown status", { status: "pending" }, "invalid_status"],
])("answers 400 for %s and changes nothing", async (_, body, error) => {
  const admin = await createAdmin("admin@example.com");
  await submit();
  const response = await decide(client.id, body, admin);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error });
  expect(await stored()).toEqual(expect.objectContaining({ status: "pending" }));
});

it("answers 404 without a request and 400 for an invalid id", async () => {
  const admin = await createAdmin("admin@example.com");
  const missing = await decide(client.id, { status: "verified" }, admin);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "not_found" });
  const invalid = await decide("abc", { status: "verified" }, admin);
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ error: "invalid_id" });
});

it("keeps the review for admins only", async () => {
  await submit();
  for (const cookie of [client.cookie, provider.cookie]) {
    const list = await SELF.fetch(`${base}/admin/verifications/clients`, { headers: { cookie } });
    expect(list.status).toBe(403);
    const patch = await decide(client.id, { status: "verified" }, cookie);
    expect(patch.status).toBe(403);
  }
  expect((await SELF.fetch(`${base}/admin/verifications/clients`)).status).toBe(401);
  expect(await stored()).toEqual(expect.objectContaining({ status: "pending" }));
});
