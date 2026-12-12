import { expect, test } from "../support/actors";
import {
  AVAILABLE_SEATS_FIELD,
  amountCents,
  BOOKING_MODE_FIELD,
  catalogCard,
  decide,
  euros,
  INSUFFICIENT_SEATS,
  INVALID_SEATS,
  inCatalog,
  myReservations,
  PER_SEAT_TEXT,
  PRIVATE,
  publishListingWith,
  publishShared,
  requestSeats,
  requestsFor,
  SEAT_PRICE_FIELD,
  SEATS_FIELD,
  SEATS_INPUT_LABEL,
  SHARED,
  seatPriceCents,
  seatsLeftText,
} from "../support/sprint-3-reservas";

// US-028 · Unirse a una experiencia abierta — https://trello.com/c/eaJNcowL

// 1000 € entre 3 plazas no sale exacto: cada plaza cuesta Math.ceil(100000 / 3) = 33334 céntimos.
const PRICE = 1000;
const PRICE_CENTS = PRICE * 100;

test("US-028 · C1 · El anuncio abierto por plazas muestra precio por plaza y plazas libres", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const shared = await publishShared(provider, { capacity: 3, price: PRICE });
  // Por defecto un anuncio sigue siendo privado (compatible con el Sprint 2).
  const normal = await publishListingWith(provider);

  const own = await provider.get(`/api/provider/experiences/${shared.id}`);
  expect(own.status(), "consultar el anuncio propio").toBe(200);
  expect((await own.json())[BOOKING_MODE_FIELD], "modalidad guardada").toBe(SHARED);
  const defaults = await provider.get(`/api/provider/experiences/${normal.id}`);
  expect((await defaults.json())[BOOKING_MODE_FIELD], "modalidad por defecto").toBe(PRIVATE);

  const seatPrice = seatPriceCents(PRICE_CENTS, 3) / 100;
  const listed = await inCatalog(visitor, shared.id);
  expect(listed?.[SEAT_PRICE_FIELD], "precio por plaza en el catálogo").toBe(seatPrice);
  expect(listed?.[AVAILABLE_SEATS_FIELD], "plazas libres en el catálogo").toBe(3);
  const detail = await visitor.get(`/api/experiences/${shared.id}`);
  expect(detail.status(), "consultar el detalle").toBe(200);
  const body = await detail.json();
  expect(body[BOOKING_MODE_FIELD], "modalidad en el detalle").toBe(SHARED);
  expect(body[SEAT_PRICE_FIELD], "precio por plaza en el detalle").toBe(seatPrice);
  expect(body[AVAILABLE_SEATS_FIELD], "plazas libres en el detalle").toBe(3);

  // Lo que ve la persona en el catálogo y en el detalle.
  const page = await visitor.context.newPage();
  await page.goto("/experiencias?location=Palma");
  const card = catalogCard(page, shared.title);
  await expect(card).toContainText(`${euros(seatPriceCents(PRICE_CENTS, 3))} ${PER_SEAT_TEXT}`);
  await expect(card).toContainText(seatsLeftText(3));

  await page.goto(`/experiencias/${shared.id}`);
  const main = page.getByRole("main");
  await expect(main).toContainText(`${euros(seatPriceCents(PRICE_CENTS, 3))} ${PER_SEAT_TEXT}`);
  await expect(main).toContainText(seatsLeftText(3));
});

test("US-028 · C2 · El cliente solicita varias plazas y paga solo su parte", async ({ signUp }) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const shared = await publishShared(provider, { capacity: 3, price: PRICE });

  const page = await client.context.newPage();
  await page.goto(`/experiencias/${shared.id}`);
  await page.getByRole("spinbutton", { name: SEATS_INPUT_LABEL }).fill("2");
  await page.getByRole("button", { name: "Solicitar reserva" }).click();
  await expect(page.getByText("Solicitud pendiente")).toBeVisible();

  const mine = [...(await myReservations(client)).values()].filter(
    (r) => r.experienceId === shared.id,
  );
  expect(mine, "una sola solicitud de esa experiencia").toHaveLength(1);
  expect(mine[0]?.[SEATS_FIELD], "plazas de la solicitud").toBe(2);
  expect(mine[0]?.price, "importe proporcional (2 plazas)").toBe(
    amountCents(PRICE_CENTS, 3, 2) / 100,
  );
  expect(mine[0]?.status).toBe("pending");
});

test("US-028 · C3 · Al confirmar se descuentan plazas, se rechaza lo que no cabe y sin plazas sale del catálogo", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const shared = await publishShared(provider, { capacity: 4, price: PRICE });
  const two = await requestSeats(await signUp("client"), shared.id, 2);
  const three = await requestSeats(await signUp("client"), shared.id, 3);

  await decide(provider, two.id, "confirmed");

  const seats = await visitor.get(`/api/experiences/${shared.id}`);
  expect(seats.status(), "sigue disponible con plazas libres").toBe(200);
  expect((await seats.json())[AVAILABLE_SEATS_FIELD], "plazas libres tras confirmar 2").toBe(2);
  expect((await inCatalog(visitor, shared.id))?.[AVAILABLE_SEATS_FIELD]).toBe(2);

  const statuses = new Map(
    (await requestsFor(provider, shared.id)).map((request) => [request.id, request.status]),
  );
  expect(statuses.get(two.id), "la de 2 plazas").toBe("confirmed");
  expect(statuses.get(three.id), "la de 3 plazas ya no cabe").toBe("rejected");

  // Las 2 plazas restantes se confirman: la experiencia se agota.
  const last = await requestSeats(await signUp("client"), shared.id, 2);
  await decide(provider, last.id, "confirmed");
  expect(await inCatalog(visitor, shared.id), "sin plazas sale del catálogo").toBeUndefined();
  const gone = await visitor.get(`/api/experiences/${shared.id}`);
  expect(gone.status(), "detalle de una experiencia agotada").toBe(410);
});

test("US-028 · C4 · No se crea la solicitud con más plazas de las libres, 0 o un valor no entero", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const shared = await publishShared(provider, { capacity: 4, price: PRICE });

  const tooMany = await client.post("/api/reservations", {
    experienceId: shared.id,
    [SEATS_FIELD]: 5,
  });
  expect(tooMany.status(), "5 plazas de 4 libres").toBe(409);
  expect(await tooMany.json()).toEqual({ error: INSUFFICIENT_SEATS });

  for (const seats of [0, 1.5]) {
    const invalid = await client.post("/api/reservations", {
      experienceId: shared.id,
      [SEATS_FIELD]: seats,
    });
    expect(invalid.status(), `${seats} plazas`).toBe(400);
    expect(await invalid.json(), `${seats} plazas`).toEqual({ error: INVALID_SEATS });
  }

  expect(await requestsFor(provider, shared.id), "no se ha creado ninguna solicitud").toEqual([]);

  // Con todas las plazas libres sí se puede.
  const all = await requestSeats(client, shared.id, 4);
  expect(all[SEATS_FIELD]).toBe(4);
});
