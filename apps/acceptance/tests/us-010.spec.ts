import { expect, inDays, madridLocal, nextMinute, test } from "../support/actors";

// US-010 · Hacer público un anuncio — https://trello.com/c/4VhoMhAs

const complete = {
  description: "Anuncio ficticio creado por los tests de aceptación.",
  category: "yacht",
  vehicle: "Velero de pruebas",
  location: "Palma",
  capacity: 4,
} as const;

test("US-010 · C1 · Al publicar un borrador con precio y fecha futura los visitantes lo encuentran", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const draft = await provider.createDraft({
    ...complete,
    price: 1000,
    serviceAt: madridLocal(inDays(3)),
  });
  expect(await visitor.catalogIds()).not.toContain(draft.id);

  const published = await provider.publish(draft.id);
  expect(published.status).toBe("published");

  expect(await visitor.catalogIds()).toContain(draft.id);
  const detail = await visitor.get(`/api/experiences/${draft.id}`);
  expect(detail.status()).toBe(200);
});

test("US-010 · C2 · Sin precio o sin fecha se dice exactamente qué falta y sigue sin verse", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const draft = await provider.createDraft(complete);

  const res = await provider.post(`/api/provider/experiences/${draft.id}/publish`);
  expect(res.status()).toBe(400);
  expect(await res.json()).toEqual({ error: "missing_fields", fields: ["price", "serviceAt"] });

  const page = await provider.context.newPage();
  await page.goto(`/proveedor/anuncios/${draft.id}`);
  await page.getByRole("button", { name: "Publicar anuncio" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Para publicar falta: Precio, Fecha y hora de servicio",
  );

  expect(await visitor.catalogIds()).not.toContain(draft.id);
  expect((await visitor.get(`/api/experiences/${draft.id}`)).status()).toBe(404);
});

// Una fecha de servicio pasada no se puede guardar: el borrador se guarda con la fecha
// futura más próxima posible (el siguiente minuto en punto) y se espera a que pase según
// el reloj del servidor.
test("US-010 · C3 · Un borrador con la fecha de servicio pasada no se publica y se pide cambiarla", async ({
  signUp,
  visitor,
}) => {
  test.setTimeout(180_000);
  const provider = await signUp("provider");
  const serviceAt = nextMinute();
  const draft = await provider.createDraft({
    ...complete,
    price: 1000,
    serviceAt: madridLocal(serviceAt),
  });
  await expect
    .poll(() => provider.serverNow(), { timeout: 150_000, intervals: [5_000] })
    .toBeGreaterThan(serviceAt.getTime());

  const res = await provider.post(`/api/provider/experiences/${draft.id}/publish`);
  expect(res.status()).toBe(400);
  expect(await res.json()).toEqual({ error: "service_at_in_past" });

  const page = await provider.context.newPage();
  await page.goto(`/proveedor/anuncios/${draft.id}`);
  await page.getByRole("button", { name: "Publicar anuncio" }).click();
  await expect(page.getByRole("alert")).toContainText("La fecha de servicio ya ha pasado");
  await expect(page.getByRole("alert")).toContainText("Cambia la fecha y hora por una futura");

  const after = await provider.get(`/api/provider/experiences/${draft.id}`);
  expect(await after.json()).toMatchObject({ status: "draft" });
  expect(await visitor.catalogIds()).not.toContain(draft.id);
});

test("US-010 · C4 · No puede publicar el anuncio de otro proveedor, que no cambia", async ({
  signUp,
  visitor,
}) => {
  const owner = await signUp("provider");
  const other = await signUp("provider");
  const draft = await owner.createDraft({
    ...complete,
    price: 1000,
    serviceAt: madridLocal(inDays(3)),
  });
  const before = await (await owner.get(`/api/provider/experiences/${draft.id}`)).json();

  const attempt = await other.post(`/api/provider/experiences/${draft.id}/publish`);
  expect(attempt.status()).toBe(403);

  const after = await owner.get(`/api/provider/experiences/${draft.id}`);
  expect(await after.json()).toEqual(before);
  expect(await visitor.catalogIds()).not.toContain(draft.id);
});
