import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { Actor, test as actorsTest, expect } from "./actors";

/*
 * Contrato del Sprint 3 para la administración: verificación de proveedores (US-025),
 * verificación de identidad de clientes (US-031) y moderación de anuncios denunciados (US-030).
 *
 * Estos tests se escribieron antes que las historias (test-first). Si el equipo decide otro
 * contrato, se ajusta aquí y los specs no cambian.
 *
 * ISSUE #n: viene de la issue de API o de pantalla de la historia.
 * CRITERIO: viene literal de la tarjeta de Trello (o de sus supuestos).
 * SUPUESTO: lo propone QA con las convenciones de la API actual; hay que confirmarlo.
 * PETICIÓN: algo que el equipo tiene que preparar para que los tests puedan ejecutarse.
 * PR #n: confirmado por el código de esa PR.
 */

// ── Cuenta de administrador ────────────────────────────────────────────────────────────

/*
 * PETICIÓN: nadie puede registrarse como administrador desde fuera (ni debe poder), así que el
 * equipo tiene que crear en dev y en staging una cuenta con rol `admin` solo para los tests de
 * aceptación, con email `qa-admin@luxydrive.test` o similar, y guardar sus credenciales como
 * secrets del repositorio (ACCEPTANCE_ADMIN_EMAIL y ACCEPTANCE_ADMIN_PASSWORD) para el workflow
 * «Acceptance tests». En local se pasan como variables de entorno. Nunca van en el código.
 */
export const ADMIN_EMAIL_ENV = "ACCEPTANCE_ADMIN_EMAIL";
export const ADMIN_PASSWORD_ENV = "ACCEPTANCE_ADMIN_PASSWORD";
// ISSUE #172: soporte de rol `admin` en `users`; /api/auth/login y /api/auth/me lo devuelven.
export const ADMIN_ROLE = "admin";

// ── Convenciones comunes de la API ─────────────────────────────────────────────────────

// SUPUESTO (convención actual, SP-002): sin sesión 401, con un rol que no toca 403.
export const UNAUTHORIZED = { error: "unauthorized" };
export const FORBIDDEN = { error: "forbidden" };

// CRITERIO (US-025, US-031): estados de una verificación.
// ISSUE #172 y #175: `unverified` | `pending` | `verified` | `rejected`.
export type VerificationStatus = "unverified" | "pending" | "verified" | "rejected";
// SUPUESTO: GET de la verificación propia (proveedor o cliente) y elementos de las colas.
export type Verification = { status: VerificationStatus; reason?: string | null };
// SUPUESTO: cada elemento de una cola de verificaciones lleva el id de la cuenta (`id`), que es
// el `:id` de PATCH /api/admin/verifications/{providers,clients}/:id, su nombre y su estado.
export type QueueItem = { id: number; name: string; status: VerificationStatus };
// SUPUESTO: cuerpo de la resolución, el mismo para proveedores y clientes. El motivo es
// obligatorio al rechazar.
export type Resolution = { status: "verified" } | { status: "rejected"; reason: string };

// ── US-025 · Verificación de proveedores ───────────────────────────────────────────────

// ISSUE #172: el proveedor solicita su verificación. SUPUESTO: GET en la misma ruta devuelve
// su estado (`unverified` antes de pedirla) y el motivo si se rechazó (#173: «ver si está
// pendiente, verificada o rechazada (con motivo)»).
export const PROVIDER_VERIFICATION_PATH = "/api/provider/verification";
// SUPUESTO: datos ficticios de la solicitud (CRITERIO: «datos ficticios de demostración, sin
// documentos reales»). La respuesta es 201 con la verificación en `pending`.
export const providerVerificationData = () => ({
  legalName: `QA Empresa ficticia ${randomUUID().slice(0, 8)} S.L.`,
  taxId: "B00000000",
});
// ISSUE #172: solo `admin` lista y resuelve. SUPUESTO: la cola es GET sobre la colección.
export const ADMIN_PROVIDER_VERIFICATIONS_PATH = "/api/admin/verifications/providers";
// ISSUE #172: PATCH /api/admin/verifications/providers/:id.
export const adminProviderVerificationPath = (providerId: number) =>
  `${ADMIN_PROVIDER_VERIFICATIONS_PATH}/${providerId}`;
