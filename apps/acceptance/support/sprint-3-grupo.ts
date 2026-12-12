import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { Actor, test as base, expect } from "./actors";
import { decide, publishListingWith, type SharedListing } from "./sprint-3-reservas";

/*
 * Contrato del Sprint 3 para grupos privados (US-027), mensajes de una reserva (US-023) y
 * avisos de cambios en reservas (US-024).
 *
 * Las historias aún no están implementadas: estos tests se escriben antes (test-first).
 *
 * ISSUE #n: viene de la issue de GitHub de la historia (API o pantalla).
 * CRITERIO: viene literal de la tarjeta de Trello (o de sus supuestos).
 * SUPUESTO: lo propone QA con las convenciones de la API actual (camelCase,
 * `{ "error": "<codigo>" }`, 401 sin sesión, 403 rol o dueño equivocado). Hay que
 * confirmarlo con el equipo; si cambia, se ajusta aquí y los specs no cambian.
 */

// ── Comunes ────────────────────────────────────────────────────────────────────────────

// CRITERIO: "375 px" (US-023 C4).
export const MOBILE = { width: 375, height: 812 };

/** La página no tiene scroll horizontal una vez cargadas las fuentes. */
export async function expectNoHorizontalScroll(page: Page, where: string) {
  const { scrollWidth, clientWidth } = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  expect(scrollWidth, `${where}: sin scroll horizontal`).toBeLessThanOrEqual(clientWidth);
}

/** El elemento cabe entero en el ancho de la ventana (se lee sin desplazarse en horizontal). */
export async function expectWithinWidth(locator: Locator, width: number, what: string) {
  const box = await locator.boundingBox();
  expect(box, `${what}: se ve en pantalla`).not.toBeNull();
  expect(box?.x ?? -1, `${what}: no se sale por la izquierda`).toBeGreaterThanOrEqual(0);
  expect(
    (box?.x ?? 0) + (box?.width ?? width + 1),
    `${what}: cabe en ${width} px`,
  ).toBeLessThanOrEqual(width);
}

/** Nombre de la cuenta de la sesión (US-007.b: GET /api/auth/me). */
export async function nameOf(actor: Actor): Promise<string> {
  const res = await actor.get("/api/auth/me");
  expect(res.status(), "consultar mi cuenta").toBe(200);
  return ((await res.json()) as { name: string }).name;
}

/** Una cuenta de cliente con su email, para poder invitarla por correo (US-027). */
export type Member = { actor: Actor; email: string };

type GroupFixtures = {
  /**
   * Registra una cuenta de cliente nueva con su propia sesión y devuelve también su email.
   * `signUp` de actors.ts no lo expone y aquí hace falta para invitar por correo.
   */
  signUpWithEmail: () => Promise<Member>;
};

export const test = base.extend<GroupFixtures>({
  signUpWithEmail: async ({ browser, baseURL }, use) => {
    if (!baseURL) throw new Error("Falta baseURL en playwright.config.ts");
    const members: Member[] = [];

    await use(async () => {
      const actor = new Actor(await browser.newContext({ baseURL }), new URL(baseURL).origin);
      const id = randomUUID().slice(0, 8);
      const email = `qa-${id}@luxydrive.test`;
      members.push({ actor, email });
      const res = await actor.post("/api/auth/signup", {
        name: `QA Cliente ${id}`,
        email,
        // Cuenta de un solo uso: la contraseña no se guarda en ningún sitio.
        password: randomUUID(),
      });
      expect(res.status(), "registrar la cuenta de client").toBe(201);
      return { actor, email };
    });

    for (const { actor } of members) await actor.context.close();
  },
});

export { expect };

/**
 * Una reserva del cliente sobre un anuncio nuevo del proveedor, en el estado pedido.
 * `price` de la reserva es el del anuncio en euros (SP-003).
 */
export async function reservationOn(
  provider: Actor,
  client: Actor,
  status: "pending" | "confirmed" | "rejected",
  listingFields: { capacity?: number; price?: number } = {},
) {
  const listing: SharedListing = await publishListingWith(provider, listingFields);
  const reservation = await client.requestReservation(listing.id);
  if (status !== "pending") await decide(provider, reservation.id, status);
  return { listing, reservation };
}

