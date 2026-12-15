import { randomUUID } from "node:crypto";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import {
  Actor,
  test as base,
  expect,
  inDays,
  type Listing,
  madridLocal,
  nextMinute,
} from "./actors";

/*
 * Contrato de US-015, US-017, US-022 y US-029 (Sprint 3) para los tests de aceptación.
 *
 * Desde la reescritura de los criterios (12-12-2026) las tarjetas de Trello ya no citan rutas
 * ni códigos de error: eso lo fijan las issues de API y de pantalla (#143/#144, #146/#157,
 * #148/#158 y #150/#159). Todo lo que usan los tests está aquí:
 *   // CRITERIO: viene literal de Trello (o de DESIGN.md).
 *   // ISSUE #n: lo fija la issue de API o de pantalla de la historia.
 *   // SUPUESTO: lo ha elegido QA siguiendo las convenciones de la API; no lo fija nadie. Si el
 *                equipo decide otro contrato, se cambia solo en este fichero.
 *   // PETICIÓN: algo que el entorno tiene que ofrecer y hoy no ofrece.
 */

// ─── Comunes ────────────────────────────────────────────────────────────────────────────

// CRITERIO: "375 px" (US-015 C4, US-022 C4, US-028 C5, US-029 C4).
export const MOBILE = { width: 375, height: 812 };

// SUPUESTO: la categoría de los anuncios de prueba; las imágenes por defecto dependen de ella.
export const QA_CATEGORY = "yacht";

/**
 * La página no tiene scroll horizontal: nada desborda el ancho de la ventana. Se mide cuando
 * las fuentes ya han cargado, porque Inter cambia el ancho del texto.
 */
export async function expectNoHorizontalScroll(page: Page, where: string) {
  const { scrollWidth, clientWidth } = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  expect(scrollWidth, `${where}: sin scroll horizontal`).toBeLessThanOrEqual(clientWidth);
}

/** El status es uno de los admitidos (para criterios que dejan elegir, como "200/204"). */
export function expectStatusIn(res: { status(): number }, allowed: number[], what: string) {
  const status = res.status();
  expect(
    allowed.includes(status),
    `${what}: status ${status}, se espera ${allowed.join("/")}`,
  ).toBe(true);
}

/**
 * Proveedor: crea y publica un anuncio completo con campos extra (p. ej. la imagen).
 * Igual que `Actor.publishListing`, pero dejando pasar los campos nuevos del Sprint 3.
 */
export async function publishListingWith(
  provider: Actor,
  extra: Record<string, unknown> = {},
): Promise<Listing> {
  const created = await provider.post("/api/provider/experiences", {
    title: `QA · Anuncio ${randomUUID().slice(0, 8)}`,
    description: "Anuncio ficticio creado por los tests de aceptación.",
    category: QA_CATEGORY,
    vehicle: "Velero de pruebas",
    location: "Palma",
    capacity: 4,
    price: 1000,
    serviceAt: madridLocal(inDays(3)),
    ...extra,
  });
  expect(created.status(), "crear el anuncio").toBe(201);
  const { id } = (await created.json()) as Listing;
  const published = await provider.post(`/api/provider/experiences/${id}/publish`);
  expect(published.status(), "publicar el anuncio").toBe(200);
  // El fixture `signUp` retira al terminar los anuncios de esta lista.
  provider.published.push(id);
  return published.json();
}

/** Proveedor: lanza una oferta de última hora (contrato de US-016) para que salga en /ofertas. */
export async function launchOffer(provider: Actor, listingId: number) {
  const res = await provider.post(`/api/provider/experiences/${listingId}/offer`, {
    type: "last_minute",
    price: 800,
    until: madridLocal(inDays(1)),
  });
  expect(res.status(), "lanzar la oferta").toBe(201);
}

/** La tarjeta de una experiencia en un listado (/experiencias, /ofertas, sugerencias…). */
export function cardOf(scope: Page | Locator, title: string) {
  return scope.getByRole("article").filter({ hasText: title });
}

// ─── US-015 · Imágenes ──────────────────────────────────────────────────────────────────

// ISSUE #143: catálogo, ofertas y detalle devuelven imageUrl (columna image_url, nullable).
// SUPUESTO: el mismo campo al crear o editar el anuncio.
export const IMAGE_URL_FIELD = "imageUrl";

// ISSUE #143: una URL insegura o mal formada se rechaza con 400 invalid_image_url. Son seguras
// las que empiezan por https:// o /images/.
export const INVALID_IMAGE_URL = { error: "invalid_image_url" };

// SUPUESTO: la imagen por defecto de la categoría es la que la web ya usa hoy en las tarjetas.
export const categoryFallbackImage = (category: string) => `/images/${category}.jpg`;

