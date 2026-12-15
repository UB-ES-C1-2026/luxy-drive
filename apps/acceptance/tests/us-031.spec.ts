import {
  ACCOUNT_PAGE,
  accountId,
  adminClientVerificationPath,
  CLIENT_UNVERIFIED_TEXT,
  CLIENT_VERIFICATION_PATH,
  CLIENT_VERIFIED_FIELD,
  CLIENT_VERIFIED_TEXT,
  clientVerificationData,
  DOCUMENT_NUMBER_ERROR,
  DOCUMENT_NUMBER_LABEL,
  expect,
  FULL_NAME_LABEL,
  IDENTITY_SECTION,
  INVALID_DOCUMENT_NUMBER,
  LOGIN_PAGE,
  ownVerification,
  PENDING_TEXT,
  PROVIDER_REQUESTS_PAGE,
  REJECTED_TEXT,
  RESEND_IDENTITY_BUTTON,
  requestClientVerification,
  resolveVerification,
  SEND_IDENTITY_BUTTON,
  test,
  UNAUTHORIZED,
  VERIFICATION_EXISTS,
  VERIFIED_TEXT,
} from "../support/sprint-3-admin";

// US-031 · Verificar mi identidad como cliente — https://trello.com/c/uwgTUwQn

const REJECTION_REASON = "QA · El documento no coincide con el nombre indicado";

test("US-031 · C1 · El cliente envía su verificación, queda pendiente y no puede duplicarla", async ({
  signUp,
}) => {
  const client = await signUp("client");
  expect(
    (await ownVerification(client, CLIENT_VERIFICATION_PATH)).status,
    "antes de enviarla",
  ).toBe("unverified");

  await requestClientVerification(client);
  expect((await ownVerification(client, CLIENT_VERIFICATION_PATH)).status).toBe("pending");

  const again = await client.post(CLIENT_VERIFICATION_PATH, clientVerificationData());
  expect(again.status(), "segunda solicitud con una pendiente").toBe(409);
  expect(await again.json()).toEqual(VERIFICATION_EXISTS);
  expect((await ownVerification(client, CLIENT_VERIFICATION_PATH)).status, "sigue pendiente").toBe(
    "pending",
  );
});

test("US-031 · C2 · El cliente ve en su cuenta si está pendiente, verificado o rechazado con motivo y puede reenviar", async ({
  signUp,
  adminActor,
}) => {
  const pending = await signUp("client");
  const approved = await signUp("client");
  const rejected = await signUp("client");
  for (const client of [pending, approved, rejected]) await requestClientVerification(client);

  const pendingPage = await pending.context.newPage();
  await pendingPage.goto(ACCOUNT_PAGE);
  const pendingSection = pendingPage.getByRole("region", { name: IDENTITY_SECTION });
  await expect(pendingSection, "pendiente").toContainText(PENDING_TEXT);
  await expect(pendingSection.getByRole("button", { name: RESEND_IDENTITY_BUTTON })).toHaveCount(0);

  const admin = await adminActor();
  await resolveVerification(admin, adminClientVerificationPath(await accountId(approved)), {
    status: "verified",
  });
  await resolveVerification(admin, adminClientVerificationPath(await accountId(rejected)), {
    status: "rejected",
    reason: REJECTION_REASON,
  });

  const approvedPage = await approved.context.newPage();
  await approvedPage.goto(ACCOUNT_PAGE);
  const approvedSection = approvedPage.getByRole("region", { name: IDENTITY_SECTION });
  await expect(approvedSection, "verificada").toContainText(VERIFIED_TEXT);
  await expect(approvedSection, "ya no está pendiente").not.toContainText(PENDING_TEXT);

  expect(await ownVerification(rejected, CLIENT_VERIFICATION_PATH)).toMatchObject({
    status: "rejected",
    reason: REJECTION_REASON,
  });
  const rejectedPage = await rejected.context.newPage();
  await rejectedPage.goto(ACCOUNT_PAGE);
  const rejectedSection = rejectedPage.getByRole("region", { name: IDENTITY_SECTION });
  await expect(rejectedSection, "rechazada").toContainText(REJECTED_TEXT);
  await expect(rejectedSection, "motivo del rechazo").toContainText(REJECTION_REASON);
  await expect(
    rejectedSection.getByRole("button", { name: RESEND_IDENTITY_BUTTON }),
    "opción de reenviar",
  ).toBeVisible();

  // Tras un rechazo puede volver a enviarla.
  await requestClientVerification(rejected);
  expect((await ownVerification(rejected, CLIENT_VERIFICATION_PATH)).status).toBe("pending");
});

