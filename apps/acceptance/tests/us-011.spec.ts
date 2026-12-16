import { expect, inDays, madridLocal, test } from "../support/actors";

// US-011 · Indicar precio y fecha de servicio — https://trello.com/c/3oakywpV

test("US-011 · C1 · El precio en EUR y la fecha de servicio futura quedan asociados al anuncio", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const draft = await provider.createDraft();
  const serviceAt = inDays(5);

  const saved = await provider.patch(`/api/provider/experiences/${draft.id}`, {
    price: 1200.5,
    serviceAt: madridLocal(serviceAt),
  });
  expect(saved.status()).toBe(200);

  const res = await provider.get(`/api/provider/experiences/${draft.id}`);
  expect(await res.json()).toMatchObject({
    price: 1200.5,
    currency: "EUR",
    serviceAt: serviceAt.toISOString(),
  });
});

test("US-011 · C2 · Un precio negativo o una fecha pasada no se aceptan y se explica qué corregir", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const draft = await provider.createDraft();

  const negative = await provider.patch(`/api/provider/experiences/${draft.id}`, {
    price: -100,
  });
  expect(negative.status()).toBe(400);
  expect(await negative.json()).toEqual({ error: "invalid_price" });
  const past = await provider.patch(`/api/provider/experiences/${draft.id}`, {
    serviceAt: madridLocal(inDays(-1)),
  });
  expect(past.status()).toBe(400);
  expect(await past.json()).toEqual({ error: "service_at_in_past" });

  // Pasos 7 (precio) y 8 (fecha y hora) del asistente del borrador: desde US-028 el paso 6 es
  // la modalidad (experiencia completa o por plazas).
  const page = await provider.context.newPage();
  await page.goto(`/proveedor/anuncios/${draft.id}?paso=7`);
  const price = page.getByLabel("¿Cuánto cuesta la experiencia completa?");
  await price.fill("-100");
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(price).toHaveAccessibleDescription(/Escribe un precio en euros de 0 o más/);

  await page.goto(`/proveedor/anuncios/${draft.id}?paso=8`);
  const date = page.getByLabel("¿Qué día y a qué hora es?");
  await date.fill(madridLocal(inDays(-1)));
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(date).toHaveAccessibleDescription(
    "Esa fecha y hora ya han pasado: elige una fecha de servicio futura.",
  );

  const res = await provider.get(`/api/provider/experiences/${draft.id}`);
  expect(await res.json()).toMatchObject({ price: null, serviceAt: null });
});

test("US-011 · C3 · Un anuncio de 1.200 € para 8 personas se entiende como precio de la experiencia completa", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing({ price: 1200, capacity: 8 });

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${listing.id}`);

  const price = page.getByRole("region", { name: "Precio" });
  await expect(price).toContainText(/1\.200\s€ experiencia completa/);
  await expect(price).toContainText(/150,00\s€ por persona \(8 personas\)/);
  await expect(page.getByRole("main")).toContainText("Hasta 8 personas");
});
