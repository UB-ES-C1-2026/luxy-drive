import type { Actor } from "../support/actors";
import {
  BROKEN_IMAGE_URL,
  CARD_ASPECT,
  cardOf,
  categoryFallbackImage,
  DETAIL_ASPECT,
  expect,
  expectAspect,
  expectImageLoaded,
  expectNoHorizontalScroll,
  IMAGE_STEP_LABEL,
  IMAGE_URL_ERROR,
  IMAGE_URL_FIELD,
  INVALID_IMAGE_URL,
  isDescriptiveAlt,
  launchOffer,
  MOBILE,
  publishListingWith,
  QA_CATEGORY,
  realImageUrl,
  test,
} from "../support/sprint-3-catalogo";

// US-015 · Mostrar imágenes de la experiencia — https://trello.com/c/Bfgprfev
// Contrato: support/sprint-3-catalogo.ts (issues #143 y #144).

type WithImage = { id: number; title: string } & Record<string, unknown>;

/** El anuncio propio sigue sin imagen: el cambio rechazado no se ha guardado. */
async function expectImageNotSaved(provider: Actor, listingId: number, when: string) {
  const own = await provider.get(`/api/provider/experiences/${listingId}`);
  expect(own.status(), "consultar el anuncio propio").toBe(200);
  expect(await own.json(), `sin imagen guardada ${when}`).toHaveProperty(IMAGE_URL_FIELD, null);
}

test("US-015 · C1 · La imagen segura indicada al crear o editar se ve en el catálogo, las ofertas y el detalle", async ({
  signUp,
  visitor,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Falta baseURL en playwright.config.ts");
  const image = realImageUrl(baseURL);
  const provider = await signUp("provider");
  const listing = await publishListingWith(provider, { [IMAGE_URL_FIELD]: image });
  await launchOffer(provider, listing.id);

  // La imagen queda asociada al anuncio: la devuelven el detalle, el catálogo y las ofertas.
  const detail = await visitor.get(`/api/experiences/${listing.id}`);
  expect(detail.status(), "consultar el detalle").toBe(200);
  expect(await detail.json(), "detalle con la imagen").toHaveProperty(IMAGE_URL_FIELD, image);
  const catalog = (await (await visitor.get("/api/experiences")).json()) as WithImage[];
  expect(catalog.find((e) => e.id === listing.id)?.[IMAGE_URL_FIELD], "catálogo").toBe(image);
  const offers = (await (await visitor.get("/api/offers")).json()) as WithImage[];
  expect(offers.find((e) => e.id === listing.id)?.[IMAGE_URL_FIELD], "ofertas").toBe(image);

  // Y se ve en las tres pantallas.
  const page = await visitor.context.newPage();
  for (const path of ["/experiencias", "/ofertas"]) {
    await page.goto(path);
    await expect(
      cardOf(page, listing.title).getByRole("img"),
      `tarjeta en ${path}`,
    ).toHaveAttribute("src", image);
  }
  await page.goto(`/experiencias/${listing.id}`);
  const photo = page.getByRole("main").getByRole("img").first();
  await expect(photo, "foto del detalle").toHaveAttribute("src", image);
  await expectImageLoaded(photo, "detalle");

  // Al editar el anuncio, la imagen nueva sustituye a la anterior.
  const other = `${image}?v=2`;
  const edited = await provider.patch(`/api/provider/experiences/${listing.id}`, {
    [IMAGE_URL_FIELD]: other,
  });
  expect(edited.status(), "editar la imagen").toBe(200);
  const after = await visitor.get(`/api/experiences/${listing.id}`);
  expect(await after.json(), "detalle con la imagen editada").toHaveProperty(
    IMAGE_URL_FIELD,
    other,
  );
});

test("US-015 · C2 · Sin imagen propia o si no carga, se ve la de su categoría sin iconos rotos ni saltos", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const withoutImage = await publishListingWith(provider);
  const broken = await publishListingWith(provider, { [IMAGE_URL_FIELD]: BROKEN_IMAGE_URL });

  // Solo con la funcionalidad: la API distingue "sin imagen" (null) de "con imagen".
  const res = await visitor.get(`/api/experiences/${withoutImage.id}`);
  expect(res.status(), "consultar el detalle").toBe(200);
  expect(await res.json(), "anuncio sin imagen").toHaveProperty(IMAGE_URL_FIELD, null);
  const brokenRes = await visitor.get(`/api/experiences/${broken.id}`);
  expect(await brokenRes.json(), "anuncio con imagen").toHaveProperty(
    IMAGE_URL_FIELD,
    BROKEN_IMAGE_URL,
  );

  const page = await visitor.context.newPage();
  // La imagen rota falla siempre y al momento, sin depender de la red.
  await page.route(BROKEN_IMAGE_URL, (route) => route.abort());
  const fallback = new RegExp(`${categoryFallbackImage(QA_CATEGORY)}$`);

  for (const listing of [withoutImage, broken]) {
    await page.goto(`/experiencias/${listing.id}`);
    const photo = page.getByRole("main").getByRole("img").first();
    await expect(photo, `detalle de ${listing.title}`).toHaveAttribute("src", fallback);
    await expectImageLoaded(photo, `detalle de ${listing.title}`);
    // Sin saltos visuales: la caja de la foto conserva su proporción.
    await expectAspect(photo, DETAIL_ASPECT, `detalle de ${listing.title}`);
  }

  await page.goto("/experiencias");
  for (const listing of [withoutImage, broken]) {
    const photo = cardOf(page, listing.title).getByRole("img");
    await expect(photo, `tarjeta de ${listing.title}`).toHaveAttribute("src", fallback);
    await expectImageLoaded(photo, `tarjeta de ${listing.title}`);
    await expectAspect(photo, CARD_ASPECT, `tarjeta de ${listing.title}`);
  }
});

