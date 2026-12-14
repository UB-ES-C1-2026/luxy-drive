import { randomUUID } from "node:crypto";
import { type BrowserContext, test as base, expect } from "@playwright/test";

type Role = "client" | "provider";

export type Listing = { id: number; title: string; status: "draft" | "published" | "withdrawn" };
export type Reservation = {
  id: number;
  experienceId: number;
  status: "pending" | "confirmed" | "rejected";
};

/** Datos de un anuncio tal como los envía el asistente del proveedor (US-009 y US-011). */
export type ListingFields = {
  title: string;
  description: string;
  category: "jet" | "yacht" | "camper";
  vehicle: string;
  location: string;
  capacity: number;
  price: number;
  /** Hora de Madrid, como un `<input type="datetime-local">`: 2030-06-14T20:00. */
  serviceAt: string;
};

/** Oferta especial sobre un anuncio publicado (US-016): `until` en hora de Madrid. */
export type Offer = { type: "last_minute" | "empty_leg"; price: number; until: string };

/** Credenciales de una cuenta de prueba, para volver a iniciar sesión con ella. */
export type Account = { role: Role; name: string; email: string; password: string };

const DAY = 24 * 60 * 60 * 1000;

/** Fecha y hora de Madrid como la envía un `<input type="datetime-local">`: 2030-06-14T20:00. */
export function madridLocal(date: Date) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Madrid",
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(date)
    .replace(" ", "T");
}

/** Día de Madrid como lo envía un `<input type="date">`: 2030-06-14. */
export function madridDay(date: Date) {
  return madridLocal(date).slice(0, 10);
}

/** Un instante dentro de `days` días, sin segundos, para compararlo con lo que guarda la API. */
export function inDays(days: number) {
  return new Date(Math.floor((Date.now() + days * DAY) / 60_000) * 60_000);
}

/**
 * El primer minuto en punto que queda al menos a `seconds` segundos. Las fechas de la API no
 * tienen segundos: es lo más pronto que se puede hacer caducar algo para verlo caducar.
 */
export function nextMinute(seconds = 30) {
  return new Date(Math.ceil((Date.now() + seconds * 1000) / 60_000) * 60_000);
}

/** Sufijo único para que los datos de un test no se mezclen con los de otro. */
export function uid() {
  return randomUUID().slice(0, 8);
}

/**
 * Una persona que usa la aplicación con su propia sesión (su propio navegador). Todo lo que
 * hace pasa por la API pública o por las pantallas, igual que un usuario real.
 */
export class Actor {
  readonly published: number[] = [];

  constructor(
    readonly context: BrowserContext,
    private readonly origin: string,
  ) {}

  // La API exige el mismo origen en todas las llamadas con sesión (SP-002).
  private get headers() {
    return { Origin: this.origin };
  }

  get(path: string) {
    return this.context.request.get(path, { headers: this.headers });
  }

  post(path: string, data?: unknown) {
    return this.context.request.post(path, { headers: this.headers, data });
  }

  patch(path: string, data: unknown) {
    return this.context.request.patch(path, { headers: this.headers, data });
  }

  delete(path: string) {
    return this.context.request.delete(path, { headers: this.headers });
  }

  /** Inicia sesión en este navegador con una cuenta que ya existe. */
  async logIn(account: Account) {
    const res = await this.post("/api/auth/login", {
      email: account.email,
      password: account.password,
    });
    expect(res.status(), "iniciar sesión").toBe(200);
  }

  /** Proveedor: crea un borrador con el título y, si se dan, otros datos. */
  async createDraft(fields: Partial<ListingFields> = {}): Promise<Listing> {
    const res = await this.post("/api/provider/experiences", {
      title: `QA · Borrador ${uid()}`,
      ...fields,
    });
    expect(res.status(), "crear el borrador").toBe(201);
    return res.json();
  }

  /** Proveedor: publica un borrador suyo, que se retira al acabar el test. */
  async publish(id: number): Promise<Listing> {
    const res = await this.post(`/api/provider/experiences/${id}/publish`);
    expect(res.status(), "publicar el anuncio").toBe(200);
    this.published.push(id);
    return res.json();
  }