// ISSUE #172: «solo proveedores aprobados devuelven `verified: true` en catálogo/detalle».
// SUPUESTO: el resto devuelve `verified: false` (no lo omite).
export const VERIFIED_FIELD = "verified";
// SUPUESTO: perfil público del proveedor, que hoy no existe (#173 lo nombra sin ruta): página
// /proveedores/$id, con el nombre comercial como encabezado, y su API GET /api/providers/:id
// con `{ id, tradeName, verified }`. Lo mismo para el detalle: el título es el encabezado.
export const publicProviderPath = (providerId: number) => `/api/providers/${providerId}`;
export const publicProviderPage = (providerId: number) => `/proveedores/${providerId}`;

// ISSUE #173: texto del distintivo.
export const VERIFIED_BADGE = "Proveedor verificado";
// ISSUE #173: solicitud en /proveedor/perfil; panel de administración en /admin.
export const PROVIDER_PROFILE_PAGE = "/proveedor/perfil";
// SUPUESTO: /admin sin sesión manda a iniciar sesión, como las demás páginas privadas.
export const ADMIN_PAGE = "/admin";
// SUPUESTO: botón para pedir la verificación en /proveedor/perfil, campos del formulario y
// botón de envío.
export const REQUEST_VERIFICATION_BUTTON = "Solicitar verificación";
export const LEGAL_NAME_LABEL = "Razón social";
export const TAX_ID_LABEL = "CIF";
export const SEND_VERIFICATION_BUTTON = "Enviar solicitud";
// SUPUESTO: textos del estado de la verificación en /proveedor/perfil y en /cuenta
// (CRITERIO de US-031: «pendiente de revisión»).
export const PENDING_TEXT = /pendiente de revisión/i;
export const REJECTED_TEXT = /rechazada/i;
export const VERIFIED_TEXT = /\bverificad[ao]\b/i;
// SUPUESTO: la cola de proveedores del panel /admin es una lista con este nombre accesible.
export const PROVIDER_QUEUE_LABEL = "Verificaciones de proveedores";

// ── US-031 · Verificación de identidad del cliente ─────────────────────────────────────

// ISSUE #175 y PR #197: POST y GET /api/client/verification. GET responde
// `{ status, reason, submittedAt, resolvedAt }`, con `unverified` antes de enviarla.
export const CLIENT_VERIFICATION_PATH = "/api/client/verification";
// ISSUE #175 y PR #197: PATCH /api/admin/verifications/clients/:id (id de la cuenta del
// cliente), solo para `admin`, con el mismo cuerpo que la de proveedores.
export const adminClientVerificationPath = (clientId: number) =>
  `/api/admin/verifications/clients/${clientId}`;
// PR #197: nombre completo (3-120), número de documento (5-20 letras, números o guiones) y
// fecha de nacimiento pasada `YYYY-MM-DD`. Datos ficticios (CRITERIO: «datos identificativos
// ficticios, sin documentos reales»).
export const clientVerificationData = () => ({
  fullName: `QA Persona ficticia ${randomUUID().slice(0, 8)}`,
  documentNumber: "00000000T",
  birthDate: "1990-01-01",
});
// ISSUE #175 y PR #197: impide duplicados con 409: `already_pending` mientras está pendiente
// (`already_verified` si ya está verificada).
export const ALREADY_PENDING = { error: "already_pending" };
// ISSUE #175 y PR #197: el primer campo que falla da 400 `invalid_<campo>`.
export const INVALID_DOCUMENT_NUMBER = { error: "invalid_document_number" };
// ISSUE #175 y PR #197: GET /api/provider/reservations incluye `clientVerified`.
export const CLIENT_VERIFIED_FIELD = "clientVerified";

// ISSUE #176: formulario y estado en /cuenta; distintivo en /proveedor/solicitudes.
export const ACCOUNT_PAGE = "/cuenta";
export const PROVIDER_REQUESTS_PAGE = "/proveedor/solicitudes";
// PR #197: la sección de /cuenta se llama así, con estos campos y botones.
export const IDENTITY_SECTION = "Verificación de identidad";
export const FULL_NAME_LABEL = "Nombre completo";
export const DOCUMENT_NUMBER_LABEL = "Número de documento";
export const SEND_IDENTITY_BUTTON = "Enviar verificación";
export const RESEND_IDENTITY_BUTTON = "Reenviar verificación";
// PR #197: error del número de documento vacío.
export const DOCUMENT_NUMBER_ERROR = "Escribe tu número de documento.";
// PR #197: lo que ve el proveedor en cada solicitud de /proveedor/solicitudes.
export const CLIENT_VERIFIED_TEXT = "Identidad verificada";
export const CLIENT_UNVERIFIED_TEXT = "Identidad sin verificar";
// CRITERIO (US-031 C4) y comportamiento actual de las páginas privadas: a iniciar sesión.
export const LOGIN_PAGE = "/acceso";