// ── US-027 · Invitar a compartir una experiencia ───────────────────────────────────────

// ISSUE #181: el organizador invita por correo sobre su reserva.
export const invitationsPath = (reservationId: number) =>
  `/api/reservations/${reservationId}/invitations`;
// ISSUE #181: solo el cliente invitado puede aceptar.
export const acceptPath = (invitationId: number) => `/api/invitations/${invitationId}/accept`;
// SUPUESTO: campo del cuerpo de la invitación (columna invitee_email, ISSUE #181).
export const INVITEE_EMAIL_FIELD = "email";
// SUPUESTO: invitaciones recibidas por la cuenta de la sesión (ISSUE #182: «el invitado ve
// sus invitaciones»), con la parte del coste que pagaría al unirse.
export const RECEIVED_INVITATIONS_PATH = "/api/invitations";
// SUPUESTO: estado del grupo de una reserva, para el organizador y los miembros (ISSUE #181:
// «devuelve número de participantes confirmados y reparto exacto del precio por persona»).
export const groupPath = (reservationId: number) => `/api/reservations/${reservationId}/group`;
// SUPUESTO: estados de una invitación (columna status, ISSUE #181).
export const INVITATION_PENDING = "pending";
export const INVITATION_ACCEPTED = "accepted";
// ISSUE #181: invitación duplicada → 409. SUPUESTO: el código.
export const ALREADY_INVITED = "already_invited";
// ISSUE #181: impide superar la capacidad. SUPUESTO: 409 y el código.
export const CAPACITY_EXCEEDED = "capacity_exceeded";
// ISSUE #181: usuarios no invitados reciben 403. SUPUESTO: código de SP-002.
export const FORBIDDEN = "forbidden";
export const UNAUTHORIZED = "unauthorized";

/*
 * CRITERIO (supuestos de US-027): el coste total se divide equitativamente entre el
 * organizador y los invitados confirmados. El redondeo no está definido: los tests usan un
 * precio divisible entre 2, 3 y 4 personas para no depender de él.
 */
export const GROUP_PRICE = 1200;
/** Parte de cada persona en céntimos, con `price` en euros. */
export const perPersonCents = (price: number, participants: number) => (price * 100) / participants;

// SUPUESTO: textos de la gestión del grupo en «Mis reservas» de /cuenta (ISSUE #182).
export const INVITE_EMAIL_LABEL = "Correo del acompañante";
export const INVITE_BUTTON = "Invitar";
export const participantsText = (n: number) => (n === 1 ? "1 participante" : `${n} participantes`);
export const PER_PERSON_TEXT = "por persona";
// SUPUESTO: mensajes claros al superar el aforo o repetir invitación (ISSUE #182).
export const CAPACITY_EXCEEDED_TEXT = "No quedan plazas en tu grupo";
export const ALREADY_INVITED_TEXT = "Ya has invitado a esta persona";
// SUPUESTO: lista de invitaciones recibidas en /cuenta (ISSUE #182), su botón y su estado.
export const RECEIVED_INVITATIONS_LABEL = "Invitaciones recibidas";
export const JOIN_BUTTON = "Unirme al grupo";
export const JOINED_LABEL = "Te has unido";

export type Invitation = {
  id: number;
  reservationId: number;
  email: string;
  status: string;
  experienceTitle?: string;
  pricePerPerson?: number;
};

export type Group = {
  participants: number;
  pricePerPerson: number;
  invitations: Invitation[];
};

/** Organizador: invita a un correo. Devuelve la respuesta sin comprobarla. */
export const invite = (organizer: Actor, reservationId: number, email: string) =>
  organizer.post(invitationsPath(reservationId), { [INVITEE_EMAIL_FIELD]: email });

/** Organizador: invita a un correo y la invitación queda creada. */
export async function inviteOk(organizer: Actor, reservationId: number, email: string) {
  const res = await invite(organizer, reservationId, email);
  expect(res.status(), `invitar a ${email}`).toBe(201);
  return (await res.json()) as Invitation;
}

