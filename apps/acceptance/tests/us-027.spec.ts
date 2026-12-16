import {
  ALREADY_INVITED,
  ALREADY_INVITED_TEXT,
  accept,
  acceptOk,
  CAPACITY_EXCEEDED,
  CAPACITY_EXCEEDED_TEXT,
  expect,
  FORBIDDEN,
  GROUP_PRICE,
  groupOf,
  INVITATION_ACCEPTED,
  INVITATION_PENDING,
  INVITE_BUTTON,
  INVITE_EMAIL_LABEL,
  invitationRow,
  invitationTo,
  invite,
  inviteOk,
  JOIN_BUTTON,
  JOINED_LABEL,
  PER_PERSON_TEXT,
  participantsText,
  perPersonCents,
  receivedInvitations,
  reservationOn,
  test,
  UNAUTHORIZED,
} from "../support/sprint-3-grupo";
import { euros, reservationRow } from "../support/sprint-3-reservas";

// US-027 · Invitar a compartir una experiencia — https://trello.com/c/UO8Qpwpi

// SUPUESTO: se invita sobre una reserva confirmada (la tarjeta no dice si vale una pendiente).

test("US-027 · C1 · Los invitados consultan la invitación, se unen y ven su parte del coste en EUR", async ({
  signUp,
  signUpWithEmail,
}) => {
  const provider = await signUp("provider");
  const organizer = await signUp("client");
  const ana = await signUpWithEmail();
  const bea = await signUpWithEmail();
  const { listing, reservation } = await reservationOn(provider, organizer, "confirmed", {
    capacity: 4,
    price: GROUP_PRICE,
  });

  // Invita a dos acompañantes, dentro del aforo (4 plazas: organizador + 2).
  await inviteOk(organizer, reservation.id, ana.email);
  await inviteOk(organizer, reservation.id, bea.email);

  // Ana consulta su invitación: pendiente, y si se une serán 2 → 600 € por persona.
  const forAna = await invitationTo(ana.actor, reservation.id);
  expect(forAna.status, "la invitación de Ana está pendiente").toBe(INVITATION_PENDING);
  const page = await ana.actor.context.newPage();
  await page.goto("/cuenta");
  const row = await invitationRow(page, listing.title);
  await expect(row, "Ana ve su parte en EUR").toContainText(euros(perPersonCents(GROUP_PRICE, 2)));
  await row.getByRole("button", { name: JOIN_BUTTON }).click();
  await expect(row, "Ana se ha unido").toContainText(JOINED_LABEL);
  expect((await invitationTo(ana.actor, reservation.id)).status).toBe(INVITATION_ACCEPTED);

  // Bea consulta la suya: con Ana ya dentro, al unirse serán 3 → 400 € por persona.
  const forBea = await invitationTo(bea.actor, reservation.id);
  expect(forBea.pricePerPerson, "parte de Bea si se une").toBe(GROUP_PRICE / 3);
  await acceptOk(bea.actor, forBea.id);

  const group = await groupOf(organizer, reservation.id);
  expect(group.participants, "organizador + 2 invitadas").toBe(3);
  expect(group.pricePerPerson, "1200 € entre 3").toBe(GROUP_PRICE / 3);
});

test("US-027 · C2 · Organizador y miembros ven los participantes confirmados y el importe exacto por persona", async ({
  signUp,
  signUpWithEmail,
}) => {
  const provider = await signUp("provider");
  const organizer = await signUp("client");
  const ana = await signUpWithEmail();
  const bea = await signUpWithEmail();
  const carla = await signUpWithEmail();
  const { listing, reservation } = await reservationOn(provider, organizer, "confirmed", {
    capacity: 4,
    price: GROUP_PRICE,
  });
  for (const member of [ana, bea]) {
    const invitation = await inviteOk(organizer, reservation.id, member.email);
    await acceptOk(member.actor, invitation.id);
  }
  // Carla está invitada pero no se ha unido: no cuenta ni paga.
  await inviteOk(organizer, reservation.id, carla.email);

  const share = perPersonCents(GROUP_PRICE, 3);
  for (const [who, actor] of [
    ["organizador", organizer],
    ["Ana", ana.actor],
  ] as const) {
    const group = await groupOf(actor, reservation.id);
    expect(group.participants, `${who}: participantes confirmados`).toBe(3);
    expect(group.pricePerPerson * 100, `${who}: importe por persona`).toBe(share);
    expect(group.participants * group.pricePerPerson, `${who}: el reparto suma el total`).toBe(
      GROUP_PRICE,
    );
  }

  // Lo mismo en pantalla, para el organizador (su reserva) y para un miembro (su invitación).
  const organizerPage = await organizer.context.newPage();
  await organizerPage.goto("/cuenta");
  const reservationItem = await reservationRow(organizerPage, listing.title);
  await expect(reservationItem).toContainText(participantsText(3));
  await expect(reservationItem).toContainText(euros(share));
  await expect(reservationItem).toContainText(PER_PERSON_TEXT);

  const memberPage = await ana.actor.context.newPage();
  await memberPage.goto("/cuenta");
  const invitationItem = await invitationRow(memberPage, listing.title);
  await expect(invitationItem).toContainText(participantsText(3));
  await expect(invitationItem).toContainText(euros(share));
  await expect(invitationItem).toContainText(PER_PERSON_TEXT);
});