test("US-031 · C3 · El proveedor ve en cada solicitud si el cliente tiene la identidad verificada", async ({
  signUp,
  adminActor,
}) => {
  const provider = await signUp("provider");
  const verified = await signUp("client");
  const unverified = await signUp("client");
  const verifiedListing = await provider.publishListing();
  const unverifiedListing = await provider.publishListing();
  const verifiedRequest = await verified.requestReservation(verifiedListing.id);
  const unverifiedRequest = await unverified.requestReservation(unverifiedListing.id);
  await requestClientVerification(verified);

  const seen = async () => {
    const res = await provider.get("/api/provider/reservations");
    expect(res.status(), "consultar las solicitudes recibidas").toBe(200);
    const requests = (await res.json()) as Record<string, unknown>[];
    return {
      verified: requests.find((r) => r.id === verifiedRequest.id)?.[CLIENT_VERIFIED_FIELD],
      unverified: requests.find((r) => r.id === unverifiedRequest.id)?.[CLIENT_VERIFIED_FIELD],
    };
  };
  expect(await seen(), "pendiente aún no cuenta como verificado").toEqual({
    verified: false,
    unverified: false,
  });

  const admin = await adminActor();
  await resolveVerification(admin, adminClientVerificationPath(await accountId(verified)), {
    status: "verified",
  });
  expect(await seen(), "tras la aprobación").toEqual({ verified: true, unverified: false });

  const page = await provider.context.newPage();
  await page.goto(PROVIDER_REQUESTS_PAGE);
  const rows = page.getByRole("list", { name: "Solicitudes pendientes" }).getByRole("listitem");
  const verifiedRow = rows.filter({ hasText: verifiedListing.title });
  const unverifiedRow = rows.filter({ hasText: unverifiedListing.title });
  await expect(verifiedRow, "cliente verificado").toContainText(CLIENT_VERIFIED_TEXT);
  await expect(unverifiedRow, "cliente sin verificar").toContainText(CLIENT_UNVERIFIED_TEXT);
  await expect(unverifiedRow).not.toContainText(CLIENT_VERIFIED_TEXT);
});

test("US-031 · C4 · Con datos incompletos el formulario da error sin cambiar el estado y sin sesión se pide iniciar sesión", async ({
  signUp,
  visitor,
}) => {
  const client = await signUp("client");
  const { fullName } = clientVerificationData();

  const incomplete = await client.post(CLIENT_VERIFICATION_PATH, { fullName });
  expect(incomplete.status(), "enviar sin número de documento").toBe(400);
  expect(await incomplete.json()).toEqual(INVALID_DOCUMENT_NUMBER);

  const page = await client.context.newPage();
  await page.goto(ACCOUNT_PAGE);
  const section = page.getByRole("region", { name: IDENTITY_SECTION });
  await section.getByLabel(FULL_NAME_LABEL).fill(fullName);
  await section.getByRole("button", { name: SEND_IDENTITY_BUTTON }).click();
  await expect(section.getByText(DOCUMENT_NUMBER_ERROR), "error del campo vacío").toBeVisible();
  await expect(section.getByLabel(DOCUMENT_NUMBER_LABEL)).toHaveAttribute("aria-invalid", "true");
  await expect(section, "no queda pendiente").not.toContainText(PENDING_TEXT);
  expect(
    (await ownVerification(client, CLIENT_VERIFICATION_PATH)).status,
    "el estado no cambia",
  ).toBe("unverified");

  // Sin sesión.
  for (const res of [
    await visitor.post(CLIENT_VERIFICATION_PATH, clientVerificationData()),
    await visitor.get(CLIENT_VERIFICATION_PATH),
  ]) {
    expect(res.status(), `sin sesión: ${res.url()}`).toBe(401);
    expect(await res.json()).toEqual(UNAUTHORIZED);
  }
  const visitorPage = await visitor.context.newPage();
  await visitorPage.goto(ACCOUNT_PAGE);
  await expect(visitorPage, "a iniciar sesión").toHaveURL(new RegExp(`${LOGIN_PAGE}(\\?|$)`));
});
