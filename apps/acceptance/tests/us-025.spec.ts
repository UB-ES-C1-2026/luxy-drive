import type { Actor } from "../support/actors";
import {
  ADMIN_PAGE,
  ADMIN_PROVIDER_VERIFICATIONS_PATH,
  accountId,
  adminList,
  adminProviderVerificationPath,
  catalogEntry,
  createProfile,
  expect,
  expectNoHorizontalOverflow,
  FORBIDDEN,
  LEGAL_NAME_LABEL,
  LOGIN_PAGE,
  MOBILE,
  ownVerification,
  PENDING_TEXT,
  PROVIDER_PROFILE_PAGE,
  PROVIDER_QUEUE_LABEL,
  PROVIDER_VERIFICATION_PATH,
  providerVerificationData,
  publicDetail,
  publicProviderPage,
  publicProviderPath,
  type QueueItem,
  REJECTED_TEXT,
  REQUEST_VERIFICATION_BUTTON,
  requestProviderVerification,
  resolveVerification,
  SEND_VERIFICATION_BUTTON,
  TAX_ID_LABEL,
  test,
  UNAUTHORIZED,
  VERIFIED_BADGE,
  VERIFIED_FIELD,
} from "../support/sprint-3-admin";

// US-025 · Resolver la verificación de un proveedor — https://trello.com/c/vO1rdTbI

const REJECTION_REASON = "QA · Los datos de la empresa no coinciden con el registro";

/** Lo que cualquiera ve del proveedor: detalle y catálogo de su anuncio y su perfil público. */
async function publicVerified(visitor: Actor, providerId: number, listingId: number) {
  const detail = await publicDetail(visitor, listingId);
  expect(detail.status, "detalle público del anuncio").toBe(200);
  const entry = await catalogEntry(visitor, listingId);
  expect(entry, "el anuncio sigue en el catálogo").toBeDefined();
  const profile = await visitor.get(publicProviderPath(providerId));
  expect(profile.status(), "perfil público del proveedor").toBe(200);
  return {
    detail: detail.body[VERIFIED_FIELD],
    catalog: entry?.[VERIFIED_FIELD],
    profile: (await profile.json())[VERIFIED_FIELD],
  };
}

test("US-025 · C1 · El administrador aprueba al proveedor pendiente y su distintivo se ve en sus experiencias y perfil", async ({
  signUp,
  visitor,
  adminActor,
}) => {
  const provider = await signUp("provider");
  const profile = await createProfile(provider);
  const providerId = await accountId(provider);
  const listing = await provider.publishListing();
  await requestProviderVerification(provider);
  expect((await ownVerification(provider, PROVIDER_VERIFICATION_PATH)).status).toBe("pending");
  expect(
    await publicVerified(visitor, providerId, listing.id),
    "pendiente: todavía no aparece como verificado",
  ).toEqual({ detail: false, catalog: false, profile: false });

  const admin = await adminActor();
  const queue = await adminList<QueueItem>(admin, ADMIN_PROVIDER_VERIFICATIONS_PATH);
  expect(queue.find((item) => item.id === providerId)?.status, "en la cola del admin").toBe(
    "pending",
  );
  await resolveVerification(admin, adminProviderVerificationPath(providerId), {
    status: "verified",
  });

  expect((await ownVerification(provider, PROVIDER_VERIFICATION_PATH)).status).toBe("verified");
  expect(
    await publicVerified(visitor, providerId, listing.id),
    "aprobado: verificado en detalle, catálogo y perfil",
  ).toEqual({ detail: true, catalog: true, profile: true });

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${listing.id}`);
  await expect(page.getByRole("heading", { name: listing.title })).toBeVisible();
  await expect(page.getByText(VERIFIED_BADGE), "distintivo en el detalle").toBeVisible();
  await page.goto(publicProviderPage(providerId));
  await expect(page.getByRole("heading", { name: profile.tradeName })).toBeVisible();
  await expect(page.getByText(VERIFIED_BADGE), "distintivo en el perfil público").toBeVisible();
});

test("US-025 · C2 · Pendiente o rechazado no aparece como verificado y el proveedor ve el motivo del rechazo", async ({
  signUp,
  visitor,
  adminActor,
}) => {
  const pending = await signUp("provider");
  const pendingProfile = await createProfile(pending);
  const pendingId = await accountId(pending);
  const pendingListing = await pending.publishListing();
  await requestProviderVerification(pending);

  const rejected = await signUp("provider");
  const rejectedProfile = await createProfile(rejected);
  const rejectedId = await accountId(rejected);
  const rejectedListing = await rejected.publishListing();
  await requestProviderVerification(rejected);

  // Pendiente: sin distintivo para nadie.
  expect((await ownVerification(pending, PROVIDER_VERIFICATION_PATH)).status).toBe("pending");
  expect(
    await publicVerified(visitor, pendingId, pendingListing.id),
    "pendiente: no aparece como verificado",
  ).toEqual({ detail: false, catalog: false, profile: false });
  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${pendingListing.id}`);
  await expect(page.getByRole("heading", { name: pendingListing.title })).toBeVisible();
  await expect(page.getByText(VERIFIED_BADGE), "pendiente: sin distintivo").toHaveCount(0);
  await page.goto(publicProviderPage(pendingId));
  await expect(page.getByRole("heading", { name: pendingProfile.tradeName })).toBeVisible();
  await expect(page.getByText(VERIFIED_BADGE), "pendiente: sin distintivo").toHaveCount(0);

  // Rechazado con motivo.
  const admin = await adminActor();
  await resolveVerification(admin, adminProviderVerificationPath(rejectedId), {
    status: "rejected",
    reason: REJECTION_REASON,
  });
  expect(await ownVerification(rejected, PROVIDER_VERIFICATION_PATH)).toMatchObject({
    status: "rejected",
    reason: REJECTION_REASON,
  });
  expect(
    await publicVerified(visitor, rejectedId, rejectedListing.id),
    "rechazado: no aparece como verificado",
  ).toEqual({ detail: false, catalog: false, profile: false });
  await page.goto(`/experiencias/${rejectedListing.id}`);
  await expect(page.getByRole("heading", { name: rejectedListing.title })).toBeVisible();
  await expect(page.getByText(VERIFIED_BADGE), "rechazado: sin distintivo").toHaveCount(0);
  await page.goto(publicProviderPage(rejectedId));
  await expect(page.getByRole("heading", { name: rejectedProfile.tradeName })).toBeVisible();
  await expect(page.getByText(VERIFIED_BADGE), "rechazado: sin distintivo").toHaveCount(0);

  // El proveedor rechazado ve el motivo en su zona.
  const own = await rejected.context.newPage();
  await own.goto(PROVIDER_PROFILE_PAGE);
  await expect(own.getByText(REJECTED_TEXT).first(), "estado rechazado").toBeVisible();
  await expect(own.getByText(REJECTION_REASON), "motivo del rechazo").toBeVisible();
});

