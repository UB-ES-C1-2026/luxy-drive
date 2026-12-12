import { expect, type Member, test, uid } from "../support/actors";

// US-008 · Crear y editar el perfil de proveedor — https://trello.com/c/F7LHKfN6

type Profile = { id: number; tradeName: string; description: string; phone: string };

async function createProfile(provider: Member): Promise<Profile> {
  const res = await provider.post("/api/provider/profile", {
    tradeName: `QA Empresa ${uid()}`,
    description: "Empresa ficticia creada por los tests de aceptación.",
    phone: "+34 612 345 678",
  });
  expect(res.status(), "crear el perfil").toBe(201);
  return res.json();
}

test("US-008 · C1 · Con nombre comercial, descripción y contacto el perfil queda creado", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const fields = {
    tradeName: `QA Empresa ${uid()}`,
    description: "Yates y veleros en Baleares.",
    phone: "+34 612 345 678",
  };

  const created = await provider.post("/api/provider/profile", fields);
  expect(created.status()).toBe(201);

  const res = await provider.get("/api/provider/profile");
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject(fields);
});

test("US-008 · C2 · Al cambiar un dato y guardar, el cambio se ve en el perfil", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const profile = await createProfile(provider);
  const newName = `QA Empresa renombrada ${uid()}`;

  const page = await provider.context.newPage();
  await page.goto("/proveedor/perfil");
  await expect(page.getByRole("heading", { name: profile.tradeName })).toBeVisible();
  await page.getByRole("button", { name: "Editar" }).click();
  await page.getByLabel("Nombre comercial").fill(newName);
  await page.getByRole("button", { name: "Guardar cambios" }).click();

  await expect(page.getByText("Cambios guardados")).toBeVisible();
  await expect(page.getByRole("heading", { name: newName })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: newName })).toBeVisible();
});

test("US-008 · C3 · Con un campo obligatorio vacío se ve qué falta y no se guarda", async ({
  signUp,
}) => {
  const provider = await signUp("provider");

  const page = await provider.context.newPage();
  await page.goto("/proveedor/perfil");
  await page.getByLabel("Descripción").fill("Autocaravanas por la costa.");
  await page.getByLabel("Teléfono de contacto").fill("+34 612 345 678");
  await page.getByRole("button", { name: "Crear perfil" }).click();

  await expect(page.getByLabel("Nombre comercial")).toHaveAccessibleDescription(
    "Escribe el nombre comercial.",
  );
  const res = await provider.get("/api/provider/profile");
  expect(res.status()).toBe(404);

  // La API tampoco lo guarda si el campo llega vacío.
  const attempt = await provider.post("/api/provider/profile", {
    tradeName: " ",
    description: "Autocaravanas por la costa.",
    phone: "+34 612 345 678",
  });
  expect(attempt.status()).toBe(400);
  expect(await attempt.json()).toEqual({ error: "invalid_trade_name" });
  expect((await provider.get("/api/provider/profile")).status()).toBe(404);
});

test("US-008 · C4 · No puede editar el perfil de otro proveedor, que sigue igual", async ({
  signUp,
}) => {
  const owner = await signUp("provider");
  const other = await signUp("provider");
  const profile = await createProfile(owner);

  const attempt = await other.patch(`/api/provider/profile/${profile.id}`, {
    tradeName: "QA Empresa cambiada por otro proveedor",
  });
  expect(attempt.status()).toBe(403);

  const res = await owner.get("/api/provider/profile");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual(profile);
});