// SUPUESTO: dominio reservado (.test) que nunca resuelve: una URL https válida que falla al cargar.
export const BROKEN_IMAGE_URL = "https://luxydrive.test/qa/imagen-inexistente.jpg";

// SUPUESTO: una imagen https que sí carga. Se usa la de otra categoría del propio entorno para
// distinguirla de la imagen por defecto del anuncio (yate).
export const realImageUrl = (baseURL: string) =>
  `https://${new URL(baseURL).host}/images/camper.jpg`;

// SUPUESTO: el asistente del proveedor tiene un paso "Imagen"; el resumen enlaza "Editar: Imagen"
// como el resto de pasos.
export const IMAGE_STEP_LABEL = "Imagen";

// SUPUESTO: el error en español explica el formato admitido, así que menciona "https://"
// (CRITERIO: «un mensaje claro indicando que debe corregir la dirección»).
export const IMAGE_URL_ERROR = /https:\/\//;

// CRITERIO (DESIGN.md, listing-card): la foto de la tarjeta es 1:1. El criterio C4 pide que
// «mantengan su proporción sin deformarse».
export const CARD_ASPECT = 1;
// SUPUESTO (packages/ui, ListingPhoto aspect="landscape"): la foto del detalle es 4:3.
// DESIGN.md no fija la relación de aspecto del detalle.
export const DETAIL_ASPECT = 4 / 3;

// SUPUESTO: "alt descriptivo" = el texto alternativo nombra la experiencia (incluye su título).
export const isDescriptiveAlt = (alt: string, title: string) => alt.includes(title);

/** La imagen ha cargado de verdad: no hay icono roto. */
export async function expectImageLoaded(img: Locator, where: string) {
  await expect
    .poll(
      () =>
        img.evaluate(
          (element) =>
            element instanceof HTMLImageElement && element.complete && element.naturalWidth > 0,
        ),
      { message: `${where}: la imagen carga sin icono roto` },
    )
    .toBe(true);
}

/** La caja de la imagen mantiene la relación de aspecto y no se sale de la ventana. */
export async function expectAspect(img: Locator, ratio: number, where: string) {
  const box = await img.boundingBox();
  expect(box, `${where}: la imagen se ve`).not.toBeNull();
  if (!box) return;
  expect(box.width / box.height, `${where}: relación de aspecto`).toBeCloseTo(ratio, 1);
  const viewport = img.page().viewportSize();
  if (viewport) {
    expect(box.x + box.width, `${where}: la imagen no desborda`).toBeLessThanOrEqual(
      viewport.width,
    );
  }
}

// ─── US-017 · Favoritos ─────────────────────────────────────────────────────────────────

// ISSUE #146: GET /api/favorites, POST y DELETE /api/favorites/:experienceId.
// SUPUESTO: GET devuelve resúmenes como los del catálogo (con su id).
export const FAVORITES_PATH = "/api/favorites";
export const favoritePath = (experienceId: number | string) => `/api/favorites/${experienceId}`;
// SUPUESTO: guardar responde 201 (o 200 si ya estaba guardado) y quitar 200/204. Ni el criterio
// nuevo ni la issue #146 fijan estos status.
export const SAVE_FAVORITE_STATUSES = [200, 201];
export const REMOVE_FAVORITE_STATUSES = [200, 204];
// ISSUE #146: 401 sin sesión y 404 si el anuncio no existe o es borrador.
// SUPUESTO: con el cuerpo de error que ya usa la API para un 404.
export const FAVORITE_NOT_FOUND = { error: "not_found" };

// SUPUESTO: etiquetas accesibles del corazón, las del HeartButton de @luxydrive/ui.
export const HEART_SAVE = "Guardar en favoritos";
export const HEART_REMOVE = "Quitar de favoritos";

// ISSUE #157 (y DESIGN.md, colors.primary): corazón guardado en #ff385c.
export const PRIMARY_RGB = "rgb(255, 56, 92)";

// ISSUE #157: sección "Mis favoritos" en /cuenta (CRITERIO: «su sección de favoritos»).
export const FAVORITES_SECTION = /favoritos/i;
// SUPUESTO: estado vacío como el de "Mis reservas" ("Aún no tienes reservas").
export const FAVORITES_EMPTY = "Aún no tienes favoritos";

// ISSUE #157: el visitante anónimo va a /acceso al pulsar el corazón (CRITERIO: «es invitado a
// iniciar sesión»).
export const LOGIN_PATH = /\/acceso(\?|$)/;

/** Un cliente que puede cerrar sesión y volver a entrar con su cuenta. */
export type ReturningClient = { client: Actor; logInAgain: () => Promise<void> };

/** Ids de las experiencias guardadas por el actor. */
export async function favoriteIds(actor: Actor): Promise<number[]> {
  const res = await actor.get(FAVORITES_PATH);
  expect(res.status(), "consultar mis favoritos").toBe(200);
  return ((await res.json()) as { id: number }[]).map((experience) => experience.id);
}

