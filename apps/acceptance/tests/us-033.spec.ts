import { randomUUID } from "node:crypto";
import { expect, test, uid } from "../support/actors";

// US-033 · Registrarme como proveedor — https://trello.com/c/f08yrQO6

test("US-033 · C1 · Al registrarse como proveedor entra en su cuenta y puede crear el perfil de empresa", async ({
  visitor,
}) => {
  const name = `QA Proveedor ${uid()}`;
  const page = await visitor.context.newPage();
  await page.goto("/proveedor/registro");
  await page.getByLabel("Nombre").fill(name);
  await page.getByLabel("Email").fill(`qa-${uid()}@luxydrive.test`);
  await page.getByLabel("Contraseña").fill(randomUUID());
  await page.getByRole("button", { name: "Crear cuenta" }).click();

  await expect(page).toHaveURL("/proveedor");
  const me = await visitor.get("/api/auth/me");
  expect(me.status()).toBe(200);
  expect(await me.json()).toMatchObject({ name, role: "provider" });

  await page.getByRole("link", { name: "Perfil de empresa" }).click();
  await expect(page).toHaveURL("/proveedor/perfil");
  await expect(page.getByRole("button", { name: "Crear perfil" })).toBeVisible();
});

test("US-033 · C2 · Con un email que ya tiene cuenta, de cliente o de proveedor, se avisa y no se crea otra", async ({
  signUp,
  visitor,
}) => {
  const client = await signUp("client");
  const provider = await signUp("provider");

  const page = await visitor.context.newPage();
  for (const existing of [client, provider]) {
    await page.goto("/proveedor/registro");
    await page.getByLabel("Nombre").fill(`QA Otra ${uid()}`);
    await page.getByLabel("Email").fill(existing.account.email);
    await page.getByLabel("Contraseña").fill(randomUUID());
    await page.getByRole("button", { name: "Crear cuenta" }).click();
    await expect(page.getByLabel("Email")).toHaveAccessibleDescription(
      "Ya hay una cuenta con este email. Usa otro.",
    );
    await expect(page).toHaveURL("/proveedor/registro");

    // La cuenta que ya existía sigue igual, con su rol.
    const login = await visitor.post("/api/auth/login", {
      email: existing.account.email,
      password: existing.account.password,
    });
    expect(login.status()).toBe(200);
    expect(await login.json()).toMatchObject({ role: existing.account.role });
    const logout = await visitor.post("/api/auth/logout");
    expect(logout.status()).toBe(204);
  }
});

test("US-033 · C3 · Una cuenta de cliente no puede usar las funciones de proveedor y se le explica", async ({
  signUp,
}) => {
  const client = await signUp("client");

  const res = await client.post("/api/provider/experiences", { title: "QA · Intento de cliente" });
  expect(res.status()).toBe(403);
  expect(await res.json()).toEqual({ error: "forbidden" });

  const page = await client.context.newPage();
  await page.goto("/proveedor/anuncios/nuevo");
  await expect(page.getByText("Esta zona es solo para proveedores")).toBeVisible();
  await expect(page.getByText("Has entrado con una cuenta de cliente.")).toBeVisible();
});

test("US-033 · C4 · Con el nombre vacío o un email sin @ cada campo dice qué corregir sin perder lo escrito", async ({
  visitor,
}) => {
  const password = randomUUID();
  const page = await visitor.context.newPage();
  await page.goto("/proveedor/registro");
  await page.getByLabel("Email").fill("ana.ejemplo.com");
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Crear cuenta" }).click();

  await expect(page.getByLabel("Nombre")).toHaveAccessibleDescription("Escribe tu nombre.");
  await expect(page.getByLabel("Email")).toHaveAccessibleDescription(
    "Escribe un email válido, por ejemplo nombre@dominio.com.",
  );
  await expect(page.getByLabel("Email")).toHaveValue("ana.ejemplo.com");
  await expect(page.getByLabel("Contraseña")).toHaveValue(password);
  await expect(page).toHaveURL("/proveedor/registro");
});
