import {
  cardOf,
  expect,
  expectStatusIn,
  FAVORITES_EMPTY,
  FAVORITES_PATH,
  FAVORITES_SECTION,
  favoriteIds,
  favoritePath,
  HEART_REMOVE,
  HEART_SAVE,
  heartFill,
  LOGIN_PATH,
  PRIMARY_RGB,
  REMOVE_FAVORITE_STATUSES,
  SAVE_FAVORITE_STATUSES,
  test,
} from "../support/sprint-3-catalogo";

// US-017 · Guardar un anuncio para más tarde — https://trello.com/c/BUP2srBL
// Contrato supuesto (rutas de la API, etiquetas del corazón, estado vacío): support/sprint-3-catalogo.ts.

test("US-017 · C1 · Al pulsar el corazón se guarda, se rellena en primario y persiste al recargar", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const listing = await provider.publishListing();

  const page = await client.context.newPage();
  await page.goto(`/experiencias/${listing.id}`);
  const heartInDetail = page.getByRole("button", { name: HEART_SAVE });
  await expect(heartInDetail, "corazón sin guardar en el detalle").toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await heartInDetail.click();

  const saved = page.getByRole("button", { name: HEART_REMOVE });
  await expect(saved, "corazón marcado como guardado").toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => heartFill(saved), { message: "relleno en primario" }).toBe(PRIMARY_RGB);
  expect(await favoriteIds(client), "guardado en sus favoritos").toContain(listing.id);

  await page.reload();
  await expect(
    page.getByRole("button", { name: HEART_REMOVE }),
    "sigue guardado tras recargar",
  ).toHaveAttribute("aria-pressed", "true");

  // El mismo estado se ve en la tarjeta del catálogo.
  await page.goto("/experiencias");
  const heart = cardOf(page, listing.title).getByRole("button", { name: HEART_REMOVE });
  await expect(heart, "guardado en la tarjeta del catálogo").toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => heartFill(heart), { message: "relleno en primario" }).toBe(PRIMARY_RGB);
});

test("US-017 · C2 · En /cuenta ve sus favoritos con enlace al detalle, o un estado vacío", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const page = await client.context.newPage();

  await page.goto("/cuenta");
  const section = page.getByRole("region", { name: FAVORITES_SECTION });
  await expect(section.getByText(FAVORITES_EMPTY), "estado vacío sin favoritos").toBeVisible();

  const listing = await provider.publishListing();
  expectStatusIn(await client.post(favoritePath(listing.id)), SAVE_FAVORITE_STATUSES, "guardar");

  await page.reload();
  const link = section.getByRole("link", { name: listing.title });
  await expect(link, "favorito con enlace al detalle").toHaveAttribute(
    "href",
    `/experiencias/${listing.id}`,
  );
  await expect(section.getByText(FAVORITES_EMPTY), "sin estado vacío").toHaveCount(0);
});

test("US-017 · C3 · Al pulsar el corazón de una guardada se quita al momento y la API responde 200/204", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const fromDetail = await provider.publishListing();
  const fromApi = await provider.publishListing();
  for (const listing of [fromDetail, fromApi]) {
    expectStatusIn(await client.post(favoritePath(listing.id)), SAVE_FAVORITE_STATUSES, "guardar");
  }

  // Desde el detalle: el corazón se vacía y la API recibe el DELETE.
  const page = await client.context.newPage();
  await page.goto(`/experiencias/${fromDetail.id}`);
  const removal = page.waitForResponse(
    (res) =>
      res.request().method() === "DELETE" &&
      new URL(res.url()).pathname === favoritePath(fromDetail.id),
  );
  await page.getByRole("button", { name: HEART_REMOVE }).click();
  expectStatusIn(await removal, REMOVE_FAVORITE_STATUSES, "quitar desde el detalle");
  await expect(
    page.getByRole("button", { name: HEART_SAVE }),
    "corazón vacío al momento",
  ).toHaveAttribute("aria-pressed", "false");

  // Por la API.
  expectStatusIn(
    await client.delete(favoritePath(fromApi.id)),
    REMOVE_FAVORITE_STATUSES,
    "quitar por la API",
  );

  const ids = await favoriteIds(client);
  expect(ids, "ya no está en favoritos").not.toContain(fromDetail.id);
  expect(ids, "ya no está en favoritos").not.toContain(fromApi.id);
});

test("US-017 · C4 · Sin sesión: 401 y a /acceso; experiencia inexistente o borrador: 404", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const listing = await provider.publishListing();
  const draft = await provider.createDraft();

  expect((await visitor.get(FAVORITES_PATH)).status(), "listar sin sesión").toBe(401);
  expect((await visitor.post(favoritePath(listing.id))).status(), "guardar sin sesión").toBe(401);
  expect((await visitor.delete(favoritePath(listing.id))).status(), "quitar sin sesión").toBe(401);

  for (const [what, id] of [
    ["inexistente", 999_999_999],
    ["borrador", draft.id],
  ] as const) {
    const res = await client.post(favoritePath(id));
    expect(res.status(), `guardar una experiencia ${what}`).toBe(404);
    expect(await res.json(), `guardar una experiencia ${what}`).toEqual({ error: "not_found" });
  }
  expect(await favoriteIds(client), "no se ha guardado nada").toEqual([]);

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${listing.id}`);
  await page.getByRole("button", { name: HEART_SAVE }).click();
  await expect(page, "redirigido a iniciar sesión").toHaveURL(LOGIN_PATH);
});
