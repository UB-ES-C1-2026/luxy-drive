import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { type Actor, expect, inDays, type Listing, madridLocal } from "./actors";

/*
 * Contrato del Sprint 3 para reservas compartidas (US-028), pago (US-021) y anulación (US-026).
 *
 * Las historias aún no están implementadas: estos tests se escriben antes (test-first).
 * Desde la reescritura de los criterios (12-12-2026) las tarjetas de Trello ya no citan rutas
 * ni códigos de error: eso lo fijan las issues de API y de pantalla de cada historia. Lo que
 * nadie fija es un SUPUESTO elegido con las convenciones actuales de la API (camelCase, rutas
 * existentes, `{ "error": "<codigo>" }`). Si el equipo decide otro contrato, se ajusta aquí y
 * los specs no cambian.
 *
 * CRITERIO: viene literal de la tarjeta de Trello (criterios o supuestos).
 * ISSUE #n: lo fija la issue de API o de pantalla de la historia.
 * SUPUESTO: lo propone QA; hay que confirmarlo con el equipo.
 */

// ── US-028 · Experiencias abiertas por plazas (#137 API, #154 pantalla) ─────────────────

// SUPUESTO: nombre camelCase del campo JSON del anuncio (crear, editar, catálogo y detalle).
// ISSUE #137 fija la columna booking_mode.
export const BOOKING_MODE_FIELD = "bookingMode";
// ISSUE #137: booking_mode = 'private' | 'shared', por defecto 'private'.
export const SHARED = "shared";
export const PRIVATE = "private";
// SUPUESTO: plazas libres en el catálogo y el detalle (GET /api/experiences y /:id).
export const AVAILABLE_SEATS_FIELD = "availableSeats";
// SUPUESTO: precio por plaza en euros, como `price` (price_cents / 100).
export const SEAT_PRICE_FIELD = "pricePerSeat";
// SUPUESTO: plazas pedidas, en el cuerpo de POST /api/reservations y en la reserva devuelta.
// ISSUE #137 fija la columna seats (por defecto 1) en reservations.
export const SEATS_FIELD = "seats";
// ISSUE #137: 409 insufficient_seats si se piden más plazas de las libres.
export const INSUFFICIENT_SEATS = "insufficient_seats";
// SUPUESTO: 0 plazas o un valor no entero es un 400 de validación con este código. La issue
// #137 dice «400 o 409 insufficient_seats» sin repartir los casos.
export const INVALID_SEATS = "invalid_seats";
// Ya en la API desde US-018: solicitar una experiencia que ya no se ofrece responde 410.
export const NOT_AVAILABLE = "not_available";

// CRITERIO (supuestos de US-028): precio por plaza = precio total / capacidad, redondeado al
// céntimo superior: Math.ceil(price_cents / capacity).
export const seatPriceCents = (priceCents: number, capacity: number) =>
  Math.ceil(priceCents / capacity);
// SUPUESTO: el importe de una solicitud es plazas × precio por plaza (el criterio dice
// «importe proporcional total» sin fórmula).
export const amountCents = (priceCents: number, capacity: number, seats: number) =>
  seats * seatPriceCents(priceCents, capacity);

// SUPUESTO: textos de interfaz del detalle y de las tarjetas del catálogo.
export const PER_SEAT_TEXT = "por plaza";
export const seatsLeftText = (n: number) => (n === 1 ? "1 plaza libre" : `${n} plazas libres`);
// SUPUESTO: texto del distintivo (CRITERIO: «el distintivo de experiencia compartida»).
export const SHARED_BADGE_TEXT = "Experiencia compartida";
// SUPUESTO: selector de plazas en /experiencias/$id: un campo numérico con esta etiqueta.
export const SEATS_INPUT_LABEL = "Plazas";
// SUPUESTO: el mensaje que explica el rechazo habla de plazas (CRITERIO: «mensaje explicativo»).
export const SEATS_ERROR = /plaza/i;

// ── US-021 · Pago simulado (#139 API, #155 pantalla) ───────────────────────────────────

