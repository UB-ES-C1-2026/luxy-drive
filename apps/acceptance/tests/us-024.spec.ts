import {
  expect,
  FORBIDDEN,
  inboxOf,
  MARK_ALL_READ_BUTTON,
  MARK_READ_BUTTON,
  NOTIFICATIONS_PATH,
  NOTIFICATIONS_TOGGLE_LABEL,
  notificationItem,
  PREFERENCES_PATH,
  READ_ALL_PATH,
  RESERVATION_CHANGES_FIELD,
  readNotificationPath,
  reservationChangesOf,
  reservationOn,
  STATUS_LABEL,
  setReservationChanges,
  test,
  UNAUTHORIZED,
  unreadCounterName,
} from "../support/sprint-3-grupo";
import { decide, madridDate } from "../support/sprint-3-reservas";

// US-024 · Enterarme de un cambio en mi reserva — https://trello.com/c/X0Abzffy

test("US-024 · C1 · Al confirmar o rechazar su solicitud, el cliente ve un aviso con experiencia, estado y fecha de Madrid", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  // CRITERIO (supuestos de US-024): los avisos están activados por defecto.
  const confirmed = await reservationOn(provider, client, "confirmed");
  const rejected = await reservationOn(provider, client, "rejected");

  const inbox = await inboxOf(client);
  expect(inbox.unreadCount, "dos avisos nuevos sin leer").toBe(2);
  for (const [{ listing, reservation }, status] of [
    [confirmed, "confirmed"],
    [rejected, "rejected"],
  ] as const) {
    const notice = inbox.notifications.find((n) => n.reservationId === reservation.id);
    expect(notice, `aviso de «${listing.title}»`).toBeDefined();
    expect(notice?.experienceTitle).toBe(listing.title);
    expect(notice?.status).toBe(status);
    expect(notice?.read).toBe(false);
    expect(
      Math.abs(Date.parse(notice?.createdAt ?? "") - Date.now()),
      "generado hace un momento",
    ).toBeLessThan(5 * 60_000);
  }

  const page = await client.context.newPage();
  await page.goto("/cuenta");
  for (const [{ listing, reservation }, status] of [
    [confirmed, "confirmed"],
    [rejected, "rejected"],
  ] as const) {
    const createdAt =
      inbox.notifications.find((n) => n.reservationId === reservation.id)?.createdAt ?? "";
    const item = notificationItem(page, listing.title);
    await expect(item, `ver el aviso de «${listing.title}»`).toHaveCount(1);
    await expect(item).toContainText(STATUS_LABEL[status]);
    await expect(item).toContainText(madridDate(createdAt));
  }
});

test("US-024 · C2 · Al marcar los avisos como leídos el contador de pendientes se actualiza al momento", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const first = await reservationOn(provider, client, "confirmed");
  await reservationOn(provider, client, "rejected");

  const page = await client.context.newPage();
  await page.goto("/cuenta");
  await expect(page.getByRole("link", { name: unreadCounterName(2) })).toBeVisible();

  // Uno a uno: el contador baja sin recargar la página.
  // La pantalla actualiza el contador antes de que responda la API: se espera a la respuesta del
  // PATCH antes de consultar la API, o la consulta puede llegar antes que el cambio.
  await Promise.all([
    page.waitForResponse(
      (res) =>
        res.request().method() === "PATCH" && /\/api\/notifications\/\d+\/read$/.test(res.url()),
    ),
    notificationItem(page, first.listing.title)
      .getByRole("button", { name: MARK_READ_BUTTON })
      .click(),
  ]);
  await expect(page.getByRole("link", { name: unreadCounterName(1) })).toBeVisible();
  const afterOne = await inboxOf(client);
  expect(afterOne.unreadCount).toBe(1);
  expect(
    afterOne.notifications.find((n) => n.reservationId === first.reservation.id)?.read,
    "el aviso marcado está leído",
  ).toBe(true);

  // Todos a la vez: sin pendientes, el contador desaparece.
  await Promise.all([
    page.waitForResponse(
      (res) => res.request().method() === "PATCH" && res.url().endsWith(READ_ALL_PATH),
    ),
    page.getByRole("button", { name: MARK_ALL_READ_BUTTON }).click(),
  ]);
  await expect(page.getByRole("link", { name: /sin leer/ })).toHaveCount(0);
  const afterAll = await inboxOf(client);
  expect(afterAll.unreadCount).toBe(0);
  expect(afterAll.notifications.map((n) => n.read)).toEqual([true, true]);
});