// ── US-030 · Denuncias y moderación ────────────────────────────────────────────────────

// ISSUE #178 y PR #198: POST /api/experiences/:id/report con `{ reason }` (10-500
// caracteres) para cualquier usuario con sesión.
export const reportPath = (experienceId: number) => `/api/experiences/${experienceId}/report`;
// ISSUE #178 y PR #198: GET /api/admin/reports y PATCH /api/admin/reports/:id, solo `admin`.
export const ADMIN_REPORTS_PATH = "/api/admin/reports";
export const adminReportPath = (reportId: number) => `${ADMIN_REPORTS_PATH}/${reportId}`;
// PR #198: la denuncia responde 201 con `{ id, experienceId, reason, status: "pending" }`.
// Al ocultar pasa a `hidden`; al descartarla, a `dismissed`. La cola del administrador lleva el
// motivo de moderación en `hiddenReason`.
export type ReportStatus = "pending" | "hidden" | "dismissed";
export type Report = {
  id: number;
  experienceId: number;
  reason: string;
  status: ReportStatus;
  hiddenReason?: string | null;
};
// PR #198: PATCH /api/admin/reports/:id con `{ status: "hidden", reason }` oculta el anuncio.
export const HIDE_STATUS = "hidden";
// ISSUE #178 y PR #198: exige motivo no vacío al ocultar: 400 `invalid_reason`.
export const INVALID_REASON = { error: "invalid_reason" };
// PR #198: el detalle público de un anuncio ocultado responde 404, como un borrador.
export const HIDDEN_DETAIL_STATUSES = [404];
// PR #198: la cola de denuncias del panel /admin es una lista con este nombre accesible; cada
// denuncia tiene un botón «Ocultar anuncio» que abre un diálogo con el campo «Motivo de
// moderación» y el botón «Confirmar». Sin motivo se muestra este error.
export const REPORT_QUEUE_LABEL = "Anuncios denunciados";
export const HIDE_BUTTON = "Ocultar anuncio";
export const MODERATION_REASON_LABEL = "Motivo de moderación";
export const CONFIRM_BUTTON = "Confirmar";
export const MODERATION_REASON_ERROR = "Indica el motivo de la moderación.";

// ── Helpers ────────────────────────────────────────────────────────────────────────────

type AdminFixtures = {
  /**
   * Inicia sesión como administrador de pruebas por POST /api/auth/login. Se llama dentro del
   * test, después de las aserciones que no lo necesitan, para que el fallo sea informativo.
   */
  adminActor: () => Promise<Actor>;
};

export const test = actorsTest.extend<AdminFixtures>({
  adminActor: async ({ browser, baseURL }, use) => {
    if (!baseURL) throw new Error("Falta baseURL en playwright.config.ts");
    const contexts: Actor[] = [];
    await use(async () => {
      const email = process.env[ADMIN_EMAIL_ENV];
      const password = process.env[ADMIN_PASSWORD_ENV];
      if (!email || !password) {
        throw new Error(
          `Falta la cuenta de administrador de pruebas: define ${ADMIN_EMAIL_ENV} y ${ADMIN_PASSWORD_ENV}; ver PETICIÓN en support/sprint-3-admin.ts`,
        );
      }
      const admin = new Actor(await browser.newContext({ baseURL }), new URL(baseURL).origin);
      contexts.push(admin);
      const res = await admin.post("/api/auth/login", { email, password });
      expect(res.status(), "iniciar sesión como administrador").toBe(200);
      expect((await res.json()).role, "la cuenta de pruebas tiene rol admin").toBe(ADMIN_ROLE);
      return admin;
    });
    for (const admin of contexts) await admin.context.close();
  },
});

export { expect };