test("US-015 · C3 · Una dirección inválida o no segura no se guarda y se pide corregirla", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const draft = await provider.createDraft();

  for (const url of ["javascript:alert(1)", "texto sin url", "http://luxydrive.test/foto.jpg"]) {
    const created = await provider.post("/api/provider/experiences", {
      title: `QA · Imagen inválida`,
      [IMAGE_URL_FIELD]: url,
    });
    expect(created.status(), `crear con ${url}`).toBe(400);
    expect(await created.json(), `crear con ${url}`).toEqual(INVALID_IMAGE_URL);

    const edited = await provider.patch(`/api/provider/experiences/${draft.id}`, {
      [IMAGE_URL_FIELD]: url,
    });
    expect(edited.status(), `editar con ${url}`).toBe(400);
    expect(await edited.json(), `editar con ${url}`).toEqual(INVALID_IMAGE_URL);
  }
  await expectImageNotSaved(provider, draft.id, "tras los intentos por la API");

  // El formulario del proveedor muestra el error en español junto al campo.
  const page = await provider.context.newPage();
  await page.goto(`/proveedor/anuncios/${draft.id}`);
  await page.getByRole("link", { name: `Editar: ${IMAGE_STEP_LABEL}` }).click();
  const field = page.getByRole("main").getByRole("textbox");
  await field.fill("javascript:alert(1)");
  await page.getByRole("button", { name: /^(Siguiente|Guardar cambios)$/ }).click();
  await expect(field, "campo marcado con error").toHaveAttribute("aria-invalid", "true");
  await expect(field, "mensaje de error junto al campo").toHaveAccessibleDescription(
    IMAGE_URL_ERROR,
  );
  await expectImageNotSaved(provider, draft.id, "tras el intento desde el formulario");
});

test("US-015 · C4 · A 375 px las fotos mantienen su proporción, tienen texto alternativo y no hay scroll horizontal", async ({
  signUp,
  visitor,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Falta baseURL en playwright.config.ts");
  const provider = await signUp("provider");
  const image = realImageUrl(baseURL);
  const listing = await publishListingWith(provider, { [IMAGE_URL_FIELD]: image });
  const detail = await visitor.get(`/api/experiences/${listing.id}`);
  expect(detail.status(), "consultar el detalle").toBe(200);
  expect(await detail.json(), "detalle con la imagen").toHaveProperty(IMAGE_URL_FIELD, image);

  const page = await visitor.context.newPage();
  await page.setViewportSize(MOBILE);

  await page.goto("/experiencias");
  const card = cardOf(page, listing.title).getByRole("img");
  const cardAlt = (await card.getAttribute("alt")) ?? "";
  expect(isDescriptiveAlt(cardAlt, listing.title), `alt de la tarjeta: "${cardAlt}"`).toBe(true);
  await expectAspect(card, CARD_ASPECT, "tarjeta");
  const catalogAlts = await page
    .locator("main img")
    .evaluateAll((imgs) => imgs.map((img) => img.getAttribute("alt")?.trim() ?? ""));
  expect(
    catalogAlts.filter((alt) => !alt),
    "imágenes del catálogo sin alt",
  ).toEqual([]);
  await expectNoHorizontalScroll(page, "catálogo");

  await page.goto(`/experiencias/${listing.id}`);
  const photo = page.getByRole("main").getByRole("img").first();
  const photoAlt = (await photo.getAttribute("alt")) ?? "";
  expect(isDescriptiveAlt(photoAlt, listing.title), `alt del detalle: "${photoAlt}"`).toBe(true);
  await expectAspect(photo, DETAIL_ASPECT, "detalle");
  const detailAlts = await page
    .locator("main img")
    .evaluateAll((imgs) => imgs.map((img) => img.getAttribute("alt")?.trim() ?? ""));
  expect(
    detailAlts.filter((alt) => !alt),
    "imágenes del detalle sin alt",
  ).toEqual([]);
  await expectNoHorizontalScroll(page, "detalle");
});
