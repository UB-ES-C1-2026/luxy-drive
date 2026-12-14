import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";

const base = "https://example.com/api";
const origin = "https://example.com";
let provider: string;
let clientA: string;
let clientB: string;
let clientC: string;

async function signup(kind: "client" | "provider", email: string) {
  const path = kind === "provider" ? "/auth/signup/provider" : "/auth/signup";
  const response = await SELF.fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ name: email.split("@")[0], email, password: "secret123" }),
  });
  return (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

async function createAndPublish(overrides: Record<string, unknown> = {}) {
  const created = await SELF.fetch(`${base}/provider/experiences`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: provider },
    body: JSON.stringify({
      title: "Velero compartido en Palma",
      description: "Salida en grupo por la bahía",
      category: "yacht",
      vehicle: "Velero 45",
      location: "Palma",
      capacity: 4,
      price: 1000,
      serviceAt: "2030-07-15T10:00",
      bookingMode: "shared",
      ...overrides,
    }),
  });
  expect(created.status).toBe(201);
  const { id } = (await created.json()) as { id: number };
  const published = await SELF.fetch(`${base}/provider/experiences/${id}/publish`, {
    method: "POST",
    headers: { origin, cookie: provider },
  });
  expect(published.status).toBe(200);
  return id;
}

function requestSeats(experienceId: number, seats: unknown, cookie = clientA) {
  return SELF.fetch(`${base}/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie },
    body: JSON.stringify({ experienceId, seats }),
  });
}

function decide(reservationId: number, status: "confirmed" | "rejected") {
  return SELF.fetch(`${base}/provider/reservations/${reservationId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie: provider },
    body: JSON.stringify({ status }),
  });
}

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM reservations").run();
  await env.DB.prepare("DELETE FROM experiences").run();
  await env.DB.prepare("DELETE FROM sessions").run();
  await env.DB.prepare("DELETE FROM users").run();
  provider = await signup("provider", "provider@example.com");
  clientA = await signup("client", "a@example.com");
  clientB = await signup("client", "b@example.com");
  clientC = await signup("client", "c@example.com");
});

