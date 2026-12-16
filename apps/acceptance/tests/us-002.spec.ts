import { expect, inDays, madridLocal, test, uid } from "../support/actors";

// US-002 · Ver el detalle de una experiencia — https://trello.com/c/EmT47HXw

// Misma presentación que el detalle: día y hora de Madrid.
const serviceDay = new Intl.DateTimeFormat("es-ES", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "Europe/Madrid",
});
const serviceTime = new Intl.DateTimeFormat("es-ES", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Madrid",
});

test("US-002 · C1 · Al elegir una experiencia del catálogo se ve toda su información", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const serviceAt = inDays(4);
  const fields = {
    description: `Travesía de prueba ${uid()} con patrón y bebidas incluidas.`,
    category: "yacht",
    vehicle: `Velero QA ${uid()}`,
    location: `Mahón QA ${uid()}`,
    capacity: 6,
    price: 2400,
    serviceAt: madridLocal(serviceAt),
  } as const;
  const listing = await provider.publishListing(fields);

  const page = await visitor.context.newPage();
  await page.goto("/experiencias");
  await page.getByRole("link", { name: listing.title, exact: true }).click();

  await expect(page).toHaveURL(`/experiencias/${listing.id}`);
  await expect(page.getByRole("heading", { level: 1, name: listing.title })).toBeVisible();
  const main = page.getByRole("main");
  await expect(main).toContainText(fields.description);
  await expect(main).toContainText(`Yate · ${fields.location}`);
  await expect(main).toContainText(fields.vehicle);
  await expect(main).toContainText(
    `${serviceDay.format(serviceAt)} · ${serviceTime.format(serviceAt)}`,
  );
  await expect(main).toContainText("Hasta 6 personas");
  await expect(page.getByRole("region", { name: "Precio" })).toContainText(
    /2\.400\s€ experiencia completa/,
  );
});

test("US-002 · C2 · El enlace directo de una experiencia que ya no está disponible lo avisa", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing();
  const withdrawn = await provider.post(`/api/provider/experiences/${listing.id}/withdraw`);
  expect(withdrawn.status(), "retirar el anuncio").toBe(200);

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${listing.id}`);

  await expect(page.getByText("Esta experiencia ya no está disponible")).toBeVisible();
  await expect(page.getByRole("heading", { name: listing.title })).toHaveCount(0);
});

test("US-002 · C3 · Desde el detalle el visitante vuelve al catálogo", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing();

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${listing.id}`);
  await page.getByRole("link", { name: "Volver al catálogo" }).click();

  await expect(page).toHaveURL("/experiencias");
  await expect(page.getByRole("heading", { name: "Experiencias disponibles" })).toBeVisible();
});
