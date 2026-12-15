import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";
import { hashPassword } from "../src/auth/password";

const base = "https://example.com/api";
const origin = "https://example.com";
let now: number;
let clientCookie: string;
let providerId: number;
let providerCookie: string;
let otherProviderCookie: string;
let adminCookie: string;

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
  expect(login.status).toBe(200);
  const body = (await login.json()) as { role: string };
  expect(body.role).toBe("admin");
  return (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

async function seedExperience(id: number, ownerId: number) {
  await env.DB.prepare(
    `INSERT INTO experiences
      (id, provider_id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, original_price_cents, published, offer_active, offer_expires_at, offer_type)
     VALUES (?, ?, 'Velero en Palma', 'Ficticia', 'yacht', 'Velero', 'Palma', ?, 6,
             80000, 100000, 1, 1, ?, 'last_minute')`,
  )
    .bind(id, ownerId, now + 86400 * 2, now + 86400)
    .run();
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM provider_verifications").run();
  await env.DB.prepare("DELETE FROM provider_profiles").run();
  await env.DB.prepare("DELETE FROM reservations").run();
  await env.DB.prepare("DELETE FROM experiences").run();
  await env.DB.prepare("DELETE FROM sessions").run();
  await env.DB.prepare("DELETE FROM users").run();

  clientCookie = (await signup("client", "Ana Cliente", "client@example.com")).cookie;
  const provider = await signup("provider", "Carlos Proveedor", "provider@example.com");
  providerId = provider.id;
  providerCookie = provider.cookie;
  otherProviderCookie = (await signup("provider", "Otro Proveedor", "other@example.com")).cookie;
  adminCookie = await createAdmin("admin@example.com");
});

it("returns unverified by default and allows provider to submit verification once", async () => {
  const initial = await SELF.fetch(`${base}/provider/verification`, {
    headers: { cookie: providerCookie },
  });
  expect(initial.status).toBe(200);
  expect(await initial.json()).toEqual({
    status: "unverified",
    legalName: null,
    taxId: null,
    reason: null,
    submittedAt: null,
    resolvedAt: null,
  });

  // Validation errors
  const missingName = await SELF.fetch(`${base}/provider/verification`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: providerCookie },
    body: JSON.stringify({ legalName: "   ", taxId: "B12345678" }),
  });
  expect(missingName.status).toBe(400);
  expect(await missingName.json()).toEqual({ error: "invalid_legal_name" });

  const missingTax = await SELF.fetch(`${base}/provider/verification`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: providerCookie },
    body: JSON.stringify({ legalName: "Nautica Palma S.L.", taxId: "" }),
  });
  expect(missingTax.status).toBe(400);
  expect(await missingTax.json()).toEqual({ error: "invalid_tax_id" });

  // Valid submission
  const submit = await SELF.fetch(`${base}/provider/verification`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: providerCookie },
    body: JSON.stringify({ legalName: "Nautica Palma S.L.", taxId: "B12345678" }),
  });
  expect(submit.status).toBe(201);
  expect(await submit.json()).toMatchObject({
    status: "pending",
    legalName: "Nautica Palma S.L.",
    taxId: "B12345678",
    reason: null,
    resolvedAt: null,
  });

  // Duplicate while pending -> 409
  const duplicate = await SELF.fetch(`${base}/provider/verification`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: providerCookie },
    body: JSON.stringify({ legalName: "Nautica Palma S.L.", taxId: "B12345678" }),
  });
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toEqual({ error: "verification_exists" });
});

it("blocks non-admin and unauthenticated users from admin verification routes", async () => {
  await SELF.fetch(`${base}/provider/verification`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: providerCookie },
    body: JSON.stringify({ legalName: "Nautica Palma S.L.", taxId: "B12345678" }),
  });

  // Unauthenticated -> 401
  const anonList = await SELF.fetch(`${base}/admin/verifications/providers`);
  expect(anonList.status).toBe(401);
  expect(await anonList.json()).toEqual({ error: "unauthorized" });

  const anonPatch = await SELF.fetch(`${base}/admin/verifications/providers/${providerId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ status: "verified" }),
  });
  expect(anonPatch.status).toBe(401);
  expect(await anonPatch.json()).toEqual({ error: "unauthorized" });

  // Client, same provider, other provider -> 403
  for (const cookie of [clientCookie, providerCookie, otherProviderCookie]) {
    const list = await SELF.fetch(`${base}/admin/verifications/providers`, {
      headers: { cookie },
    });
    expect(list.status).toBe(403);
    expect(await list.json()).toEqual({ error: "forbidden" });

    const patch = await SELF.fetch(`${base}/admin/verifications/providers/${providerId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify({ status: "verified" }),
    });
    expect(patch.status).toBe(403);
    expect(await patch.json()).toEqual({ error: "forbidden" });
  }
});

