import { randomUUID } from "node:crypto";
import type { Actor } from "../support/actors";
import {
  ALREADY_REVIEWED,
  ALREADY_REVIEWED_MESSAGE,
  averageText,
  COMMENT_LABEL,
  cancelReservationPath,
  expect,
  expectNoHorizontalScroll,
  experienceReviewsPath,
  INVALID_COMMENT,
  INVALID_RATING,
  MAX_COMMENT,
  MOBILE,
  RATE_BUTTON,
  REVIEW_INVALID_STATUS,
  REVIEW_NOT_ALLOWED,
  REVIEW_REFUSED_STATUS,
  REVIEWED_LABEL,
  REVIEWS_PATH,
  REVIEWS_SECTION,
  type ReviewInput,
  type ReviewSummary,
  ratingOption,
  reviewCountText,
  SUBMIT_REVIEW,
  test,
} from "../support/sprint-3-catalogo";

// US-022 · Valorar una experiencia ya realizada — https://trello.com/c/gIWURbJf
// Contrato: support/sprint-3-catalogo.ts (issues #148 y #158; status y códigos, SUPUESTO).
//
// Entorno: C1, C2 y la parte "valorar dos veces" de C3 necesitan una reserva confirmed con el
// servicio ya pasado. Hoy no se puede crear desde fuera sin esperar y las issues #148/#158 no
// dicen cómo: sigue pedida al equipo una ruta de QA solo para dev y staging (PETICIÓN, fixture
// `finishedReservation`, ver el fichero de soporte).

const comment = () => `QA · Comentario ${randomUUID().slice(0, 8)}`;

async function reviewsOf(actor: Actor, experienceId: number) {
  const res = await actor.get(experienceReviewsPath(experienceId));
  expect(res.status(), "consultar las valoraciones").toBe(200);
  return (await res.json()) as ReviewSummary;
}

test("US-022 · C1 · El cliente valora desde su cuenta una reserva ya realizada y la reserva se muestra valorada", async ({
  finishedReservation,
  visitor,
}) => {
  const { client, reservation } = await finishedReservation();
  const text = comment();

  const page = await client.context.newPage();
  await page.goto("/cuenta");
  const item = page
    .getByRole("list", { name: "Mis reservas" })
    .getByRole("listitem")
    .filter({ hasText: reservation.experienceTitle });
  await item.getByRole("button", { name: RATE_BUTTON }).click();

  const form = page.getByRole("dialog");
  await form.getByRole("radio", { name: ratingOption(5) }).check();
  await form.getByRole("textbox", { name: COMMENT_LABEL }).fill(text);
  await form.getByRole("button", { name: SUBMIT_REVIEW }).click();

  await expect(item, "la reserva se muestra como valorada").toContainText(REVIEWED_LABEL);
  await expect(
    item.getByRole("button", { name: RATE_BUTTON }),
    "ya no se ofrece valorar",
  ).toHaveCount(0);

  // Queda asociada al anuncio.
  const summary = await reviewsOf(visitor, reservation.experienceId);
  expect(summary.reviews, "valoración guardada en el anuncio").toContainEqual(
    expect.objectContaining({ rating: 5, comment: text }),
  );
});

// Una experiencia admite una sola reserva confirmed (SP-003), así que cada anuncio tiene como
// mucho una valoración: la media coincide con ella y el orden de los comentarios no se puede
// observar con más de uno. Ver la revisión de testabilidad.
test("US-022 · C2 · El detalle muestra la media, el total de valoraciones y los comentarios del más reciente al más antiguo", async ({
  finishedReservation,
  visitor,
}) => {
  const { client, reservation } = await finishedReservation();
  const review: ReviewInput = { reservationId: reservation.id, rating: 4, comment: comment() };
  const created = await client.post(REVIEWS_PATH, review);
  expect(created.status(), "valorar la reserva").toBe(201);

  const summary = await reviewsOf(visitor, reservation.experienceId);
  expect(summary, "media y total").toMatchObject({ average: 4, total: 1 });
  expect(
    summary.reviews.map((r) => r.comment),
    "comentarios",
  ).toEqual([review.comment]);
  const dates = summary.reviews.map((r) => new Date(r.createdAt).getTime());
  expect(dates, "del más reciente al más antiguo").toEqual([...dates].sort((a, b) => b - a));

  const page = await visitor.context.newPage();
  await page.goto(`/experiencias/${reservation.experienceId}`);
  const section = page.getByRole("region", { name: REVIEWS_SECTION });
  await expect(section.getByText(averageText(4), { exact: true }), "media").toBeVisible();
  await expect(section.getByText(reviewCountText(1)), "número de valoraciones").toBeVisible();
  await expect(section.getByText(review.comment), "comentario").toBeVisible();
});

