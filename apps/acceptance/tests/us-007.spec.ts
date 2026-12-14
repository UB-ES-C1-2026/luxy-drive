import { randomUUID } from "node:crypto";
import { expect, test, uid } from "../support/actors";

// US-007 · Acceder a mi cuenta y salir de ella — https://trello.com/c/3rGKTZDY

test("US-007 · C1 · Al iniciar sesión se entra en la cuenta identificado con el nombre", async ({
  signUp,
  visitor,
}) => {
  const { account } = await signUp("client");

  const page = await visitor.context.newPage();
  await page.goto("/acceso");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Contraseña").fill(account.password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();

  await expect(page).toHaveURL("/cuenta");
  await expect(page.getByRole("heading", { name: `Hola, ${account.name}` })).toBeVisible();
});

test("US-007 · C2 · Contraseña errónea y email inexistente dan el mismo mensaje", async ({
  signUp,
  visitor,
}) => {
  const { account } = await signUp("client");
  const attempts = [
    { email: account.email, password: randomUUID() },
    { email: `qa-${uid()}@luxydrive.test`, password: randomUUID() },
  ];

  const page = await visitor.context.newPage();
  for (const attempt of attempts) {
    await page.goto("/acceso");
    await page.getByLabel("Email").fill(attempt.email);
    await page.getByLabel("Contraseña").fill(attempt.password);
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByRole("alert")).toContainText("Email o contraseña incorrectos");
    await expect(page).toHaveURL("/acceso");
  }

  // La API tampoco distingue los dos casos.
  const answers = await Promise.all(
    attempts.map(async (attempt) => {
      const res = await visitor.post("/api/auth/login", attempt);
      return { status: res.status(), body: await res.json() };
    }),
  );
  expect(answers[0]).toEqual({ status: 401, body: { error: "invalid_credentials" } });
  expect(answers[1]).toEqual(answers[0]);
});

test("US-007 · C3 · Tras cerrar sesión se navega como visitante y la cuenta pide iniciar sesión", async ({
  signUp,
}) => {
  const client = await signUp("client");

  const page = await client.context.newPage();
  await page.goto("/cuenta");
  await expect(page.getByRole("heading", { name: `Hola, ${client.account.name}` })).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "Cerrar sesión" }).click();

  await expect(page).toHaveURL("/experiencias");
  const me = await client.get("/api/auth/me");
  expect(me.status()).toBe(401);

  await page.goto("/cuenta");
  await expect(page).toHaveURL(/\/acceso\?redirect=/);
  await expect(
    page.getByText("Para ver esta página tienes que entrar en tu cuenta."),
  ).toBeVisible();
});
