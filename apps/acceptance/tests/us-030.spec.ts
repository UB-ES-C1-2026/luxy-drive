import type { Actor } from "../support/actors";
import {
  ADMIN_PAGE,
  ADMIN_REPORTS_PATH,
  adminList,
  adminReportPath,
  CONFIRM_BUTTON,
  expect,
  FORBIDDEN,
  HIDDEN_DETAIL_STATUSES,
  HIDE_ACTION,
  HIDE_BUTTON,
  INVALID_REASON,
  MODERATION_REASON_ERROR,
  MODERATION_REASON_LABEL,
  offerIds,
  publicDetail,
  REPORT_QUEUE_LABEL,
  type Report,
  report,
  reportPath,
  test,
  UNAUTHORIZED,
} from "../support/sprint-3-admin";
import { launchOffer } from "../support/sprint-3-catalogo";

// US-030 · Ocultar un contenido denunciado — https://trello.com/c/al56Wr8J

const REPORT_REASON = "QA · El anuncio parece un fraude";
const MODERATION_REASON = "QA · Contenido fraudulento confirmado por moderación";

/** El anuncio sigue a la vista de todos: en el catálogo y con su detalle público. */
async function expectStillVisible(visitor: Actor, experienceId: number, why: string) {
  expect(await visitor.catalogIds(), `${why}: sigue en el catálogo`).toContain(experienceId);
  expect((await publicDetail(visitor, experienceId)).status, `${why}: detalle público`).toBe(200);
}

test("US-030 · C1 · Un usuario con sesión denuncia un anuncio con motivo y queda registrado sin ocultarlo", async ({
  signUp,
  visitor,
  adminActor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing();
  const client = await signUp("client");
  const otherProvider = await signUp("provider");

  const byClient = await report(client, listing.id, REPORT_REASON);
  const byProvider = await report(otherProvider, listing.id, `${REPORT_REASON} (proveedor)`);
  const anonymous = await visitor.post(reportPath(listing.id), { reason: REPORT_REASON });
  expect(anonymous.status(), "denunciar sin sesión").toBe(401);
  expect(await anonymous.json()).toEqual(UNAUTHORIZED);
  await expectStillVisible(visitor, listing.id, "tras las denuncias");

  const admin = await adminActor();
  const reports = await adminList<Report>(admin, ADMIN_REPORTS_PATH);
  for (const [who, created, reason] of [
    ["cliente", byClient, REPORT_REASON],
    ["proveedor", byProvider, `${REPORT_REASON} (proveedor)`],
  ] as const) {
    expect(
      reports.find((r) => r.id === created.id),
      `denuncia del ${who} pendiente de revisión`,
    ).toMatchObject({ experienceId: listing.id, reason, status: "pending" });
  }
});

test("US-030 · C2 · El administrador oculta el anuncio con un motivo: sale de catálogo, ofertas y detalle, y el motivo queda registrado", async ({
  signUp,
  visitor,
  adminActor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing();
  await launchOffer(provider, listing.id);
  expect(await offerIds(visitor), "en ofertas antes de ocultarlo").toContain(listing.id);
  const client = await signUp("client");
  const created = await report(client, listing.id, REPORT_REASON);
  await expectStillVisible(visitor, listing.id, "denunciado, aún sin revisar");

  const admin = await adminActor();
  const hide = await admin.patch(adminReportPath(created.id), {
    action: HIDE_ACTION,
    reason: MODERATION_REASON,
  });
  expect(hide.status(), "ocultar con motivo").toBe(200);

  expect(await visitor.catalogIds(), "fuera del catálogo").not.toContain(listing.id);
  expect(await offerIds(visitor), "fuera de ofertas").not.toContain(listing.id);
  expect(HIDDEN_DETAIL_STATUSES, "sin detalle público").toContain(
    (await publicDetail(visitor, listing.id)).status,
  );

  const reports = await adminList<Report>(admin, ADMIN_REPORTS_PATH);
  expect(
    reports.find((r) => r.id === created.id),
    "motivo junto a la acción",
  ).toMatchObject({
    status: "hidden",
    moderationReason: MODERATION_REASON,
  });
});

test("US-030 · C3 · Sin motivo de moderación no se oculta y se pide el motivo", async ({
  signUp,
  visitor,
  adminActor,
}) => {
  const provider = await signUp("provider");
  const listing = await provider.publishListing();
  const client = await signUp("client");
  const created = await report(client, listing.id, REPORT_REASON);

  const admin = await adminActor();
  for (const body of [{ action: HIDE_ACTION }, { action: HIDE_ACTION, reason: "   " }]) {
    const res = await admin.patch(adminReportPath(created.id), body);
    expect(res.status(), `ocultar con ${JSON.stringify(body)}`).toBe(400);
    expect(await res.json()).toEqual(INVALID_REASON);
  }

  const page = await admin.context.newPage();
  await page.goto(ADMIN_PAGE);
  const row = page
    .getByRole("list", { name: REPORT_QUEUE_LABEL })
    .getByRole("listitem")
    .filter({ hasText: listing.title });
  await row.getByRole("button", { name: HIDE_BUTTON }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel(MODERATION_REASON_LABEL)).toBeEmpty();
  await dialog.getByRole("button", { name: CONFIRM_BUTTON }).click();
  await expect(dialog.getByText(MODERATION_REASON_ERROR), "se pide el motivo").toBeVisible();
  await expect(dialog, "el diálogo sigue abierto").toBeVisible();

  await expectStillVisible(visitor, listing.id, "sin motivo no se oculta");
  const reports = await adminList<Report>(admin, ADMIN_REPORTS_PATH);
  expect(reports.find((r) => r.id === created.id)?.status, "sigue pendiente").toBe("pending");
});

test("US-030 · C4 · Cliente, proveedor o visitante no acceden a la moderación ni ocultan, y el anuncio sigue visible", async ({
  signUp,
  visitor,
  adminActor,
}) => {
  const owner = await signUp("provider");
  const listing = await owner.publishListing();
  const client = await signUp("client");
  const created = await report(client, listing.id, REPORT_REASON);
  const otherProvider = await signUp("provider");

  const attempts: [string, Actor, number, unknown][] = [
    ["el cliente que denunció", client, 403, FORBIDDEN],
    ["otro proveedor", otherProvider, 403, FORBIDDEN],
    ["el proveedor del anuncio", owner, 403, FORBIDDEN],
    ["un visitante sin sesión", visitor, 401, UNAUTHORIZED],
  ];
  for (const [who, actor, status, error] of attempts) {
    const list = await actor.get(ADMIN_REPORTS_PATH);
    expect(list.status(), `${who} consulta las denuncias`).toBe(status);
    expect(await list.json()).toEqual(error);
    const hide = await actor.patch(adminReportPath(created.id), {
      action: HIDE_ACTION,
      reason: MODERATION_REASON,
    });
    expect(hide.status(), `${who} oculta el anuncio`).toBe(status);
    expect(await hide.json()).toEqual(error);
  }
  await expectStillVisible(visitor, listing.id, "tras los intentos");

  const admin = await adminActor();
  const reports = await adminList<Report>(admin, ADMIN_REPORTS_PATH);
  expect(reports.find((r) => r.id === created.id)?.status, "sigue pendiente").toBe("pending");
});
