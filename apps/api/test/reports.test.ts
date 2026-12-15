import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";
import { hashPassword } from "../src/auth/password";

// US-030.b: anyone with a session reports a listing; a hidden listing disappears.
const base = "https://example.com/api";
const origin = "https://example.com";
let now: number;
let client: { id: number; cookie: string };
let other: { id: number; cookie: string };
let provider: { id: number; cookie: string };

const reason = "Las fotos no corresponden al vehículo anunciado.";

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

function report(id: number | string, body: unknown = { reason }, cookie = client.cookie) {
  return SELF.fetch(`${base}/experiences/${id}/report`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

async function listing(id: number, fields: { published?: 0 | 1; offer?: boolean } = {}) {
  const { published = 1, offer = false } = fields;
  await env.DB.prepare(
    `INSERT INTO experiences
      (id, provider_id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, original_price_cents, published, offer_active, offer_type, offer_expires_at)
     VALUES (?, ?, 'Velero en Palma', 'Ficticia', 'yacht', 'Velero', 'Palma', ?, 6, 60000, ?, ?, 1, ?, ?)`,
  )
    .bind(
      id,
      provider.id,
      now + 86400,
      offer ? 90000 : null,
      published,
      offer ? "last_minute" : "standard",
      offer ? now + 3600 : now + 86400,
    )
    .run();
}

async function hide(id: number) {
  await env.DB.prepare("UPDATE experiences SET hidden_at = ?, hidden_reason = ? WHERE id = ?")
    .bind(now, "Fotografías engañosas", id)
    .run();
}

async function reports() {
  const { results } = await env.DB.prepare("SELECT * FROM reports ORDER BY id").all();
  return results;
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  for (const table of [
    "reports",
    "favorites",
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
  await listing(1);
});

it("registers a report for review without hiding the listing", async () => {
  const response = await report(1, { reason: `  ${reason}  ` });
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({
    id: expect.any(Number),
    experienceId: 1,
    reason,
    status: "pending",
    createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/),
  });
  expect(await reports()).toEqual([
    expect.objectContaining({ experience_id: 1, reporter_id: client.id, status: "pending" }),
  ]);

  const catalog = await SELF.fetch(`${base}/experiences`);
  expect(await catalog.json()).toEqual([expect.objectContaining({ id: 1 })]);
  expect((await SELF.fetch(`${base}/experiences/1`)).status).toBe(200);
});

it("lets any session report, a provider included", async () => {
  expect((await report(1, { reason }, provider.cookie)).status).toBe(201);
});

it("keeps one pending report per person and listing", async () => {
  await report(1);
  const again = await report(1);
  expect(again.status).toBe(409);
  expect(await again.json()).toEqual({ error: "already_reported" });

  expect((await report(1, { reason }, other.cookie)).status).toBe(201);
  expect(await reports()).toHaveLength(2);
});

it("registers only one report when two arrive at the same time", async () => {
  const responses = await Promise.all([report(1), report(1), report(1)]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409]);
});

it("answers 404 for a draft, a hidden or a missing listing", async () => {
  await listing(2, { published: 0 });
  await listing(3);
  await hide(3);
  for (const id of [2, 3, 99]) {
    const response = await report(id);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
  }
  expect(await reports()).toEqual([]);
});

it.each([
  [{ reason: "" }],
  [{ reason: "   " }],
  [{ reason: "Spam" }],
  [{ reason: "a".repeat(501) }],
  [{}],
  [{ reason: 42 }],
])("refuses a report without a valid reason %j", async (body) => {
  const response = await report(1, body);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "invalid_reason" });
  expect(await reports()).toEqual([]);
});

it("answers 400 for an invalid id", async () => {
  const response = await report("abc");
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "invalid_id" });
});

it("answers 401 without a session and 403 to another origin", async () => {
  const anonymous = await report(1, { reason }, "");
  expect(anonymous.status).toBe(401);
  expect(await anonymous.json()).toEqual({ error: "unauthorized" });

  const foreign = await SELF.fetch(`${base}/experiences/1/report`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://evil.example",
      cookie: client.cookie,
    },
    body: JSON.stringify({ reason }),
  });
  expect(foreign.status).toBe(403);
  expect(await reports()).toEqual([]);
});

it("keeps the public routes public", async () => {
  expect((await SELF.fetch(`${base}/experiences`)).status).toBe(200);
  expect((await SELF.fetch(`${base}/experiences/1`)).status).toBe(200);
});

it("takes a hidden listing out of the catalog, the offers and the detail", async () => {
  await listing(2, { offer: true });
  const before = await SELF.fetch(`${base}/offers`);
  expect(await before.json()).toEqual([expect.objectContaining({ id: 2 })]);

  await hide(1);
  await hide(2);
  expect(await (await SELF.fetch(`${base}/experiences`)).json()).toEqual([]);
  expect(await (await SELF.fetch(`${base}/offers`)).json()).toEqual([]);
  const detail = await SELF.fetch(`${base}/experiences/1`);
  expect(detail.status).toBe(404);
  expect(await detail.json()).toEqual({ error: "not_found" });
});

it("does not let anyone request a hidden listing", async () => {
  await hide(1);
  const response = await SELF.fetch(`${base}/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: client.cookie },
    body: JSON.stringify({ experienceId: 1 }),
  });
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: "not_found" });
});

it("does not let the provider confirm a request on a hidden listing", async () => {
  const row = await env.DB.prepare(
    `INSERT INTO reservations (experience_id, client_id, status, price_cents, created_at)
     VALUES (1, ?, 'pending', 60000, ?) RETURNING id`,
  )
    .bind(client.id, now)
    .first<{ id: number }>();
  await hide(1);
  const response = await SELF.fetch(`${base}/provider/reservations/${row?.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie: provider.cookie },
    body: JSON.stringify({ status: "confirmed" }),
  });
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "not_available" });
});