// ISSUE #139: POST /api/reservations/:id/pay paga una reserva propia confirmada.
export const paymentPath = (reservationId: number) => `/api/reservations/${reservationId}/pay`;
// SUPUESTO: endpoint para consultar una sola reserva propia (C4: «ver el comprobante»). Ninguna
// issue lo nombra.
export const reservationPath = (reservationId: number) => `/api/reservations/${reservationId}`;
// SUPUESTO: cuerpo del pago: método ficticio e importe que el cliente confirma.
export const TEST_PAYMENT_METHOD = "test_card";
// ISSUE #139: paid_at y payment_reference en BD; el pago devuelve referencia y fecha UTC.
// SUPUESTO: nombres camelCase en el JSON de la reserva.
export const PAID_AT_FIELD = "paidAt";
export const PAYMENT_REFERENCE_FIELD = "paymentReference";
// ISSUE #139: códigos de error del pago.
export const ALREADY_PAID = "already_paid";
export const INVALID_RESERVATION_STATUS = "invalid_reservation_status";

// ISSUE #155: botón y badge en /cuenta.
export const PAY_BUTTON = "Pagar reserva";
export const PAID_LABEL = "Pagada";
// SUPUESTO: textos del diálogo del pago simulado (ISSUE #155 pide aviso de entorno de pruebas,
// método ficticio y confirmar): opción de método ficticio y botón de confirmación.
export const PAYMENT_METHOD_OPTION = "Tarjeta de prueba";
export const CONFIRM_PAYMENT_BUTTON = "Confirmar pago";

// ── US-026 · Anular una reserva (#141 API, #156 pantalla) ──────────────────────────────

// ISSUE #141: PATCH /api/reservations/:id/cancel.
export const cancelPath = (reservationId: number) => `/api/reservations/${reservationId}/cancel`;
// ISSUE #141: estado y código de error.
export const CANCELLED = "cancelled";
export const CANCELLATION_WINDOW_CLOSED = "cancellation_window_closed";
// ISSUE #156: botón y estado en /cuenta.
export const CANCEL_BUTTON = "Anular reserva";
export const CANCELLED_LABEL = "Anulada";
// SUPUESTO: botón de confirmación del diálogo, como «Sí, retirar» de US-014.
export const CONFIRM_CANCEL_BUTTON = "Sí, anular";
// SUPUESTO: el motivo nombra el plazo de cancelación (CRITERIO: «se le explica claramente que
// el plazo de cancelación ha vencido»; la issue #156 solo dice «avisa si faltan menos de 24h»).
export const CANCELLATION_CLOSED_TEXT = /plazo de cancelación/i;

// SUPUESTO (ya en la interfaz desde US-019): etiquetas de estado en «Mis reservas».
export const CONFIRMED_LABEL = "Confirmada";

// ── Tipos y formatos ───────────────────────────────────────────────────────────────────

export type SharedListing = Listing & {
  capacity: number;
  price: number;
  bookingMode?: string;
};

export type Experience = {
  id: number;
  price: number;
  bookingMode?: string;
  availableSeats?: number;
  pricePerSeat?: number;
};

export type ReservationS3 = {
  id: number;
  experienceId: number;
  status: "pending" | "confirmed" | "rejected" | "cancelled";
  price: number;
  seats?: number;
  paidAt?: string | null;
  paymentReference?: string | null;
};

const eurCents = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: "always",
});

/** 33334 → "333,34 €", como `formatPriceCents` de @luxydrive/ui (recibe euros). */
export const euros = (cents: number) => eurCents.format(cents / 100);

// SUPUESTO: la fecha de pago se enseña como las fechas de «Mis reservas» (US-019).
const madridDateTime = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  dateStyle: "medium",
  timeStyle: "short",
});
export const madridDate = (iso: string) => madridDateTime.format(new Date(iso));

// ── Helpers ────────────────────────────────────────────────────────────────────────────

type ListingOverrides = {
  capacity?: number;
  price?: number;
  serviceAt?: string;
  bookingMode?: string;
};

/**
 * Proveedor: crea y publica un anuncio con los campos indicados (servicio en 3 días si no se
 * dice otra cosa). Se retira al terminar, como los de `publishListing`.
 */
