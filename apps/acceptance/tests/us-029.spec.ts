import {
  expect,
  expectNoHorizontalScroll,
  isolatedServiceAt,
  MAX_SUGGESTIONS,
  MOBILE,
  NOT_AVAILABLE_TITLE,
  SUGGESTIONS_SECTION,
  suggestionIds,
  suggestionsPath,
  test,
} from "../support/sprint-3-catalogo";

// US-029 · Ver experiencias sugeridas — https://trello.com/c/Kw7IgPt7
// Contrato: support/sprint-3-catalogo.ts (issues #150 y #159).

test("US-029 · C1 · El detalle muestra «También te puede interesar» con hasta 3 experiencias disponibles distintas a la actual", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  // Tres experiencias más de la misma categoría y fecha: las sugerencias son estas.
  const serviceAt = isolatedServiceAt();
  const current = await provider.publishListing({ serviceAt });
  for (let i = 0; i < MAX_SUGGESTIONS; i++) await provider.publishListing({ serviceAt });

  const ids = await suggestionIds(visitor, current.id);
  expect(ids.length, "hay sugerencias").toBeGreaterThan(0);
  expect(ids.length, `como mucho ${MAX_SUGGESTIONS}`).toBeLessThanOrEqual(MAX_SUGGESTIONS);
  expect(ids, "sin la experiencia actual").not.toContain(current.id);
  const available = await visitor.catalogIds();
  for (const id of ids) expect(available, `la sugerencia ${id} está disponible`).toContain(id);

  const page = await visitor.context.newPage();
  const section = page.getByRole("region", { name: SUGGESTIONS_SECTION });
  const cards = section.getByRole("article");
  await page.goto(`/experiencias/${current.id}`);
  await expect(cards, "una tarjeta por sugerencia").toHaveCount(ids.length);
  for (const id of ids) {
    await expect(
      section.locator(`a[href="/experiencias/${id}"]`),
      `tarjeta de la sugerencia ${id}`,
    ).toHaveCount(1);
  }
  await expect(cards.filter({ hasText: current.title }), "sin la experiencia actual").toHaveCount(
    0,
  );
});

// «Caducada» no se puede preparar desde fuera sin esperar: la API rechaza anuncios con fecha de
// servicio pasada (400 service_at_in_past). Se cubren «retirada» y «reservada».
test("US-029 · C2 · Desde una experiencia retirada o reservada se ve el aviso y se llega a las sugerencias disponibles", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const serviceAt = isolatedServiceAt();
  const withdrawn = await provider.publishListing({ serviceAt });
  const reserved = await provider.publishListing({ serviceAt });
  for (let i = 0; i < MAX_SUGGESTIONS; i++) await provider.publishListing({ serviceAt });

  const withdrawing = await provider.post(`/api/provider/experiences/${withdrawn.id}/withdraw`);
  expect(withdrawing.status(), "retirar el anuncio").toBe(200);
  const reservation = await client.requestReservation(reserved.id);
  const confirming = await provider.patch(`/api/provider/reservations/${reservation.id}`, {
    status: "confirmed",
  });
  expect(confirming.status(), "confirmar la reserva").toBe(200);

  const available = await visitor.catalogIds();
  const suggestions = new Map<number, number[]>();
  for (const [why, gone] of [
    ["retirada", withdrawn],
    ["reservada", reserved],
  ] as const) {
    expect((await visitor.get(`/api/experiences/${gone.id}`)).status(), `${why}: 410`).toBe(410);
    const ids = await suggestionIds(visitor, gone.id);
    expect(ids.length, `${why}: hay sugerencias`).toBeGreaterThan(0);
    expect(ids.length, `${why}: como mucho ${MAX_SUGGESTIONS}`).toBeLessThanOrEqual(
      MAX_SUGGESTIONS,
    );
    expect(ids, `${why}: sin la experiencia no disponible`).not.toContain(gone.id);
    for (const id of ids) expect(available, `${why}: ${id} está disponible`).toContain(id);
    suggestions.set(gone.id, ids);
  }

  const page = await visitor.context.newPage();
  for (const gone of [withdrawn, reserved]) {
    const [first] = suggestions.get(gone.id) ?? [];
    await page.goto(`/experiencias/${gone.id}`);
    await expect(page.getByText(NOT_AVAILABLE_TITLE), "aviso de no disponible").toBeVisible();
    const section = page.getByRole("region", { name: SUGGESTIONS_SECTION });
    await section.locator(`a[href="/experiencias/${first}"]`).click();
    await expect(page, "navega a la sugerencia").toHaveURL(new RegExp(`/experiencias/${first}$`));
  }
});

