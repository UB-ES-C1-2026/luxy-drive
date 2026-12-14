import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";

// US-024.b: notices in the client's account when a reservation of theirs changes status.
const base = "https://example.com/api";
const origin = "https://example.com";
let now: number;
let client: { id: number; cookie: string };
let other: { id: number; cookie: string };
let provider: { id: number; cookie: string };

type Notices = {
  unreadCount: number;
  preferences: { reservationChanges: boolean };
  notifications: {
    id: number;
    reservationId: number;
    experienceTitle: string;
    status: string;
    read: boolean;
  }[];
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

function send(method: string, path: string, cookie: string, body?: unknown) {
  return SELF.fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function notices(cookie = client.cookie) {
  return (await (await send("GET", "/notifications", cookie)).json()) as Notices;
}

function decide(reservationId: number, status: "confirmed" | "rejected") {
  return send("PATCH", `/provider/reservations/${reservationId}`, provider.cookie, { status });
}

async function pending(clientId = client.id, experienceId = 1) {
  const row = await env.DB.prepare(
    `INSERT INTO reservations (experience_id, client_id, status, price_cents, created_at)
     VALUES (?, ?, 'pending', 90000, ?) RETURNING id`,
  )
    .bind(experienceId, clientId, now - 600)
    .first<{ id: number }>();
  return row?.id ?? 0;
}

async function stored() {
  const { results } = await env.DB.prepare("SELECT * FROM notifications ORDER BY id").all();
  return results;
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  for (const table of [
    "notifications",
    "notification_preferences",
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
  for (const [id, title] of [
    [1, "Velero en Palma"],
    [2, "Yate en Ibiza"],
  ] as const) {
    await env.DB.prepare(
      `INSERT INTO experiences
        (id, provider_id, title, description, category, vehicle, location, service_at, capacity,
         price_cents, published, offer_active, offer_expires_at)
       VALUES (?, ?, ?, 'Ficticia', 'yacht', 'Velero', 'Palma', ?, 6, 90000, 1, 1, ?)`,
    )
      .bind(id, provider.id, title, now + 86400, now + 86400)
      .run();
  }
});

it("notifies the client when the provider confirms or rejects their request", async () => {
  const confirmed = await pending(client.id, 1);
  const rejected = await pending(client.id, 2);
  await decide(confirmed, "confirmed");
  await decide(rejected, "rejected");

  const body = await notices();
  expect(body.unreadCount).toBe(2);
  expect(body.preferences).toEqual({ reservationChanges: true });
  expect(body.notifications).toEqual([
    {
      id: expect.any(Number),
      reservationId: rejected,
      experienceId: 2,
      experienceTitle: "Yate en Ibiza",
      status: "rejected",
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/),
      read: false,
    },
    {
      id: expect.any(Number),
      reservationId: confirmed,
      experienceId: 1,
      experienceTitle: "Velero en Palma",
      status: "confirmed",
      createdAt: expect.any(String),
      read: false,
    },
  ]);
});

it("also notifies the clients whose requests are rejected by confirming another one", async () => {
  const mine = await pending(client.id);
  const theirs = await pending(other.id);
  await decide(theirs, "confirmed");

  expect((await notices()).notifications).toEqual([
    expect.objectContaining({ reservationId: mine, status: "rejected" }),
  ]);
  expect((await notices(other.cookie)).notifications).toEqual([
    expect.objectContaining({ reservationId: theirs, status: "confirmed" }),
  ]);
});

it("does not notify a decision that did not happen", async () => {
  const id = await pending();
  await decide(id, "rejected");
  const again = await decide(id, "confirmed");
  expect(again.status).toBe(409);
  expect(await stored()).toEqual([expect.objectContaining({ status: "rejected" })]);
});

it("does not notify a client who turned the notices off, and does again when back on", async () => {
  const off = await send("PATCH", "/notifications/preferences", client.cookie, {
    reservationChanges: false,
  });
  expect(off.status).toBe(200);
  expect(await off.json()).toEqual({ reservationChanges: false });

  await decide(await pending(client.id, 1), "rejected");
  await decide(await pending(other.id, 1), "rejected");
  expect(await notices()).toEqual({
    unreadCount: 0,
    preferences: { reservationChanges: false },
    notifications: [],
  });
  // The preference is the client's own: the other client is still notified.
  expect((await notices(other.cookie)).unreadCount).toBe(1);

  await send("PATCH", "/notifications/preferences", client.cookie, { reservationChanges: true });
  await decide(await pending(client.id, 2), "confirmed");
  expect(await notices()).toEqual(
    expect.objectContaining({
      unreadCount: 1,
      preferences: { reservationChanges: true },
      notifications: [expect.objectContaining({ status: "confirmed" })],
    }),
  );
});

it("marks one notice as read and updates the unread count at once", async () => {
  await decide(await pending(client.id, 1), "rejected");
  await decide(await pending(client.id, 2), "rejected");
  const [first] = (await notices()).notifications;

  const response = await send("PATCH", `/notifications/${first?.id}/read`, client.cookie);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(
    expect.objectContaining({ id: first?.id, read: true, unreadCount: 1 }),
  );
  expect((await notices()).unreadCount).toBe(1);

  // Reading it again changes nothing.
  const again = await send("PATCH", `/notifications/${first?.id}/read`, client.cookie);
  expect(await again.json()).toEqual(expect.objectContaining({ read: true, unreadCount: 1 }));
});

it("marks all the client's notices as read, and only theirs", async () => {
  await decide(await pending(client.id, 1), "rejected");
  await decide(await pending(client.id, 2), "rejected");
  await decide(await pending(other.id, 1), "rejected");

  const response = await send("PATCH", "/notifications/read-all", client.cookie);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ updated: 2, unreadCount: 0 });

  const body = await notices();
  expect(body.unreadCount).toBe(0);
  expect(body.notifications.every((notice) => notice.read)).toBe(true);
  expect((await notices(other.cookie)).unreadCount).toBe(1);
});

