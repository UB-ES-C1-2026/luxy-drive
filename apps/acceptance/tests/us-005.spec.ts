import { expect, inDays, madridDay, madridLocal, test } from "../support/actors";

// US-005 · Filtrar por fecha de servicio — https://trello.com/c/DEiKMki6

test("US-005 · C1 · Con un rango de fechas solo se ven experiencias con servicio dentro del rango", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const inside = await provider.publishListing({ serviceAt: madridLocal(inDays(3)) });
  const outside = await provider.publishListing({ serviceAt: madridLocal(inDays(10)) });
  // El rango incluye el primer y el último día: el servicio del día 3 cae en su último día.
  const from = madridDay(inDays(2));
  const to = madridDay(inDays(3));

  const res = await visitor.get(`/api/experiences?from=${from}&to=${to}`);
  expect(res.status()).toBe(200);
  const results = (await res.json()) as { id: number; serviceAt: string }[];

  const ids = results.map((experience) => experience.id);
  expect(ids).toContain(inside.id);
  expect(ids).not.toContain(outside.id);
  for (const experience of results) {
    const day = madridDay(new Date(experience.serviceAt));
    expect(day >= from && day <= to, `${experience.id} se sirve el ${day}`).toBe(true);
  }
});

test("US-005 · C2 · El selector de fechas no deja elegir un día pasado", async ({ visitor }) => {
  const page = await visitor.context.newPage();
  await page.goto("/experiencias");
  const today = madridDay(new Date());

  await expect(page.getByLabel("Desde")).toHaveAttribute("min", today);
  await expect(page.getByLabel("Hasta")).toHaveAttribute("min", today);

  // Aunque se escriba a mano, un día pasado no se aplica.
  await page.getByLabel("Desde").fill(madridDay(inDays(-1)));
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page.getByText("No se puede elegir un día pasado.")).toBeVisible();
  await expect(page).not.toHaveURL(/[?&]from=/);
});

test("US-005 · C3 · Con la fecha de fin anterior a la de inicio se avisa y el filtro no se aplica", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing({ serviceAt: madridLocal(inDays(3)) });

  const page = await visitor.context.newPage();
  await page.goto("/experiencias");
  await page.getByLabel("Desde").fill(madridDay(inDays(5)));
  await page.getByLabel("Hasta").fill(madridDay(inDays(2)));
  await page.getByRole("button", { name: "Buscar" }).click();

  await expect(page.getByRole("alert")).toContainText("La fecha de fin es anterior a la de inicio");
  await expect(page).not.toHaveURL(/[?&](from|to)=/);
  await expect(page.getByRole("link", { name: listing.title, exact: true })).toBeVisible();

  const res = await visitor.get(
    `/api/experiences?from=${madridDay(inDays(5))}&to=${madridDay(inDays(2))}`,
  );
  expect(res.status()).toBe(400);
  expect(await res.json()).toEqual({ error: "invalid_date_range" });
});
