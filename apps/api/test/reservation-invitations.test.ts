import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, it } from "vitest";

const base = "https://example.com/api";
const origin = "https://example.com";
let now: number;
let providerId: number;
let organizerId: number;
let organizerCookie: string;
let anaCookie: string;
let beaCookie: string;
let carlaCookie: string;
let outsiderCookie: string;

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

async function seedReservation({
  capacity = 4,
  priceCents = 120000,
  status = "confirmed",
}: {
  capacity?: number;
  priceCents?: number;
  status?: "pending" | "confirmed" | "rejected";
} = {}) {
  const experience = await env.DB.prepare(
    `INSERT INTO experiences
      (provider_id, title, description, category, vehicle, location, service_at, capacity,
       price_cents, published, offer_active, offer_expires_at)
     VALUES (?, 'Velero en Palma', 'Ficticia', 'yacht', 'Velero', 'Palma', ?, ?, ?, 1, 1, ?)
     RETURNING id`,
  )
    .bind(providerId, now + 86400, capacity, priceCents, now + 86400)
    .first<{ id: number }>();

  const reservation = await env.DB.prepare(
    `INSERT INTO reservations (experience_id, client_id, status, price_cents, created_at, decided_at)
     VALUES (?, ?, ?, ?, ?, ?)
     RETURNING id`,
  )
    .bind(
      experience?.id ?? 0,
      organizerId,
      status,
      priceCents,
      now,
      status === "pending" ? null : now,
    )
    .first<{ id: number }>();

  return reservation?.id ?? 0;
}

function invite(reservationId: number, email: string, cookie = organizerCookie) {
  return SELF.fetch(`${base}/reservations/${reservationId}/invitations`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie },
    body: JSON.stringify({ email }),
  });
}

function accept(invitationId: number, cookie?: string) {
  const headers: Record<string, string> = { origin };
  if (cookie) headers.cookie = cookie;
  return SELF.fetch(`${base}/invitations/${invitationId}/accept`, {
    method: "POST",
    headers,
  });
}

beforeEach(async () => {
  now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM reservation_invitations").run();
  await env.DB.prepare("DELETE FROM reservations").run();
  await env.DB.prepare("DELETE FROM experiences").run();
  await env.DB.prepare("DELETE FROM sessions").run();
  await env.DB.prepare("DELETE FROM users").run();

  providerId = (await signup("provider", "Proveedor", "provider@example.com")).id;
  const organizer = await signup("client", "Organizador", "org@example.com");
  organizerId = organizer.id;
  organizerCookie = organizer.cookie;
  anaCookie = (await signup("client", "Ana", "ana@example.com")).cookie;
  beaCookie = (await signup("client", "Bea", "bea@example.com")).cookie;
  carlaCookie = (await signup("client", "Carla", "carla@example.com")).cookie;
  outsiderCookie = (await signup("client", "Ajeno", "outsider@example.com")).cookie;
});

it("invites guests, calculates projected and confirmed per-person split, and updates group state", async () => {
  const reservationId = await seedReservation({ capacity: 4, priceCents: 120000 });

  const first = await invite(reservationId, "ana@example.com");
  expect(first.status).toBe(201);
  const anaInvite = (await first.json()) as { id: number; email: string; status: string };
  expect(anaInvite).toMatchObject({
    reservationId,
    email: "ana@example.com",
    status: "pending",
  });

  const second = await invite(reservationId, "bea@example.com");
  expect(second.status).toBe(201);
  const beaInvite = (await second.json()) as { id: number };

  // Pending invitees do not count in confirmed participants yet.
  const initialGroup = (await (
    await SELF.fetch(`${base}/reservations/${reservationId}/group`, {
      headers: { cookie: organizerCookie },
    })
  ).json()) as {
    participants: number;
    pricePerPerson: number;
    remainingSlots: number;
    invitations: { email: string; status: string }[];
  };
  expect(initialGroup.participants).toBe(1);
  expect(initialGroup.pricePerPerson).toBe(1200);
  expect(initialGroup.remainingSlots).toBe(1);

  // Ana sees her projected share (1200 / 2 = 600 EUR) before accepting.
  const anaList = (await (
    await SELF.fetch(`${base}/invitations`, { headers: { cookie: anaCookie } })
  ).json()) as { id: number; status: string; pricePerPerson: number; experienceTitle: string }[];
  expect(anaList).toHaveLength(1);
  expect(anaList[0]).toMatchObject({
    id: anaInvite.id,
    status: "pending",
    pricePerPerson: 600,
    experienceTitle: "Velero en Palma",
  });

  // Ana accepts -> 2 confirmed participants (600 EUR each).
  const anaAccepted = await accept(anaInvite.id, anaCookie);
  expect(anaAccepted.status).toBe(200);
  expect(await anaAccepted.json()).toMatchObject({
    id: anaInvite.id,
    status: "accepted",
    participants: 2,
    pricePerPerson: 600,
  });

  // Accepting twice -> 409 already_accepted.
  const anaAgain = await accept(anaInvite.id, anaCookie);
  expect(anaAgain.status).toBe(409);
  expect(await anaAgain.json()).toEqual({ error: "already_accepted" });

  // Bea now sees projected share with 3 participants (1200 / 3 = 400 EUR).
  const beaList = (await (
    await SELF.fetch(`${base}/invitations`, { headers: { cookie: beaCookie } })
  ).json()) as { id: number; pricePerPerson: number }[];
  expect(beaList[0]?.pricePerPerson).toBe(400);

  // Bea accepts, Carla stays pending -> 3 confirmed participants (400 EUR each).
  expect((await accept(beaInvite.id, beaCookie)).status).toBe(200);
  expect((await invite(reservationId, "carla@example.com")).status).toBe(201);

  for (const cookie of [organizerCookie, anaCookie, carlaCookie]) {
    const groupRes = await SELF.fetch(`${base}/reservations/${reservationId}/group`, {
      headers: { cookie },
    });
    expect(groupRes.status).toBe(200);
    const group = (await groupRes.json()) as {
      participants: number;
      pricePerPerson: number;
      remainingSlots: number;
    };
    expect(group.participants).toBe(3);
    expect(group.pricePerPerson).toBe(400);
    expect(group.remainingSlots).toBe(0);
  }
});