/** Color de relleno del icono de un corazón. */
export function heartFill(heart: Locator) {
  return heart.locator("svg").evaluate((icon) => getComputedStyle(icon).fill);
}

// ─── US-022 · Valoraciones ──────────────────────────────────────────────────────────────

// ISSUE #148: POST /api/reviews, una vez por reserva confirmed ya realizada del cliente.
// PR #195: cuerpo con la reserva, la puntuación y el comentario.
export const REVIEWS_PATH = "/api/reviews";
export type ReviewInput = { reservationId: number; rating: number; comment: string };
// ISSUE #148 y PR #195: GET /api/experiences/:id/reviews con la media (null sin valoraciones),
// el número de valoraciones y la lista del más reciente al más antiguo.
export const experienceReviewsPath = (experienceId: number) =>
  `/api/experiences/${experienceId}/reviews`;
export type ReviewSummary = {
  average: number | null;
  count: number;
  reviews: { rating: number; comment: string; createdAt: string }[];
};

// PR #195: 409 para las reservas que no se pueden valorar, con el motivo en el código, y 400
// para el formato.
export const REVIEW_REFUSED_STATUS = 409;
export const REVIEW_INVALID_STATUS = 400;
export const NOT_REVIEWABLE_STATUS = { error: "invalid_reservation_status" };
export const SERVICE_NOT_FINISHED = { error: "service_not_finished" };
export const ALREADY_REVIEWED = { error: "already_reviewed" };
export const INVALID_RATING = { error: "invalid_rating" };
export const INVALID_COMMENT = { error: "invalid_comment" };
// CRITERIO (supuestos de US-022): comentario de hasta 500 caracteres.
export const MAX_COMMENT = 500;

// ISSUE #141 (US-026, mismo sprint): anular una reserva.
export const cancelReservationPath = (reservationId: number) =>
  `/api/reservations/${reservationId}/cancel`;

// ISSUE #158: botón "Valorar experiencia" en /cuenta y formulario en un modal.
export const RATE_BUTTON = "Valorar experiencia";
// SUPUESTO: nombres accesibles del selector de estrellas, del comentario y del envío.
export const ratingOption = (stars: number) => (stars === 1 ? "1 estrella" : `${stars} estrellas`);

/**
 * Elige la puntuación como un usuario: pulsa la estrella visible. El radio de StarRatingInput es
 * `sr-only` dentro de su <label>, así que se pulsa la etiqueta y se comprueba el radio.
 */
export async function chooseRating(form: Locator, stars: number) {
  const name = { name: ratingOption(stars), exact: true };
  const radio = form.getByRole("radio", name);
  // El filtro `has` se busca dentro de cada <label>: va relativo a la página, no al diálogo.
  await form
    .locator("label")
    .filter({ has: form.page().getByRole("radio", name) })
    .click();
  await expect(radio, `${ratingOption(stars)} marcadas`).toBeChecked();
}
export const COMMENT_LABEL = "Comentario";
export const SUBMIT_REVIEW = "Enviar valoración";
// CRITERIO: «la reserva se muestra como valorada». SUPUESTO: con este texto.
export const REVIEWED_LABEL = "Valorada";
// SUPUESTO: el formulario explica el motivo de una valoración repetida con este texto.
export const ALREADY_REVIEWED_MESSAGE = /ya has valorado/i;
// ISSUE #158: bloque "Valoraciones" en /experiencias/$id con el rating-display de DESIGN.md.
export const REVIEWS_SECTION = "Valoraciones";
// SUPUESTO: total como lo pinta RatingDisplay ("12 reseñas") o como "12 valoraciones".
export const reviewCountText = (total: number) => new RegExp(`^${total} (reseñas?|valoraciones?)$`);
// SUPUESTO: media con formato es-ES y un decimal como mínimo, como RatingDisplay ("4,0").
export const averageText = (average: number) =>
  average.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 2 });

export type FinishedReservation = {
  id: number;
  experienceId: number;
  experienceTitle: string;
  serviceAt: string;
  status: "confirmed";
};

/*
 * Reserva ya realizada (US-022). Valorar exige una reserva confirmed con service_at <= now y la
 * API no deja crear anuncios con fecha pasada ni con segundos. Así que el fixture la prepara como
 * un usuario real: anuncio para el próximo minuto, solicitud, confirmación del proveedor y espera
 * a que pase la hora del servicio (como mucho 90 s). Sin rutas de QA ni datos sembrados.
 */
const SERVICE_MARGIN_SECONDS = 30;

