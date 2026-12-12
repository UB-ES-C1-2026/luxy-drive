import { expect, inDays, madridLocal, test } from "../support/actors";
import {
  CANCEL_BUTTON,
  CANCELLATION_CLOSED_TEXT,
  CANCELLATION_WINDOW_CLOSED,
  CANCELLED,
  CANCELLED_LABEL,
  CONFIRM_CANCEL_BUTTON,
  CONFIRMED_LABEL,
  cancel,
  decide,
  inCatalog,
  myReservations,
  publishListingWith,
  reservationRow,
} from "../support/sprint-3-reservas";

// US-026 · Anular una reserva que todavía se puede cancelar — https://trello.com/c/5haS4Llw
// Contrato: support/sprint-3-reservas.ts (issues #141 y #156).

test("US-026 · C1 · El cliente anula su solicitud pendiente tras confirmar, la ve anulada y puede volver a solicitarla", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const listing = await publishListingWith(provider);
  const reservation = await client.requestReservation(listing.id);

  const page = await client.context.newPage();
  await page.goto("/cuenta");
  const row = await reservationRow(page, listing.title);
  await row.getByRole("button", { name: CANCEL_BUTTON }).click();
  await page.getByRole("dialog").getByRole("button", { name: CONFIRM_CANCEL_BUTTON }).click();
  await expect(row).toContainText(CANCELLED_LABEL);

  expect((await myReservations(client)).get(reservation.id)?.status).toBe(CANCELLED);

  // Sigue disponible: puede volver a solicitarla.
  const again = await client.post("/api/reservations", { experienceId: listing.id });
  expect(again.status(), "volver a solicitar").toBe(201);
  expect((await again.json()).status).toBe("pending");
});

test("US-026 · C2 · Anular una confirmada con más de 24 h la deja anulada y la experiencia vuelve al catálogo", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  // Servicio dentro de 3 días: la ventana de anulación sigue abierta.
  const listing = await publishListingWith(provider, { serviceAt: madridLocal(inDays(3)) });
  const reservation = await client.requestReservation(listing.id);
  await decide(provider, reservation.id, "confirmed");
  expect(await inCatalog(visitor, listing.id), "reservada, fuera del catálogo").toBeUndefined();

  const page = await client.context.newPage();
  await page.goto("/cuenta");
  const row = await reservationRow(page, listing.title);
  await row.getByRole("button", { name: CANCEL_BUTTON }).click();
  await page.getByRole("dialog").getByRole("button", { name: CONFIRM_CANCEL_BUTTON }).click();
  await expect(row).toContainText(CANCELLED_LABEL);

  expect((await myReservations(client)).get(reservation.id)?.status).toBe(CANCELLED);
  expect(await inCatalog(visitor, listing.id), "vuelve a estar en el catálogo").toBeDefined();
  const detail = await visitor.get(`/api/experiences/${listing.id}`);
  expect(detail.status(), "su detalle vuelve a estar disponible").toBe(200);
});

// Solo se cubre «faltan menos de 24 h». «El servicio ya ha pasado» no se puede preparar desde
// fuera: la API rechaza crear o publicar un anuncio con service_at pasado
// (400 service_at_in_past) y no hay forma de mover el reloj del entorno sin esperar.
test("US-026 · C3 · A menos de 24 h del servicio no se anula, el estado no cambia y se explica que el plazo ha vencido", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  // Servicio dentro de 12 horas: ventana cerrada.
  const listing = await publishListingWith(provider, { serviceAt: madridLocal(inDays(0.5)) });
  const reservation = await client.requestReservation(listing.id);
  await decide(provider, reservation.id, "confirmed");

  const attempt = await cancel(client, reservation.id);
  expect(attempt.status(), "anular a 12 h del servicio").toBe(409);
  expect(await attempt.json()).toEqual({ error: CANCELLATION_WINDOW_CLOSED });
  expect((await myReservations(client)).get(reservation.id)?.status, "no cambia").toBe("confirmed");

  const page = await client.context.newPage();
  await page.goto("/cuenta");
  const row = await reservationRow(page, listing.title);
  await expect(row, "explica que el plazo ha vencido").toContainText(CANCELLATION_CLOSED_TEXT);
  await expect(row).toContainText(CONFIRMED_LABEL);
  await expect(row.getByRole("button", { name: CANCEL_BUTTON })).toHaveCount(0);
});

test("US-026 · C4 · Un visitante sin sesión u otro cliente no puede anular la reserva y su estado no cambia", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const owner = await signUp("client");
  const other = await signUp("client");
  const reservation = await owner.requestReservation((await publishListingWith(provider)).id);

  // ISSUE #141: 401 sin sesión, 403 si no es su cliente.
  const byOther = await cancel(other, reservation.id);
  expect(byOther.status(), "anular la reserva de otro cliente").toBe(403);
  const byVisitor = await cancel(visitor, reservation.id);
  expect(byVisitor.status(), "anular sin sesión").toBe(401);
  expect((await myReservations(owner)).get(reservation.id)?.status, "no cambia").toBe("pending");

  // El titular sí puede anularla.
  const byOwner = await cancel(owner, reservation.id);
  expect(byOwner.status(), "el titular anula").toBe(200);
  expect((await myReservations(owner)).get(reservation.id)?.status).toBe(CANCELLED);
});