test("US-024 · C3 · Con los avisos desactivados un cambio de estado no genera ningún aviso", async ({
  signUp,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");

  // Activados por defecto: un rechazo genera su aviso.
  expect(await reservationChangesOf(client), "activados por defecto").toBe(true);
  const before = await reservationOn(provider, client, "rejected");
  expect((await inboxOf(client)).notifications.map((n) => n.reservationId)).toEqual([
    before.reservation.id,
  ]);

  // El cliente los desactiva en su cuenta.
  const page = await client.context.newPage();
  await page.goto("/cuenta");
  const toggle = page.getByLabel(NOTIFICATIONS_TOGGLE_LABEL);
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect
    .poll(() => reservationChangesOf(client), { message: "preferencia guardada" })
    .toBe(false);

  // Ni confirmar ni rechazar generan avisos nuevos.
  const confirmed = await reservationOn(provider, client, "pending");
  const rejected = await reservationOn(provider, client, "pending");
  await decide(provider, confirmed.reservation.id, "confirmed");
  await decide(provider, rejected.reservation.id, "rejected");
  const inbox = await inboxOf(client);
  expect(
    inbox.notifications.map((n) => n.reservationId),
    "solo el aviso de antes de desactivarlos",
  ).toEqual([before.reservation.id]);
  expect(inbox.unreadCount).toBe(1);
});

test("US-024 · C4 · Otra cuenta o un visitante no consultan ni modifican los avisos o preferencias ajenos", async ({
  signUp,
  visitor,
}) => {
  const provider = await signUp("provider");
  const owner = await signUp("client");
  const other = await signUp("client");
  const { reservation } = await reservationOn(provider, owner, "confirmed");
  const [notice] = (await inboxOf(owner)).notifications;
  expect(notice?.reservationId, "el titular tiene su aviso").toBe(reservation.id);
  const noticeId = notice?.id ?? 0;

  // Otro cliente: no ve el aviso ajeno ni puede marcarlo; sus acciones solo le afectan a él.
  expect(
    (await inboxOf(other)).notifications.map((n) => n.id),
    "no ve los avisos del titular",
  ).not.toContain(noticeId);
  const markOther = await other.patch(readNotificationPath(noticeId), {});
  expect(markOther.status(), "marcar como leído un aviso ajeno").toBe(403);
  expect(await markOther.json()).toEqual({ error: FORBIDDEN });
  expect((await other.patch(READ_ALL_PATH, {})).status(), "marcar todos los suyos").toBe(200);
  expect((await setReservationChanges(other, false)).status(), "cambiar las suyas").toBe(200);

  // Sin sesión: nada.
  for (const [what, res] of [
    ["consultar avisos y preferencias", await visitor.get(NOTIFICATIONS_PATH)],
    ["marcar un aviso", await visitor.patch(readNotificationPath(noticeId), {})],
    ["marcar todos", await visitor.patch(READ_ALL_PATH, {})],
    [
      "cambiar preferencias",
      await visitor.patch(PREFERENCES_PATH, { [RESERVATION_CHANGES_FIELD]: false }),
    ],
  ] as const) {
    expect(res.status(), `sin sesión: ${what}`).toBe(401);
    expect(await res.json()).toEqual({ error: UNAUTHORIZED });
  }

  // Lo del titular sigue igual.
  const inbox = await inboxOf(owner);
  expect(inbox.unreadCount).toBe(1);
  expect(inbox.notifications.find((n) => n.id === noticeId)?.read, "sigue sin leer").toBe(false);
  expect(await reservationChangesOf(owner), "sus avisos siguen activados").toBe(true);
});
