import { expect, test } from "../support/actors";
import {
  expectNoHorizontalScroll,
  MOBILE,
  NOT_AVAILABLE_TITLE,
} from "../support/sprint-3-catalogo";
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
  NOT_AVAILABLE,
  PER_SEAT_TEXT,
  PRIVATE,
  publishListingWith,
  publishShared,
  requestSeats,
  requestsFor,
  SEAT_PRICE_FIELD,
  SEATS_ERROR,
  SEATS_FIELD,
  SEATS_INPUT_LABEL,
  SHARED,
  SHARED_BADGE_TEXT,
  seatPriceCents,
  seatsLeftText,
} from "../support/sprint-3-reservas";

// US-028 · Unirse a una experiencia abierta — https://trello.com/c/eaJNcowL
// Contrato: support/sprint-3-reservas.ts (issues #137 y #154).

// 1000 € entre 3 plazas no sale exacto: cada plaza cuesta Math.ceil(100000 / 3) = 33334 céntimos.
const PRICE = 1000;
const PRICE_CENTS = PRICE * 100;

test("US-028 · C1 · Al crear o editar un anuncio como abierto por plazas se ve compartido, con plazas libres y precio por plaza", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  // Al crearlo.
  const created = await publishShared(provider, { capacity: 3, price: PRICE });
  // Al editarlo: un anuncio sigue siendo privado por defecto (compatible con el Sprint 2).
  const edited = await publishListingWith(provider, { capacity: 3, price: PRICE });
  const before = await provider.get(`/api/provider/experiences/${edited.id}`);
  expect(before.status(), "consultar el anuncio propio").toBe(200);
  expect((await before.json())[BOOKING_MODE_FIELD], "modalidad por defecto").toBe(PRIVATE);
  const patched = await provider.patch(`/api/provider/experiences/${edited.id}`, {
    [BOOKING_MODE_FIELD]: SHARED,
  });
  expect(patched.status(), "editar la modalidad").toBe(200);

  const seatPrice = seatPriceCents(PRICE_CENTS, 3);
  for (const [how, listing] of [
    ["creado", created],
    ["editado", edited],
  ] as const) {
    const own = await provider.get(`/api/provider/experiences/${listing.id}`);
    expect((await own.json())[BOOKING_MODE_FIELD], `${how}: modalidad guardada`).toBe(SHARED);

    const listed = await inCatalog(visitor, listing.id);
    expect(listed?.[BOOKING_MODE_FIELD], `${how}: compartida en el catálogo`).toBe(SHARED);
    expect(listed?.[SEAT_PRICE_FIELD], `${how}: precio por plaza en el catálogo`).toBe(
      seatPrice / 100,
    );
    expect(listed?.[AVAILABLE_SEATS_FIELD], `${how}: plazas libres en el catálogo`).toBe(3);
    const detail = await visitor.get(`/api/experiences/${listing.id}`);
    expect(detail.status(), `${how}: consultar el detalle`).toBe(200);
    const body = await detail.json();
    expect(body[BOOKING_MODE_FIELD], `${how}: compartida en el detalle`).toBe(SHARED);
    expect(body[SEAT_PRICE_FIELD], `${how}: precio por plaza en el detalle`).toBe(seatPrice / 100);
    expect(body[AVAILABLE_SEATS_FIELD], `${how}: plazas libres en el detalle`).toBe(3);
  }

  // Lo que ve la persona en el catálogo y en el detalle.
  const page = await visitor.context.newPage();
  for (const listing of [created, edited]) {
    await page.goto("/experiencias?location=Palma");
    const card = catalogCard(page, listing.title);
    await expect(card, "distintivo en la tarjeta").toContainText(SHARED_BADGE_TEXT);
    await expect(card).toContainText(`${euros(seatPrice)} ${PER_SEAT_TEXT}`);
    await expect(card).toContainText(seatsLeftText(3));

    await page.goto(`/experiencias/${listing.id}`);
    const main = page.getByRole("main");
    await expect(main, "distintivo en el detalle").toContainText(SHARED_BADGE_TEXT);
    await expect(main).toContainText(`${euros(seatPrice)} ${PER_SEAT_TEXT}`);
    await expect(main).toContainText(seatsLeftText(3));
  }
});

test("US-028 · C2 · El cliente solicita varias plazas y la solicitud indica plazas e importe proporcional", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const shared = await publishShared(provider, { capacity: 3, price: PRICE });
  const total = amountCents(PRICE_CENTS, 3, 2);

  // La API ofrece las plazas libres antes de pedir.
  const detail = await client.get(`/api/experiences/${shared.id}`);
  expect(detail.status(), "consultar el detalle").toBe(200);
  expect((await detail.json())[AVAILABLE_SEATS_FIELD], "plazas libres").toBe(3);

  const page = await client.context.newPage();
  await page.goto(`/experiencias/${shared.id}`);
  await page.getByRole("spinbutton", { name: SEATS_INPUT_LABEL }).fill("2");
  // ISSUE #154: el cliente ve el total calculado antes de solicitar.
  await expect(page.getByRole("main"), "total de 2 plazas").toContainText(euros(total));
  await page.getByRole("button", { name: "Solicitar reserva" }).click();
  await expect(page.getByText("Solicitud pendiente")).toBeVisible();

  const mine = [...(await myReservations(client)).values()].filter(
    (r) => r.experienceId === shared.id,
  );
  expect(mine, "una sola solicitud de esa experiencia").toHaveLength(1);
  expect(mine[0]?.[SEATS_FIELD], "plazas de la solicitud").toBe(2);
  expect(mine[0]?.price, "importe proporcional total (2 plazas)").toBe(total / 100);
  expect(mine[0]?.status).toBe("pending");
});