// Límite del entorno: dev es compartido y siempre tiene catálogo, así que no se puede dejar sin
// otras experiencias disponibles. El test comprueba de verdad que la API de sugerencias existe y
// responde una lista, y simula en la red del navegador la respuesta vacía (lo que devolvería sin
// otras experiencias) para comprobar la pantalla. Que la API devuelva [] en ese caso lo cubren
// los tests de apps/api/test. Si el equipo incluye las sugerencias en otra respuesta, cambia la
// ruta en support/sprint-3-catalogo.ts.
test("US-029 · C3 · Sin otras experiencias disponibles la sección de sugerencias no se muestra, sin huecos ni errores", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const current = await provider.publishListing();
  const ids = await suggestionIds(visitor, current.id);
  expect(ids, "sin la experiencia actual").not.toContain(current.id);

  const page = await visitor.context.newPage();
  const path = suggestionsPath(current.id);
  await page.route(`**${path}`, (route) => route.fulfill({ json: [] }));
  const asked = page.waitForRequest((req) => new URL(req.url()).pathname === path);

  await page.goto(`/experiencias/${current.id}`);
  await asked;
  await expect(page.getByRole("heading", { level: 1 }), "el detalle carga").toHaveText(
    current.title,
  );
  await expect(page.getByText(SUGGESTIONS_SECTION), "sin sección de sugerencias").toHaveCount(0);
  await expect(
    page.getByRole("region", { name: SUGGESTIONS_SECTION }),
    "sin hueco vacío",
  ).toHaveCount(0);
  await expect(page.getByRole("alert"), "sin errores").toHaveCount(0);
});

test("US-029 · C4 · A 375 px las tarjetas sugeridas caben sin scroll horizontal y llevan a su detalle", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const serviceAt = isolatedServiceAt();
  const current = await provider.publishListing({ serviceAt });
  for (let i = 0; i < MAX_SUGGESTIONS; i++) await provider.publishListing({ serviceAt });

  const ids = await suggestionIds(visitor, current.id);
  expect(ids.length, "hay sugerencias").toBeGreaterThan(0);
  const [first] = ids;
  const target = await visitor.get(`/api/experiences/${first}`);
  expect(target.status(), "la sugerencia está disponible").toBe(200);
  const { title } = (await target.json()) as { title: string };

  const page = await visitor.context.newPage();
  await page.setViewportSize(MOBILE);
  await page.goto(`/experiencias/${current.id}`);
  const section = page.getByRole("region", { name: SUGGESTIONS_SECTION });
  const cards = section.getByRole("article");
  await expect(cards, "una tarjeta por sugerencia").toHaveCount(ids.length);
  await expectNoHorizontalScroll(page, "detalle con sugerencias");
  for (const card of await cards.all()) {
    const box = await card.boundingBox();
    expect(box, "la tarjeta se ve").not.toBeNull();
    if (box)
      expect(box.x + box.width, "la tarjeta cabe en 375 px").toBeLessThanOrEqual(MOBILE.width);
  }

  await section.locator(`a[href="/experiencias/${first}"]`).click();
  await expect(page, "navega al detalle de la sugerencia").toHaveURL(
    new RegExp(`/experiencias/${first}$`),
  );
  await expect(page.getByRole("heading", { level: 1 }), "detalle correspondiente").toHaveText(
    title,
  );
});