/** Invitaciones recibidas por la cuenta de la sesión. */
export async function receivedInvitations(member: Actor): Promise<Invitation[]> {
  const res = await member.get(RECEIVED_INVITATIONS_PATH);
  expect(res.status(), "consultar mis invitaciones").toBe(200);
  return res.json();
}

/** La invitación recibida para una reserva concreta (tiene que existir). */
export async function invitationTo(member: Actor, reservationId: number): Promise<Invitation> {
  const found = (await receivedInvitations(member)).find((i) => i.reservationId === reservationId);
  expect(found, `ver la invitación a la reserva ${reservationId}`).toBeDefined();
  return found as Invitation;
}

/** Acepta una invitación. Devuelve la respuesta sin comprobarla. */
export const accept = (actor: Actor, invitationId: number) => actor.post(acceptPath(invitationId));

/** Invitado: acepta su invitación y queda dentro del grupo. */
export async function acceptOk(member: Actor, invitationId: number) {
  const res = await accept(member, invitationId);
  expect(res.status(), `aceptar la invitación ${invitationId}`).toBe(200);
}

/** Estado del grupo de una reserva, visto por el organizador o por un miembro. */
export async function groupOf(actor: Actor, reservationId: number): Promise<Group> {
  const res = await actor.get(groupPath(reservationId));
  expect(res.status(), `consultar el grupo de la reserva ${reservationId}`).toBe(200);
  return res.json();
}

/** Fila de una invitación recibida en /cuenta, por título del anuncio. */
export async function invitationRow(page: Page, title: string): Promise<Locator> {
  const row = page
    .getByRole("list", { name: RECEIVED_INVITATIONS_LABEL })
    .getByRole("listitem")
    .filter({ hasText: title });
  await expect(row, `ver la invitación a «${title}»`).toHaveCount(1);
  return row;
}

// ── US-023 · Escribirse sobre una reserva ──────────────────────────────────────────────

// ISSUE #166: GET y POST de los mensajes de una reserva.
export const messagesPath = (reservationId: number) =>
  `/api/reservations/${reservationId}/messages`;
// SUPUESTO: campo del cuerpo del mensaje (columna body, ISSUE #166).
export const MESSAGE_BODY_FIELD = "body";
// CRITERIO: «más de 1.000 caracteres» es excesivamente largo; 1.000 justos se admiten.
export const MAX_MESSAGE_LENGTH = 1000;
// ISSUE #166: vacío o demasiado largo → 400. SUPUESTO: el código, el mismo para los dos.
export const INVALID_MESSAGE = "invalid_message";

// SUPUESTO: forma de un mensaje (columnas de reservation_messages, ISSUE #166, en camelCase,
// con el nombre del remitente para enseñarlo sin exponer su email).
export type Message = {
  id: number;
  reservationId: number;
  senderName: string;
  body: string;
  createdAt: string;
};

// SUPUESTO: la conversación se abre desde la fila de la reserva, en /cuenta (cliente) y en
// /proveedor/solicitudes (proveedor) (ISSUE #167), con estos textos.
export const OPEN_MESSAGES_BUTTON = "Mensajes";
export const CONVERSATION_LABEL = "Conversación";
export const MESSAGE_INPUT_LABEL = "Mensaje";
export const SEND_BUTTON = "Enviar";
// SUPUESTO: aviso al intentar enviar un mensaje vacío (ISSUE #167: validación en formulario).
export const EMPTY_MESSAGE_TEXT = "Escribe un mensaje antes de enviarlo";

/** Envía un mensaje. Devuelve la respuesta sin comprobarla. */
export const sendMessage = (actor: Actor, reservationId: number, body: string) =>
  actor.post(messagesPath(reservationId), { [MESSAGE_BODY_FIELD]: body });

/** Envía un mensaje y queda guardado. */
export async function sendOk(actor: Actor, reservationId: number, body: string) {
  const res = await sendMessage(actor, reservationId, body);
  expect(res.status(), "enviar el mensaje").toBe(201);
  return (await res.json()) as Message;
}

/** Historial de la conversación de una reserva. */
export async function messagesOf(actor: Actor, reservationId: number): Promise<Message[]> {
  const res = await actor.get(messagesPath(reservationId));
  expect(res.status(), `leer los mensajes de la reserva ${reservationId}`).toBe(200);
  return res.json();
}

