import { expect, inDays, madridLocal, nextMinute, test, uid } from "../support/actors";

// US-001 · Explorar las experiencias disponibles — https://trello.com/c/n87lxdwT

// Misma presentación que el catálogo: fecha y hora de Madrid, sin año.
const serviceDate = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Madrid",
});

test("US-001 · C1 · El visitante ve cada experiencia con nombre, categoría, ubicación, fecha y precio completo", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const location = `Palma QA ${uid()}`;
  const serviceAt = inDays(3);
  const listing = await provider.publishListing({
    location,
    price: 1000,
    serviceAt: madridLocal(serviceAt),
  });

  const page = await visitor.context.newPage();
  await page.goto("/experiencias");

  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("link", { name: listing.title, exact: true }) });
  await expect(card).toBeVisible();
  await expect(card).toContainText(`Yate · ${location}`);
  await expect(card).toContainText(serviceDate.format(serviceAt));
  await expect(card).toContainText(/1\.000\s€ experiencia completa/);
});

// Las fechas de la API no tienen segundos y no se pueden poner en el pasado: se usa la
// caducidad más próxima posible (el siguiente minuto en punto) y se espera a que llegue.
test("US-001 · C2 · No aparecen experiencias con la oferta caducada ni con la fecha de servicio pasada", async ({
  signUp,
  visitor,
}) => {
  test.setTimeout(180_000);
  const provider = await signUp("provider");
  const soon = madridLocal(nextMinute());
  const servicePassing = await provider.publishListing({ serviceAt: soon });
  const offerExpiring = await provider.publishListing();
  await provider.launchOffer(offerExpiring.id, { type: "last_minute", price: 800, until: soon });

  expect(await visitor.catalogIds()).toEqual(
    expect.arrayContaining([servicePassing.id, offerExpiring.id]),
  );

  await expect
    .poll(() => visitor.catalogIds(), { timeout: 150_000, intervals: [5_000] })
    .not.toContain(servicePassing.id);
  await expect
    .poll(() => visitor.catalogIds(), { timeout: 30_000, intervals: [5_000] })
    .not.toContain(offerExpiring.id);

  const page = await visitor.context.newPage();
  await page.goto("/experiencias");
  await expect(page.getByRole("heading", { name: "Experiencias disponibles" })).toBeVisible();
  await expect(page.getByRole("link", { name: servicePassing.title })).toHaveCount(0);
  await expect(page.getByRole("link", { name: offerExpiring.title })).toHaveCount(0);
});

// Dev es compartido y casi nunca está vacío: se simula la respuesta de un catálogo sin
// experiencias disponibles para ver qué enseña la pantalla.
test("US-001 · C3 · Sin experiencias disponibles se ve un mensaje de catálogo vacío", async ({
  visitor,
}) => {
  const page = await visitor.context.newPage();
  await page.route(/\/api\/experiences(\?.*)?$/, (route) => route.fulfill({ json: [] }));
  await page.goto("/experiencias");

  await expect(page.getByText("No hay experiencias disponibles")).toBeVisible();
  await expect(page.getByText("Vuelve a mirar en unos días.")).toBeVisible();
});

test("US-001 · C4 · En un móvil de 375 px el catálogo se lee sin scroll horizontal", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing({
    location: `Ruta muy larga QA ${uid()} Barcelona → Palma de Mallorca → Ibiza`,
  });

  const page = await visitor.context.newPage();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/experiencias");
  await expect(page.getByRole("link", { name: listing.title })).toBeVisible();
  // Se mide la página tal como se lee, con su tipografía (Inter) ya cargada: mientras carga,
  // la fuente de respaldo es más ancha.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const widths = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(widths.content).toBeLessThanOrEqual(widths.screen);
});