it("defaults new listings to private and allows creating or switching to shared mode", async () => {
  const id = await createAndPublish({ bookingMode: undefined, capacity: 3, price: 1000 });
  const before = (await (
    await SELF.fetch(`${base}/provider/experiences/${id}`, { headers: { cookie: provider } })
  ).json()) as { bookingMode: string };
  expect(before.bookingMode).toBe("private");

  const patched = await SELF.fetch(`${base}/provider/experiences/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie: provider },
    body: JSON.stringify({ bookingMode: "shared" }),
  });
  expect(patched.status).toBe(200);
  expect(await patched.json()).toEqual(expect.objectContaining({ bookingMode: "shared" }));

  // 1000 EUR / 3 seats -> Math.ceil(100000 / 3) = 33334 cents = 333.34 EUR per seat.
  const catalog = (await (await SELF.fetch(`${base}/experiences`)).json()) as Record<
    string,
    unknown
  >[];
  expect(catalog[0]).toEqual(
    expect.objectContaining({
      id,
      bookingMode: "shared",
      availableSeats: 3,
      pricePerSeat: 333.34,
    }),
  );

  const detail = await (await SELF.fetch(`${base}/experiences/${id}`)).json();
  expect(detail).toEqual(
    expect.objectContaining({
      id,
      bookingMode: "shared",
      availableSeats: 3,
      pricePerSeat: 333.34,
    }),
  );
});

it("rejects an invalid bookingMode with 400 invalid_booking_mode", async () => {
  const response = await SELF.fetch(`${base}/provider/experiences`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: provider },
    body: JSON.stringify({ title: "Demo", bookingMode: "group" }),
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "invalid_booking_mode" });
});

it("computes proportional price for requested seats on shared experiences", async () => {
  const id = await createAndPublish({ capacity: 3, price: 1000 });
  const response = await requestSeats(id, 2, clientA);
  expect(response.status).toBe(201);
  // 2 * 333.34 = 666.68 EUR
  expect(await response.json()).toEqual(
    expect.objectContaining({
      experienceId: id,
      seats: 2,
      price: 666.68,
      status: "pending",
    }),
  );
});

it("deducts confirmed seats, rejects pending requests that no longer fit, and leaves catalog at 0 seats", async () => {
  const id = await createAndPublish({ capacity: 4, price: 1000 });
  const r2 = ((await (await requestSeats(id, 2, clientA)).json()) as { id: number }).id;
  const r3 = ((await (await requestSeats(id, 3, clientB)).json()) as { id: number }).id;
  const r2b = ((await (await requestSeats(id, 2, clientC)).json()) as { id: number }).id;

  expect((await decide(r2, "confirmed")).status).toBe(200);

  // 2 seats left: r3 (3 seats) is rejected, r2b (2 seats) stays pending.
  const detail = (await (await SELF.fetch(`${base}/experiences/${id}`)).json()) as {
    availableSeats: number;
  };
  expect(detail.availableSeats).toBe(2);

  const requests = (await (
    await SELF.fetch(`${base}/provider/reservations`, { headers: { cookie: provider } })
  ).json()) as { id: number; status: string }[];
  const byId = new Map(requests.map((r) => [r.id, r.status]));
  expect(byId.get(r2)).toBe("confirmed");
  expect(byId.get(r3)).toBe("rejected");
  expect(byId.get(r2b)).toBe("pending");

  // Confirming the remaining 2 seats exhausts capacity: leaves catalog and detail responds 410.
  expect((await decide(r2b, "confirmed")).status).toBe(200);
  expect(await (await SELF.fetch(`${base}/experiences`)).json()).toEqual([]);
  expect((await SELF.fetch(`${base}/experiences/${id}`)).status).toBe(410);

  const lateClient = await signup("client", "late@example.com");
  const late = await requestSeats(id, 1, lateClient);
  expect(late.status).toBe(410);
  expect(await late.json()).toEqual({ error: "not_available" });
});

it("returns 409 insufficient_seats when requesting more seats than available and 400 for invalid seats", async () => {
  const id = await createAndPublish({ capacity: 4, price: 1000 });

  const tooMany = await requestSeats(id, 5, clientA);
  expect(tooMany.status).toBe(409);
  expect(await tooMany.json()).toEqual({ error: "insufficient_seats" });

  for (const invalid of [0, -1, 1.5, "dos"]) {
    const response = await requestSeats(id, invalid, clientA);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_seats" });
  }
});

it("enforces shared seat capacity in the database trigger", async () => {
  const id = await createAndPublish({ capacity: 3, price: 900 });
  const r2 = ((await (await requestSeats(id, 2, clientA)).json()) as { id: number }).id;
  const r2b = ((await (await requestSeats(id, 2, clientB)).json()) as { id: number }).id;
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("UPDATE reservations SET status = 'confirmed', decided_at = ? WHERE id = ?")
    .bind(now, r2)
    .run();

  await expect(
    env.DB.prepare("UPDATE reservations SET status = 'confirmed', decided_at = ? WHERE id = ?")
      .bind(now, r2b)
      .run(),
  ).rejects.toThrow("reservations.seats_capacity");
});

function switchMode(id: number, bookingMode: "private" | "shared") {
  return SELF.fetch(`${base}/provider/experiences/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", origin, cookie: provider },
    body: JSON.stringify({ bookingMode }),
  });
}

async function requestPrivate(experienceId: number) {
  const response = await SELF.fetch(`${base}/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie: clientA },
    body: JSON.stringify({ experienceId }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: number }).id;
}

it("answers 409 booking_mode_locked when switching the mode of a listing with a confirmed reservation", async () => {
  const id = await createAndPublish({ bookingMode: "private", capacity: 3 });
  const reservationId = await requestPrivate(id);
  expect((await decide(reservationId, "confirmed")).status).toBe(200);

  const switched = await switchMode(id, "shared");
  expect(switched.status).toBe(409);
  expect(await switched.json()).toEqual({ error: "booking_mode_locked" });
  const row = await env.DB.prepare("SELECT booking_mode FROM experiences WHERE id = ?")
    .bind(id)
    .first<{ booking_mode: string }>();
  expect(row?.booking_mode).toBe("private");

  // Sending the current mode is not a change.
  expect((await switchMode(id, "private")).status).toBe(200);
});

it("allows switching the mode again once the only request has been cancelled", async () => {
  const id = await createAndPublish({ bookingMode: "private", capacity: 3 });
  const reservationId = await requestPrivate(id);
  expect((await switchMode(id, "shared")).status).toBe(409);

  const cancelled = await SELF.fetch(`${base}/reservations/${reservationId}/cancel`, {
    method: "PATCH",
    headers: { origin, cookie: clientA },
  });
  expect(cancelled.status).toBe(200);

  const switched = await switchMode(id, "shared");
  expect(switched.status).toBe(200);
  expect(await switched.json()).toEqual(expect.objectContaining({ bookingMode: "shared" }));
});