// BUG-006: guests pay their share rounded down to the cent and the organizer covers the rest, so
// the group always pays exactly the total.
it.each([
  { priceCents: 100000, guestPrice: 333.33, organizerPrice: 333.34 },
  { priceCents: 200000, guestPrice: 666.66, organizerPrice: 666.68 },
  { priceCents: 120000, guestPrice: 400, organizerPrice: 400 },
])(
  "splits $priceCents cents between 3 people without losing or adding cents",
  async ({ priceCents, guestPrice, organizerPrice }) => {
    const reservationId = await seedReservation({ capacity: 3, priceCents });
    const anaInvite = (await (await invite(reservationId, "ana@example.com")).json()) as {
      id: number;
    };
    const beaInvite = (await (await invite(reservationId, "bea@example.com")).json()) as {
      id: number;
    };
    expect((await accept(anaInvite.id, anaCookie)).status).toBe(200);

    const received = async () => {
      const response = await SELF.fetch(`${base}/invitations`, { headers: { cookie: beaCookie } });
      return ((await response.json()) as { pricePerPerson: number }[])[0]?.pricePerPerson;
    };
    // Same share before joining, in the answer to joining and afterwards.
    expect(await received()).toBe(guestPrice);
    const accepted = await accept(beaInvite.id, beaCookie);
    expect(await accepted.json()).toMatchObject({ participants: 3, pricePerPerson: guestPrice });
    expect(await received()).toBe(guestPrice);

    for (const cookie of [organizerCookie, anaCookie]) {
      const response = await SELF.fetch(`${base}/reservations/${reservationId}/group`, {
        headers: { cookie },
      });
      const group = (await response.json()) as { pricePerPerson: number; organizerPrice: number };
      expect(group).toMatchObject({ participants: 3, pricePerPerson: guestPrice, organizerPrice });
      const paidCents =
        Math.round(group.pricePerPerson * 100) * 2 + Math.round(group.organizerPrice * 100);
      expect(paidCents).toBe(priceCents);
    }
  },
);

it("forbids uninvited users and unauthenticated requests from viewing group or accepting", async () => {
  const reservationId = await seedReservation({ capacity: 4, priceCents: 120000 });
  const anaInvite = (await (await invite(reservationId, "ana@example.com")).json()) as {
    id: number;
  };

  // Unauthenticated
  expect((await accept(anaInvite.id)).status).toBe(401);
  expect((await SELF.fetch(`${base}/invitations`)).status).toBe(401);
  expect((await SELF.fetch(`${base}/reservations/${reservationId}/group`)).status).toBe(401);

  // Outsider cannot see invitation, accept it, invite others, or inspect group
  const outsiderList = (await (
    await SELF.fetch(`${base}/invitations`, { headers: { cookie: outsiderCookie } })
  ).json()) as unknown[];
  expect(outsiderList).toEqual([]);

  const outsiderAccept = await accept(anaInvite.id, outsiderCookie);
  expect(outsiderAccept.status).toBe(403);
  expect(await outsiderAccept.json()).toEqual({ error: "forbidden" });

  const outsiderInvite = await invite(reservationId, "carla@example.com", outsiderCookie);
  expect(outsiderInvite.status).toBe(403);
  expect(await outsiderInvite.json()).toEqual({ error: "forbidden" });

  const outsiderGroup = await SELF.fetch(`${base}/reservations/${reservationId}/group`, {
    headers: { cookie: outsiderCookie },
  });
  expect(outsiderGroup.status).toBe(403);
  expect(await outsiderGroup.json()).toEqual({ error: "forbidden" });
});

