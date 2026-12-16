import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";

// US-022.b: a client rates a finished, confirmed reservation once; anyone sees the reviews.
const base = "https://example.com/api";
const origin = "https://example.com";
let now: number;
let client: { id: number; cookie: string };
let other: { id: number; cookie: string };
let provider: { id: number; cookie: string };

const good = { rating: 5, comment: "Una tarde perfecta en el velero." };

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

function review(body: unknown, cookie = client.cookie) {
  return SELF.fetch(`${base}/reviews`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

async function listing(id: number, serviceAt: number, published = 1) {
  await env.DB.prepare(
    `INSERT INTO experiences
      (id, provider_id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, published, offer_active, offer_expires_at)
     VALUES (?, ?, 'Velero en Palma', 'Ficticia', 'yacht', 'Velero', 'Palma', ?, 6, 90000, ?, 1, ?)`,
  )
    .bind(id, provider.id, serviceAt, published, serviceAt)
    .run();
}

async function reservation(
  experienceId = 1,
  status: "pending" | "confirmed" | "rejected" = "confirmed",
  clientId = client.id,
) {
  const row = await env.DB.prepare(
    `INSERT INTO reservations (experience_id, client_id, status, price_cents, created_at, decided_at)
     VALUES (?, ?, ?, 90000, ?, ?) RETURNING id`,
  )
    .bind(experienceId, clientId, status, now - 9000, status === "pending" ? null : now - 8000)
    .first<{ id: number }>();
  return row?.id ?? 0;
}

async function stored() {
  const { results } = await env.DB.prepare("SELECT * FROM reviews").all();
  return results;
}

async function publicReviews(id: number | string) {
  const response = await SELF.fetch(`${base}/experiences/${id}/reviews`);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM reviews").run();
  await env.DB.prepare("DELETE FROM reservations").run();
  await env.DB.prepare("DELETE FROM experiences").run();
  await env.DB.prepare("DELETE FROM sessions").run();
  await env.DB.prepare("DELETE FROM users").run();
  client = await signup("client", "client@example.com");
  other = await signup("client", "other@example.com");
  provider = await signup("provider", "provider@example.com");
  await listing(1, now - 3600);
  await listing(2, now + 86400);
});

it("saves the review of a finished, confirmed reservation", async () => {
  const id = await reservation();
  const response = await review({ reservationId: id, rating: 4, comment: "  Muy recomendable.  " });
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({
    id: expect.any(Number),
    reservationId: id,
    experienceId: 1,
    rating: 4,
    comment: "Muy recomendable.",
    createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/),
  });
  expect(await stored()).toEqual([
    expect.objectContaining({ reservation_id: id, experience_id: 1, client_id: client.id }),
  ]);
});

it("shows the reservation as reviewed in the client's reservations", async () => {
  const id = await reservation();
  const other = await reservation(2);
  await review({ reservationId: id, ...good });

  const mine = await SELF.fetch(`${base}/reservations`, { headers: { cookie: client.cookie } });
  expect(await mine.json()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id,
        review: { rating: 5, comment: good.comment, createdAt: expect.any(String) },
      }),
      expect.objectContaining({ id: other, review: null }),
    ]),
  );
});

// A private reservation is the only confirmed one of its experience (SP-003), so several
// reviews of one experience only come with shared experiences (US-028): inserted here.
async function storedReview(
  rating: number,
  comment: string,
  createdAt: number,
  reservationId: number,
) {
  await env.DB.prepare(
    `INSERT INTO reviews (reservation_id, experience_id, client_id, rating, comment, created_at)
     VALUES (?, 1, ?, ?, ?, ?)`,
  )
    .bind(reservationId, other.id, rating, comment, createdAt)
    .run();
}

it("shows the average, the count and the comments newest first to any visitor", async () => {
  const id = await reservation();
  await review({ reservationId: id, rating: 5, comment: "Primera" });
  // Pinned to `now`: the API takes its own clock, which may already be one second later.
  await env.DB.prepare("UPDATE reviews SET created_at = ? WHERE reservation_id = ?")
    .bind(now, id)
    .run();
  await storedReview(4, "Anterior", now - 60, 9001);
  await storedReview(3, "Misma hora", now, 9002);

  const { status, body } = await publicReviews(1);
  expect(status).toBe(200);
  expect(body).toEqual({
    average: 4,
    count: 3,
    reviews: [
      // Same second: the newest is the one saved last.
      { id: expect.any(Number), rating: 3, comment: "Misma hora", createdAt: expect.any(String) },
      { id: expect.any(Number), rating: 5, comment: "Primera", createdAt: expect.any(String) },
      { id: expect.any(Number), rating: 4, comment: "Anterior", createdAt: expect.any(String) },
    ],
  });
  // Never who wrote it.
  expect(JSON.stringify(body)).not.toMatch(/client|example\.com|reservation/i);
});