test("US-022 · C3 · Una reserva pendiente, rechazada, anulada, futura o ya valorada no se puede valorar y se explica el motivo", async ({
  signUp,
  finishedReservation,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const review = (reservationId: number) =>
    client.post(REVIEWS_PATH, { reservationId, rating: 5, comment: comment() });

  const pending = await client.requestReservation((await provider.publishListing()).id);

  const rejected = await client.requestReservation((await provider.publishListing()).id);
  const reject = await provider.patch(`/api/provider/reservations/${rejected.id}`, {
    status: "rejected",
  });
  expect(reject.status(), "rechazar la solicitud").toBe(200);

  const future = await client.requestReservation((await provider.publishListing()).id);
  const confirm = await provider.patch(`/api/provider/reservations/${future.id}`, {
    status: "confirmed",
  });
  expect(confirm.status(), "confirmar la solicitud").toBe(200);

  for (const [what, reservation] of [
    ["pending", pending],
    ["rejected", rejected],
    ["confirmed con servicio futuro", future],
  ] as const) {
    const res = await review(reservation.id);
    expect(res.status(), `valorar una reserva ${what}`).toBe(REVIEW_REFUSED_STATUS);
    expect(await res.json(), `valorar una reserva ${what}`).toEqual(REVIEW_NOT_ALLOWED);
  }

  // cancelled llega con US-026 (mismo sprint).
  const cancelled = await client.requestReservation((await provider.publishListing()).id);
  const cancel = await client.patch(cancelReservationPath(cancelled.id), {});
  expect(cancel.status(), "anular la solicitud (US-026)").toBe(200);
  const onCancelled = await review(cancelled.id);
  expect(onCancelled.status(), "valorar una reserva cancelled").toBe(REVIEW_REFUSED_STATUS);
  expect(await onCancelled.json(), "valorar una reserva cancelled").toEqual(REVIEW_NOT_ALLOWED);

  // Valorar dos veces la misma reserva. El cliente abre el formulario en /cuenta y, mientras
  // tanto, la reserva se valora desde otra pestaña: al enviar, el formulario explica el motivo.
  const done = await finishedReservation();
  const page = await done.client.context.newPage();
  await page.goto("/cuenta");
  await page
    .getByRole("list", { name: "Mis reservas" })
    .getByRole("listitem")
    .filter({ hasText: done.reservation.experienceTitle })
    .getByRole("button", { name: RATE_BUTTON })
    .click();
  const form = page.getByRole("dialog");
  await form.getByRole("radio", { name: ratingOption(4) }).check();
  await form.getByRole("textbox", { name: COMMENT_LABEL }).fill(comment());

  const first = await done.client.post(REVIEWS_PATH, {
    reservationId: done.reservation.id,
    rating: 5,
    comment: comment(),
  });
  expect(first.status(), "primera valoración").toBe(201);
  const second = await done.client.post(REVIEWS_PATH, {
    reservationId: done.reservation.id,
    rating: 3,
    comment: comment(),
  });
  expect(second.status(), "segunda valoración de la misma reserva").toBe(REVIEW_REFUSED_STATUS);
  expect(await second.json(), "segunda valoración de la misma reserva").toEqual(ALREADY_REVIEWED);

  await form.getByRole("button", { name: SUBMIT_REVIEW }).click();
  await expect(
    form.getByText(ALREADY_REVIEWED_MESSAGE),
    "el formulario explica el motivo",
  ).toBeVisible();
});

// Las reglas de formato se validan antes que las de negocio (zod en la ruta, como el resto de la
// API), así que basta una reserva pending para comprobar el rechazo por formato.
test("US-022 · C4 · Puntuación fuera de 1-5 o comentario vacío o de más de 500 no se registra y da error junto al campo, en escritorio y a 375 px", async ({
  signUp,
  finishedReservation,
}) => {
  const provider = await signUp("provider");
  const client = await signUp("client");
  const pendingListing = await provider.publishListing();
  const { id } = await client.requestReservation(pendingListing.id);

  const cases: [string, ReviewInput, { error: string }][] = [
    ["puntuación 0", { reservationId: id, rating: 0, comment: comment() }, INVALID_RATING],
    ["puntuación 6", { reservationId: id, rating: 6, comment: comment() }, INVALID_RATING],
    ["puntuación 3,5", { reservationId: id, rating: 3.5, comment: comment() }, INVALID_RATING],
    ["comentario vacío", { reservationId: id, rating: 5, comment: "" }, INVALID_COMMENT],
    ["comentario en blanco", { reservationId: id, rating: 5, comment: "   " }, INVALID_COMMENT],
    [
      `comentario de ${MAX_COMMENT + 1} caracteres`,
      { reservationId: id, rating: 5, comment: "a".repeat(MAX_COMMENT + 1) },
      INVALID_COMMENT,
    ],
  ];
  for (const [what, body, error] of cases) {
    const res = await client.post(REVIEWS_PATH, body);
    expect(res.status(), what).toBe(REVIEW_INVALID_STATUS);
    expect(await res.json(), what).toEqual(error);
  }
  expect((await reviewsOf(client, pendingListing.id)).total, "no se registra nada").toBe(0);

  // En escritorio y a 375 px, el formulario marca el campo y explica el error a su lado.
  const done = await finishedReservation();
  for (const viewport of ["escritorio", "móvil"] as const) {
    const page = await done.client.context.newPage();
    if (viewport === "móvil") await page.setViewportSize(MOBILE);
    await page.goto("/cuenta");
    await page
      .getByRole("list", { name: "Mis reservas" })
      .getByRole("listitem")
      .filter({ hasText: done.reservation.experienceTitle })
      .getByRole("button", { name: RATE_BUTTON })
      .click();
    const form = page.getByRole("dialog");
    await form.getByRole("radio", { name: ratingOption(5) }).check();
    const field = form.getByRole("textbox", { name: COMMENT_LABEL });
    await field.fill("");
    await form.getByRole("button", { name: SUBMIT_REVIEW }).click();
    await expect(field, `${viewport}: comentario marcado con error`).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(field, `${viewport}: mensaje junto al campo`).toHaveAccessibleDescription(/.+/);
    if (viewport === "móvil") await expectNoHorizontalScroll(page, "formulario de valoración");
    await page.close();
  }
  expect(
    (await reviewsOf(done.client, done.reservation.experienceId)).total,
    "no se registra ninguna valoración",
  ).toBe(0);
});
