import { type Actor, expect, test } from "../support/actors";
import {
  ALREADY_PAID,
  CANCELLED_LABEL,
  CONFIRM_PAYMENT_BUTTON,
  cancel,
  decide,
  euros,
  INVALID_RESERVATION_STATUS,
  madridDate,
  myReservations,
  PAID_AT_FIELD,
  PAID_LABEL,
  PAY_BUTTON,
  PAYMENT_METHOD_OPTION,
  PAYMENT_REFERENCE_FIELD,
  pay,
  publishListingWith,
  reservationPath,
  reservationRow,
} from "../support/sprint-3-reservas";

// US-021 · Pagar una reserva confirmada — https://trello.com/c/HoaIScMT

/** Una reserva del cliente sobre un anuncio nuevo del proveedor, en el estado pedido. */
async function reservationIn(
  provider: Actor,
  client: Actor,
  status: "pending" | "confirmed" | "rejected",
) {
  const listing = await publishListingWith(provider);
  const reservation = await client.requestReservation(listing.id);
  if (status !== "pending") await decide(provider, reservation.id, status);
  return { listing, reservation: { ...reservation, price: listing.price } };
}

test("US-021 · C1 · El cliente paga su reserva confirmada y queda pagada con referencia y fecha", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const { listing, reservation } = await reservationIn(provider, client, "confirmed");

  const page = await client.context.newPage();
  await page.goto("/cuenta");
  const row = await reservationRow(page, listing.title);
  await row.getByRole("button", { name: PAY_BUTTON }).click();

  // Pago simulado: método ficticio y confirmación explícita por el importe exacto.
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(euros(reservation.price * 100));
  await dialog.getByRole("radio", { name: PAYMENT_METHOD_OPTION }).check();
  await dialog.getByRole("button", { name: CONFIRM_PAYMENT_BUTTON }).click();
  await expect(row).toContainText(PAID_LABEL);

  const paid = (await myReservations(client)).get(reservation.id);
  const reference = paid?.[PAYMENT_REFERENCE_FIELD];
  const paidAt = paid?.[PAID_AT_FIELD];
  expect(reference, "referencia del pago").toEqual(expect.stringMatching(/\S/));
  expect(paidAt, "fecha del pago").toEqual(expect.any(String));
  // Guardada ahora mismo, y enseñada en hora de Madrid.
  expect(Math.abs(Date.parse(paidAt ?? "") - Date.now()), "pagada hace un momento").toBeLessThan(
    5 * 60_000,
  );
  await expect(row).toContainText(reference ?? "");
  await expect(row).toContainText(madridDate(paidAt ?? ""));
});

test("US-021 · C2 · Una reserva pagada se ve «Pagada», sin botón de pago, y no se puede pagar otra vez", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const { listing, reservation } = await reservationIn(provider, client, "confirmed");

  const first = await pay(client, reservation.id, reservation.price);
  expect(first.status(), "primer pago").toBe(200);
  const reference = (await myReservations(client)).get(reservation.id)?.[PAYMENT_REFERENCE_FIELD];
  expect(reference, "referencia del pago").toEqual(expect.stringMatching(/\S/));

  const page = await client.context.newPage();
  await page.goto("/cuenta");
  const row = await reservationRow(page, listing.title);
  await expect(row).toContainText(PAID_LABEL);
  await expect(row).toContainText(reference ?? "");
  await expect(row.getByRole("button", { name: PAY_BUTTON })).toHaveCount(0);

  const again = await pay(client, reservation.id, reservation.price);
  expect(again.status(), "repetir el pago").toBe(409);
  expect(await again.json()).toEqual({ error: ALREADY_PAID });
  const after = (await myReservations(client)).get(reservation.id);
  expect(after?.[PAYMENT_REFERENCE_FIELD], "la referencia no cambia").toBe(reference);
});

test("US-021 · C3 · No se paga una reserva pending, rejected ni cancelled", async ({ signUp }) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const pending = await reservationIn(provider, client, "pending");
  const rejected = await reservationIn(provider, client, "rejected");
  const cancelled = await reservationIn(provider, client, "pending");
  const confirmed = await reservationIn(provider, client, "confirmed");
  // Anular es US-026: es la única forma de tener una reserva cancelled.
  const cancelling = await cancel(client, cancelled.reservation.id);
  expect(cancelling.status(), "anular la reserva (US-026)").toBe(200);

  for (const [status, { reservation }] of Object.entries({ pending, rejected, cancelled })) {
    const attempt = await pay(client, reservation.id, reservation.price);
    expect(attempt.status(), `pagar una reserva ${status}`).toBe(409);
    expect(await attempt.json(), `pagar una reserva ${status}`).toEqual({
      error: INVALID_RESERVATION_STATUS,
    });
  }
  const unpaid = await myReservations(client);
  for (const { reservation } of [pending, rejected, cancelled]) {
    expect(unpaid.get(reservation.id)?.[PAID_AT_FIELD] ?? null, "sigue sin pagar").toBeNull();
  }

  const page = await client.context.newPage();
  await page.goto("/cuenta");
  for (const [status, { listing }] of Object.entries({ pending, rejected, cancelled })) {
    const row = await reservationRow(page, listing.title);
    await expect(row.getByRole("button", { name: PAY_BUTTON }), status).toHaveCount(0);
  }
  await expect(await reservationRow(page, cancelled.listing.title)).toContainText(CANCELLED_LABEL);
  // La confirmada sí lo ofrece: el botón existe y solo se oculta en los otros estados.
  const payable = await reservationRow(page, confirmed.listing.title);
  await expect(payable.getByRole("button", { name: PAY_BUTTON })).toBeVisible();
});

test("US-021 · C4 · Otro cliente o alguien sin sesión no consulta ni paga la reserva", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const owner = await signUp("client");
  const other = await signUp("client");
  const { reservation } = await reservationIn(provider, owner, "confirmed");

  const seenByOther = await other.get(reservationPath(reservation.id));
  expect(seenByOther.status(), "otro cliente consulta la reserva").toBe(403);
  const paidByOther = await pay(other, reservation.id, reservation.price);
  expect(paidByOther.status(), "otro cliente paga la reserva").toBe(403);

  const seenByVisitor = await visitor.get(reservationPath(reservation.id));
  expect(seenByVisitor.status(), "consultar sin sesión").toBe(401);
  const paidByVisitor = await pay(visitor, reservation.id, reservation.price);
  expect(paidByVisitor.status(), "pagar sin sesión").toBe(401);

  // El titular sí la consulta, sigue sin pagar y aún puede pagarla.
  const own = await owner.get(reservationPath(reservation.id));
  expect(own.status(), "el titular consulta su reserva").toBe(200);
  expect((await own.json())[PAID_AT_FIELD], "no se ha registrado ningún pago").toBeNull();
  const paid = await pay(owner, reservation.id, reservation.price);
  expect(paid.status(), "el titular paga").toBe(200);
});
