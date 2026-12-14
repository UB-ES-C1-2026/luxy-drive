import { expect, test, uid } from "../support/actors";

// US-004 · Buscar por ubicación — https://trello.com/c/ILxjgHhQ

type Summary = { id: number; category: string; location: string };

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

test("US-004 · C1 · Al buscar un sitio el visitante solo ve experiencias de ese sitio", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const place = `Barcelona QA ${uid()}`;
  const here = await provider.publishListing({ location: place });
  const elsewhere = await provider.publishListing({ location: `Girona QA ${uid()}` });

  const page = await visitor.context.newPage();
  await page.goto("/experiencias");
  await page.getByLabel("Ciudad").fill(place);
  await page.getByRole("button", { name: "Buscar" }).click();

  await expect(page).toHaveURL(/[?&]location=/);
  await expect(page.getByRole("link", { name: here.title, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: elsewhere.title, exact: true })).toHaveCount(0);
  await expect(page.getByRole("article").filter({ hasNotText: place })).toHaveCount(0);
});

test("US-004 · C2 · Sin acentos y en minúsculas se obtienen los mismos resultados", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing({ location: `Málaga QA ${uid()}` });

  const search = async (location: string) => {
    const res = await visitor.get(`/api/experiences?location=${encodeURIComponent(location)}`);
    expect(res.status()).toBe(200);
    return ((await res.json()) as Summary[]).map((experience) => experience.id);
  };
  const written = await search("Málaga");
  const typed = await search("malaga");

  expect(written).toContain(listing.id);
  expect(typed).toEqual(written);
});

test("US-004 · C3 · Una ciudad sin experiencias muestra un mensaje de sin resultados", async ({
  visitor,
}) => {
  const page = await visitor.context.newPage();
  await page.goto("/experiencias");
  await page.getByLabel("Ciudad").fill(`Ciudad inexistente QA ${uid()}`);
  await page.getByRole("button", { name: "Buscar" }).click();

  await expect(page.getByText("No hay experiencias con estos filtros")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
});

test("US-004 · C4 · Con una categoría y una ciudad a la vez se aplican los dos filtros", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const place = `Sitges QA ${uid()}`;
  const yachtHere = await provider.publishListing({ category: "yacht", location: place });
  await provider.publishListing({ category: "jet", vehicle: "Jet de pruebas", location: place });
  await provider.publishListing({ category: "yacht", location: `Cadaqués QA ${uid()}` });

  const res = await visitor.get(
    `/api/experiences?category=yacht&location=${encodeURIComponent(place)}`,
  );
  expect(res.status()).toBe(200);
  const results = (await res.json()) as Summary[];

  expect(results.map((experience) => experience.id)).toEqual([yachtHere.id]);
  for (const experience of results) {
    expect(experience.category).toBe("yacht");
    expect(plain(experience.location)).toContain(plain(place));
  }
});
