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
// Contrato supuesto (campo, textos, imagen por defecto): support/sprint-3-catalogo.ts.

type WithImage = { id: number; title: string } & Record<string, unknown>;

test("US-015 · C1 · La imagen guardada se ve en las tarjetas y en el detalle", async ({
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

test("US-015 · C2 · Sin imagen o si falla, se ve la de la categoría sin romper el layout", async ({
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
  await page.setViewportSize(MOBILE);
  // La imagen rota falla siempre y al momento, sin depender de la red.
  await page.route(BROKEN_IMAGE_URL, (route) => route.abort());
  const fallback = new RegExp(`${categoryFallbackImage(QA_CATEGORY)}$`);

  for (const listing of [withoutImage, broken]) {
    await page.goto(`/experiencias/${listing.id}`);
    const photo = page.getByRole("main").getByRole("img").first();
    await expect(photo, `detalle de ${listing.title}`).toHaveAttribute("src", fallback);
    await expectImageLoaded(photo, `detalle de ${listing.title}`);
    await expectAspect(photo, DETAIL_ASPECT, `detalle de ${listing.title}`);
    await expectNoHorizontalScroll(page, `detalle de ${listing.title}`);
  }

  await page.goto("/experiencias");
  for (const listing of [withoutImage, broken]) {
    const photo = cardOf(page, listing.title).getByRole("img");
    await expect(photo, `tarjeta de ${listing.title}`).toHaveAttribute("src", fallback);
    await expectImageLoaded(photo, `tarjeta de ${listing.title}`);
    await expectAspect(photo, CARD_ASPECT, `tarjeta de ${listing.title}`);
  }
  await expectNoHorizontalScroll(page, "catálogo");
});

test("US-015 · C3 · Una URL inválida o con esquema no permitido se rechaza con 400 invalid_image_url", async ({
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
});

test("US-015 · C4 · Las imágenes tienen alt descriptivo y su relación de aspecto en móvil", async ({
  signUp,
  visitor,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Falta baseURL en playwright.config.ts");
  const provider = await signUp("provider");
  const listing = await publishListingWith(provider, { [IMAGE_URL_FIELD]: realImageUrl(baseURL) });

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