it("refuses to read another client's notice without changing it", async () => {
  await decide(await pending(other.id), "rejected");
  const [theirs] = (await notices(other.cookie)).notifications;

  const response = await send("PATCH", `/notifications/${theirs?.id}/read`, client.cookie);
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: "forbidden" });
  expect((await notices(other.cookie)).unreadCount).toBe(1);
});

it("lists only the session client's notices", async () => {
  await decide(await pending(other.id), "rejected");
  expect((await notices()).notifications).toEqual([]);
});

it("answers 404 for a notice that does not exist and 400 for an invalid id", async () => {
  const missing = await send("PATCH", "/notifications/999/read", client.cookie);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "not_found" });

  const invalid = await send("PATCH", "/notifications/abc/read", client.cookie);
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ error: "invalid_id" });
});

it.each([{}, { reservationChanges: "false" }, { reservationChanges: 0 }])(
  "refuses an invalid preference %j",
  async (body) => {
    const response = await send("PATCH", "/notifications/preferences", client.cookie, body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_preferences" });
    expect((await notices()).preferences).toEqual({ reservationChanges: true });
  },
);

it.each([
  ["GET", "/notifications"],
  ["PATCH", "/notifications/read-all"],
  ["PATCH", "/notifications/1/read"],
  ["PATCH", "/notifications/preferences"],
])("answers 401 without a session and 403 to a provider: %s %s", async (method, path) => {
  const body = path.endsWith("preferences") ? { reservationChanges: false } : undefined;
  const anonymous = await send(method, path, "", body);
  expect(anonymous.status).toBe(401);
  expect(await anonymous.json()).toEqual({ error: "unauthorized" });

  const asProvider = await send(method, path, provider.cookie, body);
  expect(asProvider.status).toBe(403);
  expect(await asProvider.json()).toEqual({ error: "forbidden" });
});

it("refuses changes from another origin", async () => {
  const response = await SELF.fetch(`${base}/notifications/preferences`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      origin: "https://evil.example",
      cookie: client.cookie,
    },
    body: JSON.stringify({ reservationChanges: false }),
  });
  expect(response.status).toBe(403);
  expect((await notices()).preferences).toEqual({ reservationChanges: true });
});
