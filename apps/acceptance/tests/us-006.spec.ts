import { randomUUID } from "node:crypto";
import { expect, test, uid } from "../support/actors";

// US-006 · Crear una cuenta de cliente — https://trello.com/c/MD5fqUEH

test("US-006 · C1 · Al registrarse se crea la cuenta y se entra en ella sin iniciar sesión otra vez", async ({
  visitor,
}) => {
  const name = `QA Cliente ${uid()}`;
  const page = await visitor.context.newPage();
  await page.goto("/registro");
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Email").fill(`qa-${uid()}@luxydrive.test`);
  await page.getByLabel("Contraseña").fill(randomUUID());
  await page.getByRole("button", { name: "Crear cuenta" }).click();

  await expect(page).toHaveURL("/cuenta");
  await expect(page.getByRole("heading", { name: `Hola, ${name}` })).toBeVisible();
  await expect(page.getByText("Cuenta de cliente")).toBeVisible();

  const me = await visitor.get("/api/auth/me");
  expect(me.status()).toBe(200);
  expect(await me.json()).toMatchObject({ name, role: "client" });
});

test("US-006 · C2 · Con un email que ya tiene cuenta se avisa y no se crea otra", async ({
  signUp,
  visitor,
}) => {
  const existing = await signUp("client");
  const otherPassword = randomUUID();

  const page = await visitor.context.newPage();
  await page.goto("/registro");
  await page.getByLabel("Nombre").fill(`QA Otra ${uid()}`);
  await page.getByLabel("Email").fill(existing.account.email);
  await page.getByLabel("Contraseña").fill(otherPassword);
  await page.getByRole("button", { name: "Crear cuenta" }).click();

  await expect(page.getByLabel("Email")).toHaveAccessibleDescription(
    "Ya hay una cuenta con este email. Usa otro.",
  );
  await expect(page).toHaveURL("/registro");

  // La cuenta sigue siendo la original: la contraseña del segundo intento no entra.
  const withNew = await visitor.post("/api/auth/login", {
    email: existing.account.email,
    password: otherPassword,
  });
  expect(withNew.status()).toBe(401);
  const withOriginal = await visitor.post("/api/auth/login", {
    email: existing.account.email,
    password: existing.account.password,
  });
  expect(withOriginal.status()).toBe(200);
  expect(await withOriginal.json()).toMatchObject({ name: existing.account.name });
});

test("US-006 · C3 · Con el nombre vacío o un email sin @ cada campo dice qué corregir sin perder lo escrito", async ({
  visitor,
}) => {
  const password = randomUUID();
  const page = await visitor.context.newPage();
  await page.goto("/registro");
  await page.getByLabel("Email").fill("ana.ejemplo.com");
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Crear cuenta" }).click();

  await expect(page.getByLabel("Nombre")).toHaveAccessibleDescription("Escribe tu nombre.");
  await expect(page.getByLabel("Email")).toHaveAccessibleDescription(
    "Escribe un email válido, por ejemplo nombre@dominio.com.",
  );
  await expect(page.getByLabel("Email")).toHaveValue("ana.ejemplo.com");
  await expect(page.getByLabel("Contraseña")).toHaveValue(password);
  await expect(page).toHaveURL("/registro");
});

test("US-006 · C4 · Con una contraseña de menos de 8 caracteres se explica el mínimo y no se crea la cuenta", async ({
  visitor,
}) => {
  const email = `qa-${uid()}@luxydrive.test`;
  const page = await visitor.context.newPage();
  await page.goto("/registro");
  await page.getByLabel("Nombre").fill(`QA Cliente ${uid()}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill("corta12");
  await page.getByRole("button", { name: "Crear cuenta" }).click();

  await expect(page.getByLabel("Contraseña")).toHaveAccessibleDescription(
    "La contraseña debe tener al menos 8 caracteres.",
  );

  // La regla está en la API, no solo en el formulario.
  const res = await visitor.post("/api/auth/signup", {
    name: "QA Cliente",
    email,
    password: "corta12",
  });
  expect(res.status()).toBe(400);
  expect(await res.json()).toEqual({ error: "invalid_password" });
  const login = await visitor.post("/api/auth/login", { email, password: "corta12" });
  expect(login.status()).toBe(401);
});