it("approves provider verification and exposes verified=true only after approval across catalog, detail, offers, and public profile", async () => {
  await SELF.fetch(`${base}/provider/profile`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: providerCookie },
    body: JSON.stringify({
      tradeName: "Nautica Palma",
      description: "Veleros en Baleares",
      phone: "+34 600 000 000",
    }),
  });
  await seedExperience(1, providerId);

  const checkPublicVerified = async () => {
    const catalog = (await (await SELF.fetch(`${base}/experiences`)).json()) as {
      id: number;
      verified: boolean;
    }[];
    const detail = (await (await SELF.fetch(`${base}/experiences/1`)).json()) as {
      verified: boolean;
    };
    const offers = (await (await SELF.fetch(`${base}/offers`)).json()) as {
      id: number;
      verified: boolean;
    }[];
    const profile = (await (await SELF.fetch(`${base}/providers/${providerId}`)).json()) as {
      id: number;
      tradeName: string;
      verified: boolean;
    };
    return {
      catalog: catalog.find((e) => e.id === 1)?.verified,
      detail: detail.verified,
      offer: offers.find((e) => e.id === 1)?.verified,
      profile: profile.verified,
      tradeName: profile.tradeName,
    };
  };

  // Unverified -> all false
  expect(await checkPublicVerified()).toEqual({
    catalog: false,
    detail: false,
    offer: false,
    profile: false,
    tradeName: "Nautica Palma",
  });

  // Pending -> still all false
  await SELF.fetch(`${base}/provider/verification`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: providerCookie },
    body: JSON.stringify({ legalName: "Nautica Palma S.L.", taxId: "B12345678" }),
  });
  expect(await checkPublicVerified()).toMatchObject({
    catalog: false,
    detail: false,
    offer: false,
    profile: false,
  });

  // Admin sees item in queue with trade name
  const queueRes = await SELF.fetch(`${base}/admin/verifications/providers`, {
    headers: { cookie: adminCookie },
  });
  expect(queueRes.status).toBe(200);
  const queue = (await queueRes.json()) as { id: number; name: string; status: string }[];
  expect(queue).toHaveLength(1);
  expect(queue[0]).toMatchObject({ id: providerId, name: "Nautica Palma", status: "pending" });

  // Admin approves
  const approve = await SELF.fetch(`${base}/admin/verifications/providers/${providerId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie: adminCookie },
    body: JSON.stringify({ status: "verified" }),
  });
  expect(approve.status).toBe(200);
  expect(await approve.json()).toMatchObject({
    id: providerId,
    status: "verified",
    reason: null,
  });

  // Now verified=true everywhere
  expect(await checkPublicVerified()).toMatchObject({
    catalog: true,
    detail: true,
    offer: true,
    profile: true,
  });

  // Cannot re-resolve an already verified request
  const reResolve = await SELF.fetch(`${base}/admin/verifications/providers/${providerId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie: adminCookie },
    body: JSON.stringify({ status: "rejected", reason: "No procede" }),
  });
  expect(reResolve.status).toBe(409);
  expect(await reResolve.json()).toEqual({ error: "already_resolved" });
});

it("requires a reason on rejection, keeps verified=false, and lets a rejected provider resubmit", async () => {
  await seedExperience(2, providerId);
  await SELF.fetch(`${base}/provider/verification`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: providerCookie },
    body: JSON.stringify({ legalName: "Nautica Palma S.L.", taxId: "B12345678" }),
  });

  // Missing reason -> 400
  const noReason = await SELF.fetch(`${base}/admin/verifications/providers/${providerId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie: adminCookie },
    body: JSON.stringify({ status: "rejected" }),
  });
  expect(noReason.status).toBe(400);
  expect(await noReason.json()).toEqual({ error: "invalid_reason" });

  // Valid rejection
  const reject = await SELF.fetch(`${base}/admin/verifications/providers/${providerId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie: adminCookie },
    body: JSON.stringify({ status: "rejected", reason: "CIF incorrecto" }),
  });
  expect(reject.status).toBe(200);
  expect(await reject.json()).toMatchObject({
    id: providerId,
    status: "rejected",
    reason: "CIF incorrecto",
  });

  const own = await SELF.fetch(`${base}/provider/verification`, {
    headers: { cookie: providerCookie },
  });
  expect(await own.json()).toMatchObject({
    status: "rejected",
    reason: "CIF incorrecto",
  });

  const detail = (await (await SELF.fetch(`${base}/experiences/2`)).json()) as {
    verified: boolean;
  };
  expect(detail.verified).toBe(false);

  // Provider can resubmit after rejection
  const resubmit = await SELF.fetch(`${base}/provider/verification`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: providerCookie },
    body: JSON.stringify({ legalName: "Nautica Palma S.L.", taxId: "B87654321" }),
  });
  expect(resubmit.status).toBe(201);
  expect(await resubmit.json()).toMatchObject({
    status: "pending",
    taxId: "B87654321",
    reason: null,
  });
});

it("returns 404 on public provider route for missing or non-provider users", async () => {
  const clientRow = await env.DB.prepare("SELECT id FROM users WHERE role = 'client'").first<{
    id: number;
  }>();

  const missing = await SELF.fetch(`${base}/providers/999999`);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "not_found" });

  const notProvider = await SELF.fetch(`${base}/providers/${clientRow?.id}`);
  expect(notProvider.status).toBe(404);
  expect(await notProvider.json()).toEqual({ error: "not_found" });
});