export async function publishListingWith(
  provider: Actor,
  overrides: ListingOverrides = {},
): Promise<SharedListing> {
  const { bookingMode, ...fields } = overrides;
  const created = await provider.post("/api/provider/experiences", {
    title: `QA · Anuncio ${randomUUID().slice(0, 8)}`,
    description: "Anuncio ficticio creado por los tests de aceptación.",
    category: "yacht",
    vehicle: "Velero de pruebas",
    location: "Palma",
    capacity: 4,
    price: 1000,
    serviceAt: madridLocal(inDays(3)),
    ...fields,
    ...(bookingMode === undefined ? {} : { [BOOKING_MODE_FIELD]: bookingMode }),
  });
  expect(created.status(), "crear el anuncio").toBe(201);
  const { id } = (await created.json()) as Listing;
  const published = await provider.post(`/api/provider/experiences/${id}/publish`);
  expect(published.status(), "publicar el anuncio").toBe(200);
  provider.published.push(id);
  return published.json();
}

/** Proveedor: publica una experiencia abierta por plazas. */
export const publishShared = (provider: Actor, overrides: Omit<ListingOverrides, "bookingMode">) =>
  publishListingWith(provider, { ...overrides, bookingMode: SHARED });

/** Cliente: solicita `seats` plazas de una experiencia compartida. */
export async function requestSeats(
  client: Actor,
  experienceId: number,
  seats: number,
): Promise<ReservationS3> {
  const res = await client.post("/api/reservations", { experienceId, [SEATS_FIELD]: seats });
  expect(res.status(), `solicitar ${seats} plazas`).toBe(201);
  return res.json();
}

/** Proveedor: acepta o rechaza una solicitud (US-020). */
export async function decide(
  provider: Actor,
  reservationId: number,
  status: "confirmed" | "rejected",
) {
  const res = await provider.patch(`/api/provider/reservations/${reservationId}`, { status });
  expect(res.status(), `dejar la solicitud ${reservationId} en ${status}`).toBe(200);
}

/** Cliente: sus reservas por id, como las devuelve GET /api/reservations (US-019). */
export async function myReservations(client: Actor): Promise<Map<number, ReservationS3>> {
  const res = await client.get("/api/reservations");
  expect(res.status(), "consultar mis reservas").toBe(200);
  return new Map(((await res.json()) as ReservationS3[]).map((r) => [r.id, r]));
}

/** Proveedor: solicitudes de un anuncio, como las devuelve GET /api/provider/reservations. */
export async function requestsFor(provider: Actor, experienceId: number) {
  const res = await provider.get("/api/provider/reservations");
  expect(res.status(), "consultar las solicitudes recibidas").toBe(200);
  return ((await res.json()) as ReservationS3[]).filter((r) => r.experienceId === experienceId);
}

/** Experiencia tal como aparece en el catálogo, o `undefined` si no aparece. */
export async function inCatalog(actor: Actor, experienceId: number) {
  const res = await actor.get("/api/experiences");
  expect(res.status(), "consultar el catálogo").toBe(200);
  return ((await res.json()) as Experience[]).find((e) => e.id === experienceId);
}

/** Cliente: paga una reserva por API con el método ficticio y el importe indicado. */
export const pay = (client: Actor, reservationId: number, amount: number) =>
  client.post(paymentPath(reservationId), { method: TEST_PAYMENT_METHOD, amount });

/** Cliente: anula una reserva por API. */
export const cancel = (actor: Actor, reservationId: number) =>
  actor.patch(cancelPath(reservationId), {});

/** Fila de una reserva en «Mis reservas» de /cuenta (US-019), por título del anuncio. */
export async function reservationRow(page: Page, title: string): Promise<Locator> {
  const row = page
    .getByRole("list", { name: "Mis reservas" })
    .getByRole("listitem")
    .filter({ hasText: title });
  await expect(row, `ver «${title}» en Mis reservas`).toHaveCount(1);
  return row;
}

/** Tarjeta de una experiencia en una página de catálogo, por su título. */
export const catalogCard = (page: Page, title: string) =>
  page.getByRole("article").filter({ has: page.getByRole("heading", { name: title }) });