/** Abre la conversación de una reserva desde su fila y devuelve sus mensajes en pantalla. */
async function openConversation(page: Page, row: Locator) {
  await expect(row, "ver la reserva").toHaveCount(1);
  await row.getByRole("button", { name: OPEN_MESSAGES_BUTTON }).click();
  return page.getByRole("list", { name: CONVERSATION_LABEL }).getByRole("listitem");
}

/** Cliente: abre en /cuenta la conversación de su reserva. */
export async function openClientConversation(page: Page, title: string) {
  await page.goto("/cuenta");
  const row = page
    .getByRole("list", { name: "Mis reservas" })
    .getByRole("listitem")
    .filter({ hasText: title });
  return openConversation(page, row);
}

/** Proveedor: abre en /proveedor/solicitudes la conversación de una solicitud pendiente. */
export async function openProviderConversation(page: Page, title: string) {
  await page.goto("/proveedor/solicitudes");
  const row = page
    .getByRole("list", { name: "Solicitudes pendientes" })
    .getByRole("listitem")
    .filter({ hasText: title });
  return openConversation(page, row);
}

// ── US-024 · Enterarme de un cambio en mi reserva ──────────────────────────────────────

// ISSUE #169: endpoints de avisos y preferencias.
export const NOTIFICATIONS_PATH = "/api/notifications";
export const readNotificationPath = (id: number) => `/api/notifications/${id}/read`;
export const READ_ALL_PATH = "/api/notifications/read-all";
export const PREFERENCES_PATH = "/api/notifications/preferences";
// SUPUESTO: GET de la misma ruta de preferencias (la issue solo nombra el PATCH).
// SUPUESTO: campo JSON de la preferencia notify_reservation_changes (ISSUE #169).
export const RESERVATION_CHANGES_FIELD = "reservationChanges";

// SUPUESTO: respuesta de GET /api/notifications: los avisos de la sesión, del más nuevo al
// más antiguo, y cuántos quedan sin leer (el contador de ISSUE #170).
export type Notification = {
  id: number;
  reservationId: number;
  experienceTitle: string;
  status: string;
  read: boolean;
  createdAt: string;
};
export type Inbox = { unreadCount: number; notifications: Notification[] };

// SUPUESTO: centro de avisos en /cuenta y contador en la cabecera (ISSUE #170).
export const NOTIFICATIONS_LABEL = "Avisos";
export const MARK_READ_BUTTON = "Marcar como leído";
export const MARK_ALL_READ_BUTTON = "Marcar todos como leídos";
export const unreadCounterName = (n: number) =>
  n === 1 ? "1 aviso sin leer" : `${n} avisos sin leer`;
export const NOTIFICATIONS_TOGGLE_LABEL = "Avisos de reservas";
// SUPUESTO: el estado nuevo con las etiquetas de «Mis reservas» (US-019).
export const STATUS_LABEL = { confirmed: "Confirmada", rejected: "Rechazada" } as const;

/** Avisos de la cuenta de la sesión. */
export async function inboxOf(actor: Actor): Promise<Inbox> {
  const res = await actor.get(NOTIFICATIONS_PATH);
  expect(res.status(), "consultar mis avisos").toBe(200);
  return res.json();
}

/** Preferencia de avisos de reserva de la cuenta de la sesión. */
export async function reservationChangesOf(actor: Actor): Promise<boolean | undefined> {
  const res = await actor.get(PREFERENCES_PATH);
  expect(res.status(), "consultar mis preferencias de avisos").toBe(200);
  return ((await res.json()) as Partial<Record<string, boolean>>)[RESERVATION_CHANGES_FIELD];
}

/** Cambia la preferencia de avisos. Devuelve la respuesta sin comprobarla. */
export const setReservationChanges = (actor: Actor, enabled: boolean) =>
  actor.patch(PREFERENCES_PATH, { [RESERVATION_CHANGES_FIELD]: enabled });

/** Aviso de /cuenta de una experiencia, por su título. */
export const notificationItem = (page: Page, title: string) =>
  page
    .getByRole("list", { name: NOTIFICATIONS_LABEL })
    .getByRole("listitem")
    .filter({ hasText: title });
