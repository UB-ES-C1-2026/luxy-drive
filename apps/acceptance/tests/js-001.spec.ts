import { expect, inDays, madridDay, madridLocal, nextMinute, test } from "../support/actors";

// JS-001 · Encontrar experiencias con descuento de última hora — https://trello.com/c/hHIdpEgE

// Misma presentación que la sección de ofertas: hasta qué día y hora, en hora de Madrid.
const expiryDate = new Intl.DateTimeFormat("es-ES", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Madrid",
});

test("JS-001 · C1 · La sección de ofertas solo muestra experiencias con oferta, flash o empty-leg", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const flash = await provider.publishListing();
  const emptyLeg = await provider.publishListing({ category: "jet", vehicle: "Jet de pruebas" });
  const standard = await provider.publishListing();
  const until = madridLocal(inDays(1));
  await provider.launchOffer(flash.id, { type: "last_minute", price: 800, until });
  await provider.launchOffer(emptyLeg.id, { type: "empty_leg", price: 700, until });

  const page = await visitor.context.newPage();
  await page.goto("/ofertas");

  const cards = page.getByRole("article");
  const card = (title: string) =>
    cards.filter({ has: page.getByRole("link", { name: title, exact: true }) });
  await expect(card(flash.title)).toContainText("Oferta flash");
  await expect(card(emptyLeg.title)).toContainText("Empty leg");
  await expect(card(standard.title)).toHaveCount(0);
  await expect(cards.filter({ hasNotText: /Oferta flash|Empty leg/ })).toHaveCount(0);
});

test("JS-001 · C2 · Una oferta muestra el precio original, el rebajado y hasta cuándo dura", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const yacht = await provider.publishListing({ category: "yacht", price: 2000 });
  // «Caduca hoy a las 20:00»; si hoy ya es tarde, mañana a la misma hora.
  const today = `${madridDay(new Date())}T20:00`;
  const until = today > madridLocal(nextMinute(300)) ? today : `${madridDay(inDays(1))}T20:00`;
  await provider.launchOffer(yacht.id, { type: "last_minute", price: 1500, until });

  const res = await visitor.get("/api/offers");
  const offer = ((await res.json()) as { id: number; offerExpiresAt: string }[]).find(
    (o) => o.id === yacht.id,
  );
  expect(offer, "la oferta aparece en la sección").toBeDefined();
  const expiresAt = new Date(offer?.offerExpiresAt ?? "");
  expect(madridLocal(expiresAt)).toBe(until);

  const page = await visitor.context.newPage();
  await page.goto("/ofertas");
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("link", { name: yacht.title, exact: true }) });
  await expect(card).toContainText(/Antes 2\.000\s€/);
  await expect(card).toContainText(/1\.500\s€ experiencia completa/);
  await expect(card).toContainText(`Oferta hasta el ${expiryDate.format(expiresAt)}`);
});

// Una oferta no se puede crear ya caducada: se lanza con la caducidad más próxima posible
// (el siguiente minuto en punto) y se espera a que pase.
test("JS-001 · C3 · Una oferta caducada desaparece de la sección de ofertas", async ({
  signUp,
  visitor,
}) => {
  test.setTimeout(180_000);
  const provider = await signUp("provider");
  const listing = await provider.publishListing();
  await provider.launchOffer(listing.id, {
    type: "last_minute",
    price: 800,
    until: madridLocal(nextMinute()),
  });
  expect(await visitor.offerIds()).toContain(listing.id);

  await expect
    .poll(() => visitor.offerIds(), { timeout: 150_000, intervals: [5_000] })
    .not.toContain(listing.id);

  const page = await visitor.context.newPage();
  await page.goto("/ofertas");
  await expect(page.getByRole("heading", { name: "Ofertas flash y empty legs" })).toBeVisible();
  await expect(page.getByRole("link", { name: listing.title, exact: true })).toHaveCount(0);
});

// Dev es compartido y otros tests lanzan ofertas: se simula que no hay ninguna activa para
// ver qué enseña la pantalla.
test("JS-001 · C4 · Sin ofertas activas se ve un mensaje que lo explica", async ({ visitor }) => {
  const page = await visitor.context.newPage();
  await page.route(/\/api\/offers(\?.*)?$/, (route) => route.fulfill({ json: [] }));
  await page.goto("/ofertas");

  await expect(page.getByText("Ahora mismo no hay ofertas activas")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
});
