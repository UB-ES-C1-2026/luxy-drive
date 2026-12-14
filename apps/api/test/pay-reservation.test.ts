import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";

// US-021.b: simulated (sandbox) payment of an own confirmed reservation.
const base = "https://example.com/api";
const origin = "https://example.com";
let now: number;
let client: { id: number; cookie: string };
let other: { id: number; cookie: string };
let provider: { id: number; cookie: string };

const card = { method: "test_card", amount: 900 };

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

function pay(id: number | string, body: unknown = card, cookie = client.cookie) {
  return SELF.fetch(`${base}/reservations/${id}/pay`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

async function reservation(
  status: "pending" | "confirmed" | "rejected" = "confirmed",
  clientId = client.id,
) {
  const row = await env.DB.prepare(
    `INSERT INTO reservations (experience_id, client_id, status, price_cents, created_at, decided_at)
     VALUES (1, ?, ?, 90000, ?, ?) RETURNING id`,
  )
    .bind(clientId, status, now - 600, status === "pending" ? null : now - 300)
    .first<{ id: number }>();
  return row?.id ?? 0;
}

async function payments() {
  const { results } = await env.DB.prepare(
    "SELECT reservation_id, method, amount_cents, paid_at FROM reservation_payments",
  ).all();
  return results;
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM reservation_payments").run();
  await env.DB.prepare("DELETE FROM reservations").run();
  await env.DB.prepare("DELETE FROM experiences").run();
  await env.DB.prepare("DELETE FROM sessions").run();
  await env.DB.prepare("DELETE FROM users").run();
  client = await signup("client", "client@example.com");
  other = await signup("client", "other@example.com");
  provider = await signup("provider", "provider@example.com");
  await env.DB.prepare(
    `INSERT INTO experiences
      (id, provider_id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, published, offer_active, offer_expires_at)
     VALUES (1, ?, 'Velero en Palma', 'Ficticia', 'yacht', 'Velero', 'Palma', ?, 6, 90000, 1, 1, ?)`,
  )
    .bind(provider.id, now + 86400, now + 86400)
    .run();
});

it("pays an own confirmed reservation and returns its receipt", async () => {
  const id = await reservation();
  const response = await pay(id);
  expect(response.status).toBe(201);
  const body = (await response.json()) as {
    status: string;
    price: number;
    payment: { reference: string; method: string; paidAt: string };
  };
  expect(body).toEqual(
    expect.objectContaining({ id, status: "confirmed", price: 900, currency: "EUR" }),
  );
  expect(body.payment.reference).toMatch(/^LD-[2-9A-HJKMNP-Z]{10}$/);
  expect(body.payment.method).toBe("test_card");
  // UTC ISO date: the front shows it in Madrid time.
  expect(body.payment.paidAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/);
  expect(Math.abs(Date.parse(body.payment.paidAt) / 1000 - now)).toBeLessThan(60);

  expect(await payments()).toEqual([
    expect.objectContaining({ reservation_id: id, method: "test_card", amount_cents: 90000 }),
  ]);
});

it("shows the receipt in the client's reservations and to the provider", async () => {
  const id = await reservation();
  const unpaid = await reservation("pending");
  const { payment } = (await (await pay(id, { method: "test_transfer", amount: 900 })).json()) as {
    payment: unknown;
  };

  const mine = await SELF.fetch(`${base}/reservations`, { headers: { cookie: client.cookie } });
  expect(await mine.json()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id, payment }),
      expect.objectContaining({ id: unpaid, payment: null }),
    ]),
  );

  const requests = await SELF.fetch(`${base}/provider/reservations`, {
    headers: { cookie: provider.cookie },
  });
  expect(await requests.json()).toEqual(
    expect.arrayContaining([expect.objectContaining({ id, payment })]),
  );
});

it("refuses a second payment of the same reservation", async () => {
  const id = await reservation();
  const first = (await (await pay(id)).json()) as { payment: unknown };

  const again = await pay(id, { method: "test_transfer", amount: 900 });
  expect(again.status).toBe(409);
  expect(await again.json()).toEqual({ error: "already_paid" });
  expect(await payments()).toHaveLength(1);

  const mine = await SELF.fetch(`${base}/reservations`, { headers: { cookie: client.cookie } });
  expect(await mine.json()).toEqual([expect.objectContaining({ payment: first.payment })]);
});

it("registers only one payment when two arrive at the same time", async () => {
  const id = await reservation();
  const statuses = (await Promise.all([pay(id), pay(id), pay(id)])).map((r) => r.status);
  expect(statuses.sort()).toEqual([201, 409, 409]);
  expect(await payments()).toHaveLength(1);
});

it.each(["pending", "rejected"] as const)(
  "refuses to pay a %s reservation without changing it",
  async (status) => {
    const id = await reservation(status);
    const response = await pay(id);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "invalid_reservation_status" });
    expect(await payments()).toEqual([]);
    const row = await env.DB.prepare("SELECT status FROM reservations WHERE id = ?")
      .bind(id)
      .first<{ status: string }>();
    expect(row?.status).toBe(status);
  },
);

it("refuses an amount different from the price of the reservation", async () => {
  const id = await reservation();
  const response = await pay(id, { method: "test_card", amount: 899.99 });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "amount_mismatch" });
  expect(await payments()).toEqual([]);
});

it("refuses to pay another client's reservation without telling anything about it", async () => {
  const id = await reservation("confirmed", other.id);
  const response = await pay(id);
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: "forbidden" });
  expect(await payments()).toEqual([]);
});

it("answers 401 without a session and 403 to a provider", async () => {
  const id = await reservation();
  const anonymous = await pay(id, card, "");
  expect(anonymous.status).toBe(401);
  expect(await anonymous.json()).toEqual({ error: "unauthorized" });

  const asProvider = await pay(id, card, provider.cookie);
  expect(asProvider.status).toBe(403);
  expect(await asProvider.json()).toEqual({ error: "forbidden" });
  expect(await payments()).toEqual([]);
});

it("refuses a request from another origin", async () => {
  const id = await reservation();
  const response = await SELF.fetch(`${base}/reservations/${id}/pay`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://evil.example",
      cookie: client.cookie,
    },
    body: JSON.stringify(card),
  });
  expect(response.status).toBe(403);
  expect(await payments()).toEqual([]);
});

it("answers 404 for a reservation that does not exist and 400 for an invalid id", async () => {
  const missing = await pay(999);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "not_found" });

  const invalid = await pay("abc");
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ error: "invalid_id" });
});

it.each([
  [{ method: "real_card", amount: 900 }, "invalid_payment_method"],
  [{ amount: 900 }, "invalid_payment_method"],
  [{ method: "test_card" }, "invalid_amount"],
  [{ method: "test_card", amount: "900" }, "invalid_amount"],
  [{ method: "test_card", amount: -1 }, "invalid_amount"],
  [{ method: "test_card", amount: 900.001 }, "invalid_amount"],
])("refuses an invalid body %j", async (body, error) => {
  const id = await reservation();
  const response = await pay(id, body);
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error });
  expect(await payments()).toEqual([]);
});