it("rounds the average to one decimal", async () => {
  await storedReview(5, "Bien", now, 9001);
  await storedReview(4, "Bien", now, 9002);
  await storedReview(4, "Bien", now, 9003);
  expect((await publicReviews(1)).body).toEqual(
    expect.objectContaining({ average: 4.3, count: 3 }),
  );
});

it("answers an empty summary for an experience without reviews", async () => {
  expect(await publicReviews(2)).toEqual({
    status: 200,
    body: { average: null, count: 0, reviews: [] },
  });
});

it("answers 404 for a draft or a missing experience and 400 for an invalid id", async () => {
  await listing(3, now - 3600, 0);
  expect((await publicReviews(3)).status).toBe(404);
  expect(await publicReviews(99)).toEqual({ status: 404, body: { error: "not_found" } });
  expect(await publicReviews("abc")).toEqual({ status: 400, body: { error: "invalid_id" } });
});

it("answers 404 for a hidden listing, also when it has reviews (US-030)", async () => {
  await storedReview(5, "Bien", now, 9001);
  expect((await publicReviews(1)).status).toBe(200);
  await env.DB.prepare("UPDATE experiences SET hidden_at = ?, hidden_reason = ? WHERE id = 1")
    .bind(now, "Fotos de otro vehículo")
    .run();
  expect(await publicReviews(1)).toEqual({ status: 404, body: { error: "not_found" } });
});

it("refuses a second review of the same reservation", async () => {
  const id = await reservation();
  await review({ reservationId: id, ...good });
  const again = await review({ reservationId: id, rating: 1, comment: "Cambio de opinión" });
  expect(again.status).toBe(409);
  expect(await again.json()).toEqual({ error: "already_reviewed" });
  expect(await stored()).toHaveLength(1);
});

it("registers only one review when two arrive at the same time", async () => {
  const id = await reservation();
  const responses = await Promise.all([1, 2, 3].map(() => review({ reservationId: id, ...good })));
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  expect(await stored()).toHaveLength(1);
});

it.each(["pending", "rejected"] as const)("refuses to review a %s reservation", async (status) => {
  const id = await reservation(1, status);
  const response = await review({ reservationId: id, ...good });
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "invalid_reservation_status" });
  expect(await stored()).toEqual([]);
});

it("refuses to review a reservation whose service has not finished", async () => {
  const id = await reservation(2);
  const response = await review({ reservationId: id, ...good });
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "service_not_finished" });
  expect(await stored()).toEqual([]);
});

it("refuses to review another client's reservation", async () => {
  const id = await reservation(1, "confirmed", other.id);
  const response = await review({ reservationId: id, ...good });
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: "forbidden" });
  expect(await stored()).toEqual([]);
});

it("answers 404 for a reservation that does not exist", async () => {
  const response = await review({ reservationId: 999, ...good });
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: "not_found" });
});

it("answers 401 without a session, 403 to a provider and to another origin", async () => {
  const id = await reservation();
  const anonymous = await review({ reservationId: id, ...good }, "");
  expect(anonymous.status).toBe(401);
  expect(await anonymous.json()).toEqual({ error: "unauthorized" });

  const asProvider = await review({ reservationId: id, ...good }, provider.cookie);
  expect(asProvider.status).toBe(403);
  expect(await asProvider.json()).toEqual({ error: "forbidden" });

  const foreign = await SELF.fetch(`${base}/reviews`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://evil.example",
      cookie: client.cookie,
    },
    body: JSON.stringify({ reservationId: id, ...good }),
  });
  expect(foreign.status).toBe(403);
  expect(await stored()).toEqual([]);
});

it.each([
  [{ rating: 0, comment: "Bien" }, "invalid_rating"],
  [{ rating: 6, comment: "Bien" }, "invalid_rating"],
  [{ rating: 4.5, comment: "Bien" }, "invalid_rating"],
  [{ rating: "5", comment: "Bien" }, "invalid_rating"],
  [{ comment: "Bien" }, "invalid_rating"],
  [{ rating: 5, comment: "" }, "invalid_comment"],
  [{ rating: 5, comment: "   " }, "invalid_comment"],
  [{ rating: 5, comment: "a".repeat(501) }, "invalid_comment"],
  [{ rating: 5 }, "invalid_comment"],
])("refuses an invalid review %j", async (fields, error) => {
  const id = await reservation();
  const response = await review({ reservationId: id, ...fields });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error });
  expect(await stored()).toEqual([]);
});

it("accepts a comment of exactly 500 characters", async () => {
  const id = await reservation();
  const response = await review({ reservationId: id, rating: 3, comment: "a".repeat(500) });
  expect(response.status).toBe(201);
});

it("refuses an invalid reservation id", async () => {
  const response = await review({ reservationId: "1", ...good });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "invalid_reservation_id" });
});