it("enforces capacity limit and case-insensitive duplicate prevention", async () => {
  const reservationId = await seedReservation({ capacity: 3, priceCents: 120000 });
  expect((await invite(reservationId, "ana@example.com")).status).toBe(201);
  expect((await invite(reservationId, "bea@example.com")).status).toBe(201);

  // Over capacity -> 409 capacity_exceeded
  const overCapacity = await invite(reservationId, "carla@example.com");
  expect(overCapacity.status).toBe(409);
  expect(await overCapacity.json()).toEqual({ error: "capacity_exceeded" });

  // Duplicate invite (even when full and in uppercase) -> 409 already_invited
  const duplicate = await invite(reservationId, "ana@example.com");
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toEqual({ error: "already_invited" });

  const duplicateUpper = await invite(reservationId, "ANA@EXAMPLE.COM");
  expect(duplicateUpper.status).toBe(409);
  expect(await duplicateUpper.json()).toEqual({ error: "already_invited" });

  // Organizer cannot invite themselves
  const selfInvite = await invite(reservationId, "org@example.com");
  expect(selfInvite.status).toBe(409);
  expect(await selfInvite.json()).toEqual({ error: "already_invited" });
});

it("rejects invalid emails, missing reservations, and rejected reservations", async () => {
  const rejectedId = await seedReservation({ status: "rejected" });

  const badEmail = await invite(rejectedId, "not-an-email");
  expect(badEmail.status).toBe(400);
  expect(await badEmail.json()).toEqual({ error: "invalid_email" });

  const rejectedRes = await invite(rejectedId, "ana@example.com");
  expect(rejectedRes.status).toBe(409);
  expect(await rejectedRes.json()).toEqual({ error: "invalid_reservation_status" });

  const missing = await invite(999999, "ana@example.com");
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: "not_found" });
});

it("does not let a guest join a reservation that was cancelled or rejected after the invite", async () => {
  const cancelledId = await seedReservation({ status: "confirmed" });
  const cancelledInvite = (await (await invite(cancelledId, "ana@example.com")).json()) as {
    id: number;
  };
  await env.DB.prepare("UPDATE reservations SET status = 'rejected', cancelled_at = ? WHERE id = ?")
    .bind(now, cancelledId)
    .run();

  const afterCancel = await accept(cancelledInvite.id, anaCookie);
  expect(afterCancel.status).toBe(409);
  expect(await afterCancel.json()).toEqual({ error: "invalid_reservation_status" });

  const rejectedId = await seedReservation({ status: "pending" });
  const rejectedInvite = (await (await invite(rejectedId, "bea@example.com")).json()) as {
    id: number;
  };
  await env.DB.prepare("UPDATE reservations SET status = 'rejected', decided_at = ? WHERE id = ?")
    .bind(now, rejectedId)
    .run();

  const afterReject = await accept(rejectedInvite.id, beaCookie);
  expect(afterReject.status).toBe(409);
  expect(await afterReject.json()).toEqual({ error: "invalid_reservation_status" });

  const stored = await env.DB.prepare(
    "SELECT COUNT(*) AS accepted FROM reservation_invitations WHERE status = 'accepted'",
  ).first<{ accepted: number }>();
  expect(stored?.accepted).toBe(0);
});

it("never exceeds capacity when several invites arrive at the same time", async () => {
  const reservationId = await seedReservation({ capacity: 3 });
  const emails = ["ana@example.com", "bea@example.com", "carla@example.com", "dani@example.com"];
  const responses = await Promise.all(emails.map((email) => invite(reservationId, email)));
  const statuses = responses.map((response) => response.status);
  expect(statuses.filter((status) => status === 201)).toHaveLength(2);
  expect(statuses.filter((status) => status === 409)).toHaveLength(2);

  const stored = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM reservation_invitations WHERE reservation_id = ?",
  )
    .bind(reservationId)
    .first<{ total: number }>();
  expect(stored?.total).toBe(2);
});
