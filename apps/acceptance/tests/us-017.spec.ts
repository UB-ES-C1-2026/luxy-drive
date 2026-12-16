import {
  cardOf,
  expect,
  expectStatusIn,
  FAVORITE_NOT_FOUND,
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
// Contrato: support/sprint-3-catalogo.ts (issues #146 y #157).

test("US-017 · C1 · Al guardar en favoritos el corazón queda marcado y sigue así al recargar o volver a iniciar sesión", async ({
  signUp,
  returningClient,
}) => {
  const provider = await signUp("provider");
  const { client, logInAgain } = await returningClient();
  const listing = await provider.publishListing();
  expect(await favoriteIds(client), "aún sin favoritos").toEqual([]);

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

  await logInAgain();
  await page.reload();
  await expect(
    page.getByRole("button", { name: HEART_REMOVE }),
    "sigue guardado tras volver a iniciar sesión",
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

test("US-017 · C2 · En su cuenta ve sus favoritos con acceso al detalle, o un estado vacío claro", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  expect(await favoriteIds(client), "aún sin favoritos").toEqual([]);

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

test("US-017 · C3 · Al volver a pulsar el corazón desde el catálogo, el detalle o la cuenta desaparece de favoritos al momento", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const fromCatalog = await provider.publishListing();
  const fromDetail = await provider.publishListing();
  const fromAccount = await provider.publishListing();
  for (const listing of [fromCatalog, fromDetail, fromAccount]) {
    expectStatusIn(await client.post(favoritePath(listing.id)), SAVE_FAVORITE_STATUSES, "guardar");
  }
  expect(await favoriteIds(client), "tres favoritos guardados").toHaveLength(3);

  const page = await client.context.newPage();
  const removal = (experienceId: number) =>
    page.waitForResponse(
      (res) =>
        res.request().method() === "DELETE" &&
        new URL(res.url()).pathname === favoritePath(experienceId),
    );

  // Desde la tarjeta del catálogo.
  await page.goto("/experiencias");
  const card = cardOf(page, fromCatalog.title);
  const removedInCatalog = removal(fromCatalog.id);
  await card.getByRole("button", { name: HEART_REMOVE }).click();
  expectStatusIn(await removedInCatalog, REMOVE_FAVORITE_STATUSES, "quitar desde el catálogo");
  await expect(
    card.getByRole("button", { name: HEART_SAVE }),
    "corazón vacío al momento en el catálogo",
  ).toHaveAttribute("aria-pressed", "false");

  // Desde el detalle.
  await page.goto(`/experiencias/${fromDetail.id}`);
  const removedInDetail = removal(fromDetail.id);
  await page.getByRole("button", { name: HEART_REMOVE }).click();
  expectStatusIn(await removedInDetail, REMOVE_FAVORITE_STATUSES, "quitar desde el detalle");
  await expect(
    page.getByRole("button", { name: HEART_SAVE }),
    "corazón vacío al momento en el detalle",
  ).toHaveAttribute("aria-pressed", "false");

  // Desde su cuenta: sale de la lista sin recargar.
  await page.goto("/cuenta");
  const section = page.getByRole("region", { name: FAVORITES_SECTION });
  const item = section.getByRole("listitem").filter({ hasText: fromAccount.title });
  const removedInAccount = removal(fromAccount.id);
  await item.getByRole("button", { name: HEART_REMOVE }).click();
  expectStatusIn(await removedInAccount, REMOVE_FAVORITE_STATUSES, "quitar desde la cuenta");
  await expect(item, "desaparece de la lista al momento").toHaveCount(0);

  expect(await favoriteIds(client), "ya no queda ninguno en favoritos").toEqual([]);
});

test("US-017 · C4 · Sin sesión se invita a iniciar sesión y nunca se guardan favoritos sin cuenta ni de anuncios no publicados", async ({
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
    expect(await res.json(), `guardar una experiencia ${what}`).toEqual(FAVORITE_NOT_FOUND);
  }
  expect(await favoriteIds(client), "no se ha guardado nada").toEqual([]);

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${listing.id}`);
  await page.getByRole("button", { name: HEART_SAVE }).click();
  await expect(page, "invitado a iniciar sesión").toHaveURL(LOGIN_PATH);
});
