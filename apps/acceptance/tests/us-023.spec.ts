import type { Actor } from "../support/actors";
import {
  EMPTY_MESSAGE_TEXT,
  expect,
  expectNoHorizontalScroll,
  expectWithinWidth,
  FORBIDDEN,
  INVALID_MESSAGE,
  MAX_MESSAGE_LENGTH,
  MESSAGE_INPUT_LABEL,
  MOBILE,
  messagesOf,
  messagesPath,
  nameOf,
  openClientConversation,
  openProviderConversation,
  reservationOn,
  SEND_BUTTON,
  sendMessage,
  sendOk,
  test,
  UNAUTHORIZED,
} from "../support/sprint-3-grupo";
import { madridDate } from "../support/sprint-3-reservas";

// US-023 · Escribirse sobre una reserva — https://trello.com/c/aqYiOgGV

// Las reservas de estos tests están pendientes: así aparecen también en
// /proveedor/solicitudes, que hoy solo lista las pendientes (US-020).

test("US-023 · C1 · Cliente y proveedor leen el historial completo, en orden, con remitente y hora de Madrid", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const { listing, reservation } = await reservationOn(provider, client, "pending");
  const clientName = await nameOf(client);
  const providerName = await nameOf(provider);

  const question = await sendOk(client, reservation.id, "QA · ¿Dónde es el punto de encuentro?");
  const answer = await sendOk(provider, reservation.id, "QA · En el pontón 3, 15 minutos antes.");

  for (const [who, actor] of [
    ["cliente", client],
    ["proveedor", provider],
  ] as const) {
    const history = await messagesOf(actor, reservation.id);
    expect(
      history.map((m) => [m.senderName, m.body]),
      `${who}: historial completo con remitente`,
    ).toEqual([
      [clientName, question.body],
      [providerName, answer.body],
    ]);
    const times = history.map((m) => Date.parse(m.createdAt));
    expect(times, `${who}: orden cronológico`).toEqual([...times].sort((a, b) => a - b));
  }

  // En pantalla, cada uno en su zona: remitente, texto y hora de Madrid, en orden.
  const views: [string, Actor, typeof openClientConversation][] = [
    ["cliente", client, openClientConversation],
    ["proveedor", provider, openProviderConversation],
  ];
  for (const [who, actor, open] of views) {
    const page = await actor.context.newPage();
    const items = await open(page, listing.title);
    await expect(items, `${who}: ve los dos mensajes`).toHaveCount(2);
    for (const [i, message, sender] of [
      [0, question, clientName],
      [1, answer, providerName],
    ] as const) {
      await expect(items.nth(i)).toContainText(message.body);
      await expect(items.nth(i)).toContainText(sender);
      await expect(items.nth(i)).toContainText(madridDate(message.createdAt));
    }
  }
});

test("US-023 · C2 · Un mensaje vacío o de más de 1.000 caracteres no se guarda y se avisa", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const { listing, reservation } = await reservationOn(provider, client, "pending");

  // El límite se admite: 1.000 caracteres justos se guardan.
  const longest = "a".repeat(MAX_MESSAGE_LENGTH);
  await sendOk(client, reservation.id, longest);

  // SUPUESTO: un mensaje con solo espacios cuenta como vacío.
  for (const [what, body] of [
    ["vacío", ""],
    ["solo espacios", "   "],
    ["de 1.001 caracteres", "a".repeat(MAX_MESSAGE_LENGTH + 1)],
  ] as const) {
    for (const [who, actor] of [
      ["cliente", client],
      ["proveedor", provider],
    ] as const) {
      const res = await sendMessage(actor, reservation.id, body);
      expect(res.status(), `${who}: mensaje ${what}`).toBe(400);
      expect(await res.json()).toEqual({ error: INVALID_MESSAGE });
    }
  }
  expect(
    (await messagesOf(client, reservation.id)).map((m) => m.body),
    "solo se ha guardado el mensaje válido",
  ).toEqual([longest]);

  // En pantalla: enviar vacío muestra un aviso para corregirlo y no añade nada.
  const page = await client.context.newPage();
  const items = await openClientConversation(page, listing.title);
  await expect(items).toHaveCount(1);
  await page.getByRole("button", { name: SEND_BUTTON }).click();
  await expect(page.getByText(EMPTY_MESSAGE_TEXT), "aviso de mensaje vacío").toBeVisible();
  await expect(items).toHaveCount(1);
  expect((await messagesOf(client, reservation.id)).length, "no se ha guardado nada").toBe(1);
});

test("US-023 · C3 · Otra cuenta o un visitante no pueden ver ni escribir en la conversación", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const otherClient = await signUp("client");
  const otherProvider = await signUp("provider");
  const { reservation } = await reservationOn(provider, client, "pending");
  const secret = await sendOk(client, reservation.id, "QA · Mensaje privado de la reserva");

  for (const [who, actor, status, error] of [
    ["otro cliente", otherClient, 403, FORBIDDEN],
    ["otro proveedor", otherProvider, 403, FORBIDDEN],
    ["visitante", visitor, 401, UNAUTHORIZED],
  ] as const) {
    const read = await actor.get(messagesPath(reservation.id));
    expect(read.status(), `${who}: leer la conversación`).toBe(status);
    expect(await read.json(), `${who}: no recibe ningún mensaje`).toEqual({ error });
    const write = await sendMessage(actor, reservation.id, `QA · Intruso (${who})`);
    expect(write.status(), `${who}: escribir en la conversación`).toBe(status);
  }

  // Los participantes siguen viendo solo su conversación, sin nada de los intrusos.
  for (const actor of [client, provider]) {
    expect((await messagesOf(actor, reservation.id)).map((m) => m.body)).toEqual([secret.body]);
  }
});

test("US-023 · C4 · A 375 px cliente y proveedor leen y responden sin desplazamiento horizontal", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const { listing, reservation } = await reservationOn(provider, client, "pending");
  await sendOk(
    client,
    reservation.id,
    "QA · Hola, querríamos saber si podemos embarcar media hora antes con dos maletas grandes, " +
      "una nevera portátil y el equipo de snorkel, y si hay sitio para dejar el coche cerca del pantalán.",
  );

  const views: [string, Actor, typeof openClientConversation][] = [
    ["cliente", client, openClientConversation],
    ["proveedor", provider, openProviderConversation],
  ];
  for (const [who, actor, open] of views) {
    const page = await actor.context.newPage();
    await page.setViewportSize(MOBILE);
    const items = await open(page, listing.title);
    // count() no espera: primero se espera a que la conversación se pinte.
    await expect(items.first(), `${who}: ve la conversación`).toBeVisible();
    const before = await items.count();
    await expectWithinWidth(items.first(), MOBILE.width, `${who}: el primer mensaje`);

    // El campo de respuesta se alcanza y se usa.
    const input = page.getByRole("textbox", { name: MESSAGE_INPUT_LABEL });
    await input.scrollIntoViewIfNeeded();
    await expect(input, `${who}: campo de respuesta visible`).toBeInViewport();
    await expectWithinWidth(input, MOBILE.width, `${who}: el campo de respuesta`);
    const reply = `QA · Respuesta desde el móvil (${who})`;
    await input.fill(reply);
    await page.getByRole("button", { name: SEND_BUTTON }).click();
    await expect(items, `${who}: su respuesta aparece`).toHaveCount(before + 1);
    await expect(items.last()).toContainText(reply);
    await expectWithinWidth(items.last(), MOBILE.width, `${who}: su respuesta`);

    await expectNoHorizontalScroll(page, `${who}: conversación a 375 px`);
  }
});