it("keeps hidden listings out of favorites", async () => {
  const save = () =>
    SELF.fetch(`${base}/favorites/1`, {
      method: "POST",
      headers: { origin, cookie: client.cookie },
    });
  expect((await save()).status).toBeLessThan(300);
  await hide(1);
  const list = await SELF.fetch(`${base}/favorites`, { headers: { cookie: client.cookie } });
  expect(await list.json()).toEqual([]);
  const again = await save();
  expect(again.status).toBe(404);
  expect(await again.json()).toEqual({ error: "not_found" });
});

// Admin moderation (US-030.b): list reports, hide the listing with a reason or dismiss.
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

function resolve(id: number | string, body: unknown, cookie: string) {
  return SELF.fetch(`${base}/admin/reports/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie },
    body: JSON.stringify(body),
  });
}

async function reportId(cookie = client.cookie) {
  const response = await report(1, { reason }, cookie);
  expect(response.status).toBe(201);
  const row = await env.DB.prepare("SELECT id FROM reports ORDER BY id DESC LIMIT 1").first<{
    id: number;
  }>();
  return row?.id ?? 0;
}

it("lists reports for an admin, pending first", async () => {
  const admin = await createAdmin("admin@example.com");
  const first = await reportId();
  await resolve(first, { status: "dismissed" }, admin);
  const second = await reportId(other.cookie);

  const response = await SELF.fetch(`${base}/admin/reports`, { headers: { cookie: admin } });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([
    expect.objectContaining({
      id: second,
      experienceId: 1,
      experienceTitle: "Velero en Palma",
      reporterName: "Demo",
      reason,
      status: "pending",
      resolvedAt: null,
      hiddenReason: null,
    }),
    expect.objectContaining({ id: first, status: "dismissed" }),
  ]);
});

it("rolls back hiding the listing if resolving reports fails", async () => {
  const admin = await createAdmin("admin@example.com");
  const id = await reportId();
  await env.DB.prepare(
    "CREATE TRIGGER fail_resolution BEFORE UPDATE ON reports BEGIN SELECT RAISE(ABORT, 'failed'); END",
  ).run();
  try {
    const response = await resolve(id, { status: "hidden", reason: "Fotos engañosas" }, admin);
    expect(response.status).toBe(500);
    const row = await env.DB.prepare(
      "SELECT reports.status, experiences.hidden_at FROM reports JOIN experiences ON experiences.id = reports.experience_id WHERE reports.id = ?",
    )
      .bind(id)
      .first();
    expect(row).toEqual({ status: "pending", hidden_at: null });
  } finally {
    await env.DB.prepare("DROP TRIGGER fail_resolution").run();
  }
});

it("hides the listing with a reason and resolves every pending report about it", async () => {
  const admin = await createAdmin("admin@example.com");
  const first = await reportId();
  const second = await reportId(other.cookie);

  const response = await resolve(first, { status: "hidden", reason: "Fotos engañosas" }, admin);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(
    expect.objectContaining({ id: first, status: "hidden", hiddenReason: "Fotos engañosas" }),
  );
  expect((await SELF.fetch(`${base}/experiences/1`)).status).toBe(404);
  expect(await reports()).toEqual([
    expect.objectContaining({ id: first, status: "hidden" }),
    expect.objectContaining({ id: second, status: "hidden" }),
  ]);

  const again = await resolve(second, { status: "dismissed" }, admin);
  expect(again.status).toBe(409);
  expect(await again.json()).toEqual({ error: "already_resolved" });
});

it("dismisses a report without hiding the listing", async () => {
  const admin = await createAdmin("admin@example.com");
  const id = await reportId();
  const response = await resolve(id, { status: "dismissed" }, admin);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(expect.objectContaining({ id, status: "dismissed" }));
  expect((await SELF.fetch(`${base}/experiences/1`)).status).toBe(200);
});

it.each([
  ["no reason", { status: "hidden" }, "invalid_reason"],
  ["a blank reason", { status: "hidden", reason: "   " }, "invalid_reason"],
  ["a reason that is too long", { status: "hidden", reason: "x".repeat(501) }, "invalid_reason"],
  ["an unknown status", { status: "pending" }, "invalid_status"],
])("answers 400 when hiding with %s and changes nothing", async (_, body, error) => {
  const admin = await createAdmin("admin@example.com");
  const id = await reportId();
  const response = await resolve(id, body, admin);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error });
  expect(await reports()).toEqual([expect.objectContaining({ id, status: "pending" })]);
  expect((await SELF.fetch(`${base}/experiences/1`)).status).toBe(200);
});

it("answers 404 for a missing report and 400 for an invalid id", async () => {
  const admin = await createAdmin("admin@example.com");
  const missing = await resolve(999, { status: "dismissed" }, admin);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "not_found" });
  const invalid = await resolve("abc", { status: "dismissed" }, admin);
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ error: "invalid_id" });
});

it("keeps moderation for admins only", async () => {
  const id = await reportId();
  for (const cookie of [client.cookie, provider.cookie]) {
    const list = await SELF.fetch(`${base}/admin/reports`, { headers: { cookie } });
    expect(list.status).toBe(403);
    const patch = await resolve(id, { status: "hidden", reason: "Fotos engañosas" }, cookie);
    expect(patch.status).toBe(403);
  }
  expect((await SELF.fetch(`${base}/admin/reports`)).status).toBe(401);
  expect(await reports()).toEqual([expect.objectContaining({ id, status: "pending" })]);
});