/** Id de la cuenta con sesión (GET /api/auth/me). */
export async function accountId(actor: Actor): Promise<number> {
  const res = await actor.get("/api/auth/me");
  expect(res.status(), "consultar la cuenta propia").toBe(200);
  return (await res.json()).id;
}

/** Proveedor: crea su perfil de empresa (US-008), que es lo que enseña su perfil público. */
export async function createProfile(provider: Actor) {
  const res = await provider.post("/api/provider/profile", {
    tradeName: `QA Empresa ${randomUUID().slice(0, 8)}`,
    description: "Empresa ficticia creada por los tests de aceptación.",
    phone: "+34 600 000 000",
  });
  expect(res.status(), "crear el perfil de empresa").toBe(201);
  return (await res.json()) as { id: number; tradeName: string };
}

/** Proveedor: solicita su verificación con datos ficticios; queda pendiente. */
export async function requestProviderVerification(provider: Actor) {
  const res = await provider.post(PROVIDER_VERIFICATION_PATH, providerVerificationData());
  expect(res.status(), "solicitar la verificación de proveedor").toBe(201);
  expect(((await res.json()) as Verification).status, "la solicitud queda pendiente").toBe(
    "pending",
  );
}

/** Estado de la verificación propia (proveedor o cliente). */
export async function ownVerification(actor: Actor, path: string): Promise<Verification> {
  const res = await actor.get(path);
  expect(res.status(), `consultar la verificación propia (${path})`).toBe(200);
  return res.json();
}

/** Administrador: cola de verificaciones o de denuncias. */
export async function adminList<T>(admin: Actor, path: string): Promise<T[]> {
  const res = await admin.get(path);
  expect(res.status(), `consultar ${path} como administrador`).toBe(200);
  return res.json();
}

/** Administrador: aprueba o rechaza una verificación (de proveedor o de cliente). */
export async function resolveVerification(admin: Actor, path: string, resolution: Resolution) {
  const res = await admin.patch(path, resolution);
  expect(res.status(), `resolver ${path} como ${resolution.status}`).toBe(200);
}

/** Cliente: envía su verificación de identidad con datos ficticios; queda pendiente. */
export async function requestClientVerification(client: Actor) {
  const res = await client.post(CLIENT_VERIFICATION_PATH, clientVerificationData());
  expect(res.status(), "enviar la verificación de identidad").toBe(201);
  expect(((await res.json()) as Verification).status, "la solicitud queda pendiente").toBe(
    "pending",
  );
}

/** Usuario con sesión: denuncia un anuncio; la denuncia queda pendiente de revisión. */
export async function report(actor: Actor, experienceId: number, reason: string): Promise<Report> {
  const res = await actor.post(reportPath(experienceId), { reason });
  expect(res.status(), "denunciar el anuncio").toBe(201);
  const created = (await res.json()) as Report;
  expect(created.status, "la denuncia queda pendiente de revisión").toBe("pending");
  return created;
}

/** Detalle público de un anuncio (status y cuerpo), visto por quien sea. */
export async function publicDetail(actor: Actor, experienceId: number) {
  const res = await actor.get(`/api/experiences/${experienceId}`);
  return { status: res.status(), body: (await res.json()) as Record<string, unknown> };
}

/** Un anuncio tal como sale en el catálogo público, o `undefined` si no sale. */
export async function catalogEntry(actor: Actor, experienceId: number) {
  const res = await actor.get("/api/experiences");
  expect(res.status(), "consultar el catálogo").toBe(200);
  return ((await res.json()) as Record<string, unknown>[]).find((e) => e.id === experienceId);
}

/** Ids de las ofertas visibles en /api/offers. */
export async function offerIds(actor: Actor): Promise<number[]> {
  const res = await actor.get("/api/offers");
  expect(res.status(), "consultar las ofertas").toBe(200);
  return ((await res.json()) as { id: number }[]).map((offer) => offer.id);
}

/** La página no tiene scroll horizontal (tras cargar las fuentes). */
export async function expectNoHorizontalOverflow(page: Page, where: string) {
  const overflow = await page.evaluate(async () => {
    await document.fonts.ready;
    const root = document.documentElement;
    return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth };
  });
  expect(overflow.scrollWidth, `sin scroll horizontal en ${where}`).toBeLessThanOrEqual(
    overflow.clientWidth,
  );
}

export const MOBILE = { width: 375, height: 812 };