  /**
   * Proveedor: crea un anuncio completo y lo publica. Por defecto, un yate en Palma para
   * 4 personas a 1000 € con servicio en 3 días; `fields` cambia los datos que haga falta.
   */
  async publishListing(fields: Partial<ListingFields> = {}): Promise<Listing> {
    const created = await this.post("/api/provider/experiences", {
      title: `QA · Anuncio ${uid()}`,
      description: "Anuncio ficticio creado por los tests de aceptación.",
      category: "yacht",
      vehicle: "Velero de pruebas",
      location: "Palma",
      capacity: 4,
      price: 1000,
      serviceAt: madridLocal(inDays(3)),
      ...fields,
    } satisfies ListingFields);
    expect(created.status(), "crear el anuncio").toBe(201);
    const { id } = (await created.json()) as Listing;
    return this.publish(id);
  }

  /** Proveedor: lanza una oferta especial sobre un anuncio publicado suyo. */
  async launchOffer(id: number, offer: Offer) {
    const res = await this.post(`/api/provider/experiences/${id}/offer`, offer);
    expect(res.status(), "lanzar la oferta").toBe(201);
  }

  /** Cliente: solicita una experiencia disponible. */
  async requestReservation(experienceId: number): Promise<Reservation> {
    const res = await this.post("/api/reservations", { experienceId });
    expect(res.status(), "solicitar la reserva").toBe(201);
    return res.json();
  }

  /** Ids de las experiencias que cualquiera encuentra en el catálogo. */
  async catalogIds(): Promise<number[]> {
    const res = await this.get("/api/experiences");
    expect(res.status(), "consultar el catálogo").toBe(200);
    return ((await res.json()) as { id: number }[]).map((experience) => experience.id);
  }

  /** Ids de las experiencias de la sección de ofertas. */
  async offerIds(): Promise<number[]> {
    const res = await this.get("/api/offers");
    expect(res.status(), "consultar las ofertas").toBe(200);
    return ((await res.json()) as { id: number }[]).map((offer) => offer.id);
  }

  /** Hora del servidor, en milisegundos, según la cabecera `Date` de una respuesta de la API. */
  async serverNow() {
    const res = await this.get("/api/health");
    return Date.parse(res.headers().date ?? "");
  }
}

/** Una persona registrada: además de su sesión, guarda con qué datos se registró. */
export class Member extends Actor {
  constructor(
    context: BrowserContext,
    origin: string,
    readonly account: Account,
  ) {
    super(context, origin);
  }
}

type Fixtures = {
  /** Registra una cuenta nueva con su propia sesión. */
  signUp: (role: Role) => Promise<Member>;
  /** Alguien sin sesión. */
  visitor: Actor;
};

export const test = base.extend<Fixtures>({
  signUp: async ({ browser, baseURL }, use) => {
    if (!baseURL) throw new Error("Falta baseURL en playwright.config.ts");
    const actors: Actor[] = [];

    await use(async (role) => {
      const id = uid();
      const account: Account = {
        role,
        name: role === "provider" ? `QA Proveedor ${id}` : `QA Cliente ${id}`,
        email: `qa-${id}@luxydrive.test`,
        // Cuenta de un solo uso: la contraseña solo vive en memoria durante el test.
        password: randomUUID(),
      };
      const actor = new Member(
        await browser.newContext({ baseURL }),
        new URL(baseURL).origin,
        account,
      );
      actors.push(actor);
      const res = await actor.post(
        role === "provider" ? "/api/auth/signup/provider" : "/api/auth/signup",
        { name: account.name, email: account.email, password: account.password },
      );
      expect(res.status(), `registrar la cuenta de ${role}`).toBe(201);
      return actor;
    });

    // Los anuncios de prueba no se quedan en el catálogo del entorno. Retirar es US-014:
    // si el entorno aún no lo tiene, no pasa nada.
    for (const actor of actors) {
      for (const id of actor.published) {
        await actor.post(`/api/provider/experiences/${id}/withdraw`).catch(() => {});
      }
      await actor.context.close();
    }
  },

  visitor: async ({ browser, baseURL }, use) => {
    if (!baseURL) throw new Error("Falta baseURL en playwright.config.ts");
    const context = await browser.newContext({ baseURL });
    await use(new Actor(context, new URL(baseURL).origin));
    await context.close();
  },
});

export { expect };