test("US-025 · C3 · Cliente, proveedor o visitante no acceden al panel ni resuelven, y el estado no cambia", async ({
  signUp,
  visitor,
  adminActor,
}) => {
  const provider = await signUp("provider");
  await createProfile(provider);
  const providerId = await accountId(provider);
  await requestProviderVerification(provider);
  const client = await signUp("client");
  const other = await signUp("provider");

  const attempts: [string, Actor, number, unknown][] = [
    ["un cliente", client, 403, FORBIDDEN],
    ["otro proveedor", other, 403, FORBIDDEN],
    ["el propio proveedor", provider, 403, FORBIDDEN],
    ["un visitante sin sesión", visitor, 401, UNAUTHORIZED],
  ];
  for (const [who, actor, status, error] of attempts) {
    const list = await actor.get(ADMIN_PROVIDER_VERIFICATIONS_PATH);
    expect(list.status(), `${who} consulta la cola de verificación`).toBe(status);
    expect(await list.json()).toEqual(error);
    const resolve = await actor.patch(adminProviderVerificationPath(providerId), {
      status: "verified",
    });
    expect(resolve.status(), `${who} aprueba la verificación`).toBe(status);
    expect(await resolve.json()).toEqual(error);
  }
  expect(
    (await ownVerification(provider, PROVIDER_VERIFICATION_PATH)).status,
    "el estado no cambia",
  ).toBe("pending");

  const page = await visitor.context.newPage();
  await page.goto(ADMIN_PAGE);
  await expect(page, "el visitante va a iniciar sesión").toHaveURL(
    new RegExp(`${LOGIN_PAGE}(\\?|$)`),
  );

  const admin = await adminActor();
  const queue = await adminList<QueueItem>(admin, ADMIN_PROVIDER_VERIFICATIONS_PATH);
  expect(
    queue.find((item) => item.id === providerId)?.status,
    "sigue pendiente en la cola del admin",
  ).toBe("pending");
});

test("US-025 · C4 · El proveedor solicita la verificación en escritorio y a 375 px y queda pendiente en la cola", async ({
  signUp,
  adminActor,
}) => {
  const mobile = await signUp("provider");
  const desktop = await signUp("provider");
  const requests: [string, Actor, string][] = [];
  for (const [where, provider] of [
    ["móvil de 375 px", mobile],
    ["escritorio", desktop],
  ] as const) {
    const { tradeName } = await createProfile(provider);
    requests.push([where, provider, tradeName]);
    const page = await provider.context.newPage();
    if (where !== "escritorio") await page.setViewportSize(MOBILE);
    await page.goto(PROVIDER_PROFILE_PAGE);
    await page.getByRole("button", { name: REQUEST_VERIFICATION_BUTTON }).click();
    const data = providerVerificationData();
    await page.getByLabel(LEGAL_NAME_LABEL).fill(data.legalName);
    await page.getByLabel(TAX_ID_LABEL).fill(data.taxId);
    await page.getByRole("button", { name: SEND_VERIFICATION_BUTTON }).click();
    await expect(page.getByText(PENDING_TEXT).first(), `pendiente en ${where}`).toBeVisible();
    await expectNoHorizontalOverflow(page, `/proveedor/perfil (${where})`);
    expect(
      (await ownVerification(provider, PROVIDER_VERIFICATION_PATH)).status,
      `estado tras enviar en ${where}`,
    ).toBe("pending");
  }

  const admin = await adminActor();
  const queue = await adminList<QueueItem>(admin, ADMIN_PROVIDER_VERIFICATIONS_PATH);
  const page = await admin.context.newPage();
  await page.setViewportSize(MOBILE);
  await page.goto(ADMIN_PAGE);
  for (const [where, provider, tradeName] of requests) {
    const id = await accountId(provider);
    expect(queue.find((item) => item.id === id)?.status, `cola por API (${where})`).toBe("pending");
    // SUPUESTO: la cola enseña el nombre comercial del perfil de empresa.
    await expect(
      page.getByRole("list", { name: PROVIDER_QUEUE_LABEL }).getByRole("listitem").filter({
        hasText: tradeName,
      }),
      `cola del panel (${where})`,
    ).toHaveCount(1);
  }
  await expectNoHorizontalOverflow(page, "/admin a 375 px");
});
