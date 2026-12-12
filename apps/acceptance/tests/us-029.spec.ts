import {
  CATALOG_LINK,
  expect,
  expectNoHorizontalScroll,
  MAX_SUGGESTIONS,
  MOBILE,
  NOT_AVAILABLE_TITLE,
  SUGGESTIONS_SECTION,
  suggestionIds,
  suggestionsPath,
  test,
} from "../support/sprint-3-catalogo";

// US-029 · Ver experiencias sugeridas — https://trello.com/c/Kw7IgPt7
// Contrato supuesto (ruta y forma de las sugerencias): support/sprint-3-catalogo.ts.

test("US-029 · C1 · El detalle muestra hasta 3 sugerencias disponibles sin la experiencia actual", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  // Otras experiencias de la misma categoría: siempre hay algo que sugerir.
  const current = await provider.publishListing();
  await provider.publishListing();
  await provider.publishListing();

  const ids = await suggestionIds(visitor, current.id);
  expect(ids.length, "hay sugerencias").toBeGreaterThan(0);
  expect(ids.length, `como mucho ${MAX_SUGGESTIONS}`).toBeLessThanOrEqual(MAX_SUGGESTIONS);
  expect(ids, "sin la experiencia actual").not.toContain(current.id);
  const available = await visitor.catalogIds();
  for (const id of ids) expect(available, `la sugerencia ${id} está disponible`).toContain(id);

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${current.id}`);
  const section = page.getByRole("region", { name: SUGGESTIONS_SECTION });
  const cards = section.getByRole("article");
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

test("US-029 · C2 · Desde una experiencia no disponible se llega a las sugerencias o al catálogo", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const gone = await provider.publishListing();
  await provider.publishListing();
  const withdrawn = await provider.post(`/api/provider/experiences/${gone.id}/withdraw`);
  expect(withdrawn.status(), "retirar el anuncio").toBe(200);
  expect((await visitor.get(`/api/experiences/${gone.id}`)).status(), "no disponible").toBe(410);

  const ids = await suggestionIds(visitor, gone.id);
  expect(ids.length, "hay sugerencias para la experiencia no disponible").toBeGreaterThan(0);
  expect(ids.length, `como mucho ${MAX_SUGGESTIONS}`).toBeLessThanOrEqual(MAX_SUGGESTIONS);
  expect(ids, "sin la experiencia no disponible").not.toContain(gone.id);

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${gone.id}`);
  await expect(page.getByText(NOT_AVAILABLE_TITLE), "pantalla de no disponible").toBeVisible();
  const section = page.getByRole("region", { name: SUGGESTIONS_SECTION });
  const [first] = ids;
  await section.locator(`a[href="/experiencias/${first}"]`).click();
  await expect(page, "navega a la sugerencia").toHaveURL(new RegExp(`/experiencias/${first}$`));

  await page.goBack();
  await page.getByRole("link", { name: CATALOG_LINK }).click();
  await expect(page, "vuelve al catálogo").toHaveURL(/\/experiencias$/);
});

// Límite del entorno: dev es compartido y siempre tiene catálogo, así que no se puede dejar sin
// otras experiencias disponibles. El test comprueba de verdad que la API de sugerencias existe y
// responde una lista, y simula en la red del navegador la respuesta vacía (lo que devolvería sin
// otras experiencias) para comprobar la pantalla. Que la API devuelva [] en ese caso lo cubren
// los tests de apps/api/test. Si el equipo incluye las sugerencias en otra respuesta, cambia la
// ruta en support/sprint-3-catalogo.ts.
test("US-029 · C3 · Sin otras experiencias disponibles la sección no se muestra y el layout en 375 px sigue limpio", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const current = await provider.publishListing();
  const ids = await suggestionIds(visitor, current.id);
  expect(ids, "sin la experiencia actual").not.toContain(current.id);

  const page = await visitor.context.newPage();
  await page.setViewportSize(MOBILE);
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
  await expectNoHorizontalScroll(page, "detalle sin sugerencias");
});