test("US-028 · C3 · Al confirmar 2 de 4 plazas quedan 2 libres y la solicitud de 3 pasa a rechazada", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const shared = await publishShared(provider, { capacity: 4, price: PRICE });
  const two = await requestSeats(await signUp("client"), shared.id, 2);
  const three = await requestSeats(await signUp("client"), shared.id, 3);

  await decide(provider, two.id, "confirmed");

  const detail = await visitor.get(`/api/experiences/${shared.id}`);
  expect(detail.status(), "sigue disponible con plazas libres").toBe(200);
  expect((await detail.json())[AVAILABLE_SEATS_FIELD], "plazas libres tras confirmar 2").toBe(2);
  expect((await inCatalog(visitor, shared.id))?.[AVAILABLE_SEATS_FIELD], "en el catálogo").toBe(2);

  const statuses = new Map(
    (await requestsFor(provider, shared.id)).map((request) => [request.id, request.status]),
  );
  expect(statuses.get(two.id), "la de 2 plazas").toBe("confirmed");
  expect(statuses.get(three.id), "la de 3 plazas ya no cabe").toBe("rejected");
});

test("US-028 · C4 · Sin plazas libres la experiencia deja de estar disponible y no admite solicitudes", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const shared = await publishShared(provider, { capacity: 3, price: PRICE });

  // Tras la primera confirmación quedan plazas: sigue disponible.
  const one = await requestSeats(await signUp("client"), shared.id, 1);
  await decide(provider, one.id, "confirmed");
  const open = await visitor.get(`/api/experiences/${shared.id}`);
  expect(open.status(), "con plazas libres sigue disponible").toBe(200);
  expect((await open.json())[AVAILABLE_SEATS_FIELD], "plazas libres tras confirmar 1").toBe(2);

  // Las 2 restantes se confirman: llega a cero.
  const two = await requestSeats(await signUp("client"), shared.id, 2);
  await decide(provider, two.id, "confirmed");

  expect(await inCatalog(visitor, shared.id), "sin plazas sale del catálogo").toBeUndefined();
  const gone = await visitor.get(`/api/experiences/${shared.id}`);
  expect(gone.status(), "detalle de una experiencia agotada").toBe(410);
  const late = await (await signUp("client")).post("/api/reservations", {
    experienceId: shared.id,
    [SEATS_FIELD]: 1,
  });
  expect(late.status(), "solicitar una plaza de una experiencia agotada").toBe(410);
  expect(await late.json()).toEqual({ error: NOT_AVAILABLE });
  expect(await requestsFor(provider, shared.id), "ninguna solicitud nueva").toHaveLength(2);

  // Quien abre el enlace del anuncio ve que ya no está disponible y no puede solicitarlo.
  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${shared.id}`);
  await expect(page.getByText(NOT_AVAILABLE_TITLE), "aviso de no disponible").toBeVisible();
  await expect(page.getByRole("button", { name: "Solicitar reserva" })).toHaveCount(0);
});

test("US-028 · C5 · Cero, un valor no válido o más plazas de las libres se rechazan con un mensaje, también a 375 px", async ({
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
  for (const seats of [0, 1.5, "dos"]) {
    const invalid = await client.post("/api/reservations", {
      experienceId: shared.id,
      [SEATS_FIELD]: seats,
    });
    expect(invalid.status(), `${seats} plazas`).toBe(400);
    expect(await invalid.json(), `${seats} plazas`).toEqual({ error: INVALID_SEATS });
  }
  expect(await requestsFor(provider, shared.id), "no se ha creado ninguna solicitud").toEqual([]);
  const detail = await client.get(`/api/experiences/${shared.id}`);
  expect((await detail.json())[AVAILABLE_SEATS_FIELD], "no se reserva ninguna plaza").toBe(4);

  // En escritorio y a 375 px el formulario explica el rechazo junto al selector de plazas.
  for (const viewport of ["escritorio", "móvil"] as const) {
    const page = await client.context.newPage();
    if (viewport === "móvil") await page.setViewportSize(MOBILE);
    await page.goto(`/experiencias/${shared.id}`);
    const seats = page.getByRole("spinbutton", { name: SEATS_INPUT_LABEL });
    for (const value of ["0", "5"]) {
      await seats.fill(value);
      await page.getByRole("button", { name: "Solicitar reserva" }).click();
      await expect(seats, `${viewport}, ${value} plazas: campo con error`).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await expect(seats, `${viewport}, ${value} plazas: mensaje`).toHaveAccessibleDescription(
        SEATS_ERROR,
      );
    }
    await expect(page.getByText("Solicitud pendiente"), `${viewport}: sin solicitud`).toHaveCount(
      0,
    );
    await expectNoHorizontalScroll(page, `detalle en ${viewport}`);
    await page.close();
  }
  expect(await requestsFor(provider, shared.id), "sigue sin solicitudes").toEqual([]);

  // Con todas las plazas libres sí se puede.
  const all = await requestSeats(client, shared.id, 4);
  expect(all[SEATS_FIELD]).toBe(4);
});