type Fixtures = {
  /** Un cliente nuevo con una reserva confirmed cuyo servicio ya ha pasado. */
  finishedReservation: () => Promise<{ client: Actor; reservation: FinishedReservation }>;
  /** Un cliente nuevo que sabe volver a iniciar sesión (US-017 C1). */
  returningClient: () => Promise<ReturningClient>;
};

// ─── US-029 · Sugerencias ───────────────────────────────────────────────────────────────

// ISSUE #150: GET /api/experiences/:id/suggestions, hasta 3 experiencias disponibles sin :id,
// también si :id ya no está disponible (410).
// PR #188: responde una lista de resúmenes como los del catálogo, primero la misma categoría y
// después la fecha de servicio más cercana.
export const suggestionsPath = (experienceId: number) =>
  `/api/experiences/${experienceId}/suggestions`;
// CRITERIO: sección "También te puede interesar" con hasta 3 experiencias.
export const SUGGESTIONS_SECTION = "También te puede interesar";
export const MAX_SUGGESTIONS = 3;

/**
 * Una fecha de servicio solo de este test: un minuto al azar dentro de un año, a partir de dentro
 * de un año. Las sugerencias prefieren la fecha más cercana; con todos los anuncios de un test en
 * la misma fecha, las sugerencias son los suyos y no los de otros tests que, en paralelo y sobre
 * el mismo entorno, reservan o retiran sus anuncios.
 */
export function isolatedServiceAt() {
  const minutesInYear = 365 * 24 * 60;
  return madridLocal(inDays(365 + Math.floor(Math.random() * minutesInYear) / (24 * 60)));
}
// Pantalla de no disponible y salida al catálogo: los textos que ya usa /experiencias/$id. El
// criterio nuevo de US-029 C2 ya no pide volver al catálogo; CATALOG_LINK se conserva.
export const NOT_AVAILABLE_TITLE = "Esta experiencia ya no está disponible";
export const CATALOG_LINK = "Ver experiencias disponibles";

/** Ids de las sugerencias que devuelve la API para una experiencia. */
export async function suggestionIds(actor: Actor, experienceId: number): Promise<number[]> {
  const res = await actor.get(suggestionsPath(experienceId));
  expect(res.status(), "consultar las sugerencias").toBe(200);
  const body: unknown = await res.json();
  expect(Array.isArray(body), "las sugerencias son una lista").toBe(true);
  return (body as { id: number }[]).map((experience) => experience.id);
}

// ─── Fixture ────────────────────────────────────────────────────────────────────────────

export const test = base.extend<Fixtures>({
  finishedReservation: async ({ signUp }, use, testInfo) => {
    await use(async () => {
      // Hay que esperar al reloj real: el test tiene ese tiempo de más.
      testInfo.setTimeout(testInfo.timeout + 120_000);
      const provider = await signUp("provider");
      const client = await signUp("client");
      const serviceAt = nextMinute(SERVICE_MARGIN_SECONDS);
      const listing = await provider.publishListing({ serviceAt: madridLocal(serviceAt) });
      const requested = await client.requestReservation(listing.id);
      const confirm = await provider.patch(`/api/provider/reservations/${requested.id}`, {
        status: "confirmed",
      });
      expect(confirm.status(), "confirmar la solicitud").toBe(200);

      // Espera a que el servidor haya pasado la hora del servicio.
      await expect
        .poll(() => client.serverNow(), { timeout: 100_000, intervals: [5_000] })
        .toBeGreaterThan(serviceAt.getTime());

      const mine = await client.get("/api/reservations");
      expect(mine.status(), "consultar mis reservas").toBe(200);
      const reservation = ((await mine.json()) as FinishedReservation[]).find(
        (r) => r.id === requested.id,
      );
      expect(reservation?.status, "reserva confirmada").toBe("confirmed");
      return { client, reservation: reservation as FinishedReservation };
    });
  },

  returningClient: async ({ browser, baseURL }, use) => {
    if (!baseURL) throw new Error("Falta baseURL en playwright.config.ts");
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext({ baseURL });
      contexts.push(context);
      const client = new Actor(context, new URL(baseURL).origin);
      const id = randomUUID().slice(0, 8);
      // Cuenta de un solo uso: la contraseña solo vive en memoria durante el test.
      const credentials = { email: `qa-${id}@luxydrive.test`, password: randomUUID() };
      const res = await client.post("/api/auth/signup", {
        name: `QA Cliente ${id}`,
        ...credentials,
      });
      expect(res.status(), "registrar la cuenta de cliente").toBe(201);
      return {
        client,
        logInAgain: async () => {
          const out = await client.post("/api/auth/logout");
          expect(out.status(), "cerrar sesión").toBe(204);
          const back = await client.post("/api/auth/login", credentials);
          expect(back.status(), "volver a iniciar sesión").toBe(200);
        },
      };
    });
    for (const context of contexts) await context.close();
  },
});

export { expect };
