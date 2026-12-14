import { expect, test } from "../support/actors";

// US-003 · Explorar por categoría — https://trello.com/c/dClLhcsq

test("US-003 · C1 · Al elegir «Yates» el visitante solo ve experiencias de yates disponibles", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const yacht = await provider.publishListing({ category: "yacht" });
  const jet = await provider.publishListing({ category: "jet", vehicle: "Jet de pruebas" });

  const page = await visitor.context.newPage();
  await page.goto("/experiencias");
  await page
    .getByRole("navigation", { name: "Filtrar por categoría" })
    .getByRole("button", { name: "Yates" })
    .click();

  await expect(page).toHaveURL(/[?&]category=yacht/);
  await expect(page.getByRole("link", { name: yacht.title, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: jet.title, exact: true })).toHaveCount(0);
  // Cada tarjeta dice su categoría delante de la ubicación: todas tienen que ser yates.
  await expect(page.getByRole("article").filter({ hasNotText: /Yate · / })).toHaveCount(0);

  const res = await visitor.get("/api/experiences?category=yacht");
  expect(res.status()).toBe(200);
  const categories = ((await res.json()) as { category: string }[]).map((e) => e.category);
  expect(new Set(categories)).toEqual(new Set(["yacht"]));
});

// Dev es compartido y cualquier otro test puede publicar una autocaravana: se simula una
// categoría sin experiencias disponibles para ver qué enseña la pantalla.
test("US-003 · C2 · Una categoría sin experiencias muestra un mensaje que lo dice", async ({
  visitor,
}) => {
  const page = await visitor.context.newPage();
  await page.route(/\/api\/experiences\?(.*&)?category=camper/, (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto("/experiencias");
  await page
    .getByRole("navigation", { name: "Filtrar por categoría" })
    .getByRole("button", { name: "Autocaravanas" })
    .click();

  await expect(page.getByText("No hay experiencias en esta categoría")).toBeVisible();
});

test("US-003 · C3 · Al volver a «Todas» se ven de nuevo todas las experiencias", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const yacht = await provider.publishListing({ category: "yacht" });
  const jet = await provider.publishListing({ category: "jet", vehicle: "Jet de pruebas" });
  const camper = await provider.publishListing({ category: "camper", vehicle: "Camper QA" });

  const page = await visitor.context.newPage();
  await page.goto("/experiencias?category=yacht");
  await expect(page.getByRole("link", { name: jet.title, exact: true })).toHaveCount(0);

  await page
    .getByRole("navigation", { name: "Filtrar por categoría" })
    .getByRole("button", { name: "Todas" })
    .click();

  await expect(page).not.toHaveURL(/category=/);
  for (const listing of [yacht, jet, camper]) {
    await expect(page.getByRole("link", { name: listing.title, exact: true })).toBeVisible();
  }
});
