import { expect, test } from "../support/actors";

// US-009 · Crear un borrador de anuncio — https://trello.com/c/FsiPJsLN

test("US-009 · C1 · Con solo el título y la categoría el anuncio queda guardado como borrador", async ({
  signUp,
}) => {
  const provider = await signUp("provider");

  const draft = await provider.createDraft({ category: "camper" });
  expect(draft.status).toBe("draft");

  const res = await provider.get(`/api/provider/experiences/${draft.id}`);
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({
    title: draft.title,
    category: "camper",
    price: null,
    serviceAt: null,
    status: "draft",
  });
});

test("US-009 · C2 · Un visitante no encuentra el borrador en el catálogo", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const draft = await provider.createDraft({ category: "yacht" });

  expect(await visitor.catalogIds()).not.toContain(draft.id);
  const detail = await visitor.get(`/api/experiences/${draft.id}`);
  expect(detail.status()).toBe(404);
});

test("US-009 · C3 · Al volver a entrar en la cuenta abre el borrador tal como lo dejó y sigue editándolo", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const draft = await provider.createDraft({ category: "yacht", location: "Ibiza" });
  const saved = await (await provider.get(`/api/provider/experiences/${draft.id}`)).json();

  // Otro día: un navegador nuevo, sin sesión, en el que vuelve a iniciar sesión.
  await visitor.logIn(provider.account);
  const page = await visitor.context.newPage();
  await page.goto(`/proveedor/anuncios/${draft.id}`);
  await expect(page.getByRole("heading", { level: 1, name: draft.title })).toBeVisible();
  await expect(page.getByText("Borrador: no aparece en el catálogo.")).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Yate");
  await expect(page.getByRole("main")).toContainText("Ibiza");

  const reopened = await visitor.get(`/api/provider/experiences/${draft.id}`);
  expect(await reopened.json()).toEqual(saved);
  const edited = await visitor.patch(`/api/provider/experiences/${draft.id}`, {
    vehicle: "Velero de pruebas",
  });
  expect(edited.status()).toBe(200);
  expect(await edited.json()).toMatchObject({
    title: draft.title,
    location: "Ibiza",
    vehicle: "Velero de pruebas",
    status: "draft",
  });
});

test("US-009 · C4 · No puede abrir ni cambiar el borrador de otro proveedor", async ({
  signUp,
}) => {
  const owner = await signUp("provider");
  const other = await signUp("provider");
  const draft = await owner.createDraft({ category: "jet" });
  const before = await (await owner.get(`/api/provider/experiences/${draft.id}`)).json();

  const opened = await other.get(`/api/provider/experiences/${draft.id}`);
  expect(opened.status()).toBe(403);
  const changed = await other.patch(`/api/provider/experiences/${draft.id}`, {
    title: "QA · Título cambiado por otro proveedor",
  });
  expect(changed.status()).toBe(403);

  const page = await other.context.newPage();
  await page.goto(`/proveedor/anuncios/${draft.id}`);
  await expect(page.getByText("No encontramos este anuncio")).toBeVisible();
  await expect(page.getByText(draft.title)).toHaveCount(0);

  const after = await owner.get(`/api/provider/experiences/${draft.id}`);
  expect(await after.json()).toEqual(before);
});