test("US-027 · C3 · Un cliente no invitado no puede unirse y no entra en el grupo", async ({
  signUp,
  signUpWithEmail,
  visitor,
}) => {
  const provider = await signUp("provider");
  const organizer = await signUp("client");
  const ana = await signUpWithEmail();
  const outsider = await signUpWithEmail();
  const { reservation } = await reservationOn(provider, organizer, "confirmed", {
    capacity: 4,
    price: GROUP_PRICE,
  });
  const invitation = await inviteOk(organizer, reservation.id, ana.email);

  // Quien no está invitado no ve la invitación ni puede aceptarla.
  expect(
    (await receivedInvitations(outsider.actor)).some((i) => i.reservationId === reservation.id),
    "el no invitado no tiene invitación a esa reserva",
  ).toBe(false);
  const byOutsider = await accept(outsider.actor, invitation.id);
  expect(byOutsider.status(), "unirse sin invitación").toBe(403);
  expect(await byOutsider.json()).toEqual({ error: FORBIDDEN });
  const byVisitor = await accept(visitor, invitation.id);
  expect(byVisitor.status(), "unirse sin sesión").toBe(401);
  expect(await byVisitor.json()).toEqual({ error: UNAUTHORIZED });

  let group = await groupOf(organizer, reservation.id);
  expect(group.participants, "solo el organizador").toBe(1);
  expect(
    group.invitations.map((i) => [i.email, i.status]),
    "la invitación de Ana sigue pendiente y nadie más aparece",
  ).toEqual([[ana.email, INVITATION_PENDING]]);

  // La invitada sí puede unirse; el no invitado sigue fuera.
  await acceptOk(ana.actor, invitation.id);
  group = await groupOf(organizer, reservation.id);
  expect(group.participants).toBe(2);
  expect(group.invitations.map((i) => i.email)).not.toContain(outsider.email);
});

test("US-027 · C4 · Superar el aforo o repetir una invitación se rechaza con un mensaje claro", async ({
  signUp,
  signUpWithEmail,
}) => {
  const provider = await signUp("provider");
  const organizer = await signUp("client");
  const ana = await signUpWithEmail();
  const bea = await signUpWithEmail();
  const carla = await signUpWithEmail();
  // Capacidad 3: el organizador y dos acompañantes.
  const capacity = 3;
  const { listing, reservation } = await reservationOn(provider, organizer, "confirmed", {
    capacity,
    price: GROUP_PRICE,
  });
  const forAna = await inviteOk(organizer, reservation.id, ana.email);
  await inviteOk(organizer, reservation.id, bea.email);

  const overCapacity = await invite(organizer, reservation.id, carla.email);
  expect(overCapacity.status(), "invitar por encima del aforo").toBe(409);
  expect(await overCapacity.json()).toEqual({ error: CAPACITY_EXCEEDED });
  const repeated = await invite(organizer, reservation.id, ana.email);
  expect(repeated.status(), "repetir la invitación").toBe(409);
  expect(await repeated.json()).toEqual({ error: ALREADY_INVITED });
  // SUPUESTO: el correo se compara normalizado, como en el registro (US-006.b).
  const repeatedUpper = await invite(organizer, reservation.id, ana.email.toUpperCase());
  expect(repeatedUpper.status(), "repetir la invitación en mayúsculas").toBe(409);

  // En pantalla, el organizador ve por qué no se ha enviado.
  const page = await organizer.context.newPage();
  await page.goto("/cuenta");
  const row = await reservationRow(page, listing.title);
  const email = row.getByRole("textbox", { name: INVITE_EMAIL_LABEL });
  await email.fill(carla.email);
  await row.getByRole("button", { name: INVITE_BUTTON }).click();
  await expect(page.getByText(CAPACITY_EXCEEDED_TEXT), "aviso de aforo completo").toBeVisible();
  await email.fill(ana.email);
  await row.getByRole("button", { name: INVITE_BUTTON }).click();
  await expect(page.getByText(ALREADY_INVITED_TEXT), "aviso de invitación repetida").toBeVisible();

  // El aforo nunca se supera: solo las dos invitaciones válidas, y con todas aceptadas, 3.
  const before = await groupOf(organizer, reservation.id);
  expect(before.invitations.map((i) => i.email).sort()).toEqual([ana.email, bea.email].sort());
  await acceptOk(ana.actor, forAna.id);
  await acceptOk(bea.actor, (await invitationTo(bea.actor, reservation.id)).id);
  const full = await groupOf(organizer, reservation.id);
  expect(full.participants, "grupo completo sin superar la capacidad").toBe(capacity);
  expect((await invite(organizer, reservation.id, carla.email)).status()).toBe(409);
});
