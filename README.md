# LuxyDrive

Marketplace de experiencias en vehículos de lujo (jets privados, yates y autocaravanas). Proyecto de Enginyeria del Software (UB).

| Entorno | URL | Rama | Se despliega cuando… |
| --- | --- | --- | --- |
| dev | https://dev.luxydrive.workers.dev | `dev` (generada) | se abre una PR contra `staging` o se hace push a ella, o cambia `staging` |
| staging | https://staging.luxydrive.workers.dev | `staging` | se mergea una PR en `staging` |
| producción | https://app.luxydrive.workers.dev | `main` | se crea un tag `v*` sobre `main` |

## Equipo

| Persona | GitHub | Rol Scrum (Sprint 0 y 1) | Rol Scrum (Sprint 2) | Rol Scrum (Sprint 3) | Rol técnico (Sprint 0) | Rol técnico (Sprint 1) | Rol técnico (Sprint 2) | Rol técnico (Sprint 3) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Alba Cano Iglesias | `albacano` | Product Owner | — | — | Frontend | Backend | QA | DevOps |
| Roger Ayala | `RogerAyala` | Scrum Master | — | — | Backend | Frontend | DevOps | QA |
| Adam El Messaoudi Aarab | `mimissuri` | — | — | Product Owner | DevOps | Frontend | Backend | Frontend |
| Ignacio Martínez Allué | `igna-mtz` | — | Scrum Master | — | Backend | DevOps | Frontend | Backend |
| Fedor Gorshkov | `fedorgor133` | — | — | Scrum Master | Frontend | QA | Frontend | Backend |
| Muqaddam Ahmad Mehmood Ashraf | `Aduhax16` | — | Product Owner | — | QA | Backend | Backend | Frontend |

- **Product Owner:** escribe las user stories en Trello (con criterios de aceptación), crea las issues en GitHub y acepta lo terminado.
- **Scrum Master:** coordina el equipo, lleva el Excel del sprint y vigila que Trello, issues y Excel cuadren.
- **Roles técnicos:** cada persona cambia de rol técnico al menos una vez durante el curso.

## Stack

Monorepo con pnpm workspaces.

```
apps/web        Front estático: Vite + React + TypeScript + TanStack Router + Tailwind
apps/api        API: Hono en un Cloudflare Worker, con D1 (SQLite) como base de datos
packages/ui     @luxydrive/ui: única librería de componentes del front (basada en DESIGN.md)
```

Cada entorno es **un solo Worker de Cloudflare**: sirve los archivos estáticos de `apps/web/dist` (gratis, sin ejecutar código) y solo ejecuta Hono para `/api/*`. Front y API comparten origen, así que no hay CORS. El front llama a la API con el cliente tipado de Hono (`apps/web/src/api.ts`).

### Sistema de diseño

Todos los componentes del front están en `@luxydrive/ui` y siguen `DESIGN.md`. Puedes verlos funcionando en el **catálogo de componentes**: https://dev.luxydrive.workers.dev/componentes (la portada, `/`, lleva al catálogo de experiencias)

Antes de hacer una pantalla, mira el catálogo y móntala con esos componentes. Si falta alguno, créalo en `packages/ui` siguiendo `DESIGN.md` (ver [AGENTS.md](AGENTS.md)).

## Empezar

Requisitos: Node 22 y pnpm (`corepack enable`).

```bash
pnpm install
pnpm dev          # front en http://localhost:5173 (con proxy de /api a wrangler en :8787)
```

En local, D1 se simula en `apps/api/.wrangler/`: no hace falta cuenta de Cloudflare.

| Comando | Qué hace |
| --- | --- |
| `pnpm lint` / `pnpm format` | Biome (lint + formato) |
| `pnpm typecheck` | TypeScript en todos los paquetes |
| `pnpm test` | Tests (la API usa Vitest dentro del runtime de Workers) |
| `pnpm acceptance` | Tests de aceptación con Playwright contra dev (ver [Tests de aceptación](#tests-de-aceptación-tr-009)) |
| `pnpm coverage` | Los mismos tests midiendo coverage; falla si la API baja de su umbral (ver [Plan de QA](docs/qa/plan-qa-sprint-3.md)) |
| `pnpm traceability` | Matriz criterio de aceptación → test, con el % de criterios cubiertos |
| `pnpm build` | Build del front |
| `pnpm db:new <nombre>` | Crea una migración D1 en `apps/api/migrations/` |

## Tests de aceptación (TR-009)

`apps/acceptance` tiene **un test por criterio de aceptación** de cada user story, con la historia y el criterio en el título (`US-018 · C2 · …`). Se ejecutan con Playwright contra un entorno desplegado, por defecto dev, y su resultado (PASS o FAIL) es el que QA anota en la tarjeta de Trello.

```bash
pnpm --filter @luxydrive/acceptance exec playwright install chromium   # solo la primera vez
pnpm acceptance                                                        # contra dev
pnpm acceptance us-018                                                 # solo una historia
ACCEPTANCE_BASE_URL=http://localhost:8787 pnpm acceptance              # contra `pnpm dev`
```

También desde Actions → **Acceptance tests** (manual, contra dev o staging): el resultado por criterio queda en el log y el informe HTML, como artefacto.

- **No bloquean las PRs.** No forman parte de `pnpm test` ni de la CI: dev es un entorno compartido y un fallo allí puede venir de otra PR. Lo que bloquea sigue siendo la CI.
- **Cada test crea sus datos** por la API (cuentas `qa-…@luxydrive.test` y anuncios `QA · …`), así que no depende del seed ni del orden, y retira sus anuncios al terminar.
- **Nunca contra producción:** la configuración lo rechaza.
- **Administrador de pruebas:** los criterios de moderación y verificación necesitan `ACCEPTANCE_ADMIN_EMAIL` y `ACCEPTANCE_ADMIN_PASSWORD`. En Actions, contra staging, el workflow usa el administrador de demo que crea **Seed staging** y el secret `DEMO_PROVIDER_PASSWORD`. Dev no tiene ese administrador, así que allí esos tests fallan. Con la contraseña definida no se graban trazas, porque guardarían el login.
- **API antes que pantalla.** Si el criterio es una regla («no puede retirar el anuncio de otro»), el test llama a la API; el navegador solo se usa cuando el criterio habla de lo que ve la persona. Las variantes y los casos de error de cada endpoint siguen en `apps/api/test/`.
- Para una historia nueva: `apps/acceptance/tests/us-0XX.spec.ts`, con los helpers de `support/actors.ts`, y su entrada en `apps/acceptance/stories.json` (identificador, sprint, tarjeta de Trello y número de criterios).
- **Trazabilidad:** `pnpm traceability` cruza ese inventario con los títulos de los tests y dice qué criterios no tienen test. La CI lo publica en el resumen de cada PR, y el workflow **Acceptance tests** añade el PASS/FAIL de cada criterio. Las métricas y los objetivos de QA están en el [Plan de QA](docs/qa/plan-qa-sprint-3.md).

## Estrategia de ramas

```
feature/*  ──PR──►  staging  ──PR──►  main  ──tag v*──►  producción
               │
               └──► dev = staging + todas las PRs abiertas contra staging
```

1. **Una historia = una rama = una PR contra `staging`.** Crea la rama desde `staging`: `feature/US-006-registro-cliente` (también `feature/JS-001-ofertas`). No uses sufijos de tarea como `US-006.a` en la rama. Las tareas conservan sus issues: frontend, API y tests colaboran en la misma rama y PR, con commits separados y sin force-push sobre el trabajo de otros. Abre la PR como borrador mientras falten tareas; cuando estén verificadas, referencia cada issue con su propio `Closes #n`.
   - Los elementos técnicos sin historia usan su propio código: `chore/SP-002-auth-decisions`, `chore/TR-003-story-branches`; un bug usa `fix/BUG-xxx-slug`.
   - Transición: las PRs abiertas antes de adoptar esta norma continúan su revisión actual; no se renombran ni se agrupan retroactivamente. Para trabajo nuevo de una historia que ya tiene rama, coordina con su responsable y reutilízala.
   - CI y Dev seleccionan PRs por destino (`staging`, y también `main` para CI), no por nombre de rama. El nuevo formato no necesita cambiar esos workflows.
2. **Abre una PR contra `staging`** en cuanto tengas algo. Cada push a tu rama regenera `dev` (staging + todas las PRs abiertas) y la despliega en https://dev.luxydrive.workers.dev. Así pruebas tu cambio junto con el de los demás.
3. Si tu PR choca con `staging` o con otra PR anterior, queda fuera de `dev` y recibe la etiqueta `dev-conflict`: actualiza tu rama con `staging` y resuelve el conflicto. La etiqueta `no-dev` excluye una PR a propósito.
4. Cuando está probada en dev y revisada (1 aprobación + CI en verde), **squash merge a `staging`** → se despliega en staging (preproducción, la que prueba QA).
5. **Release:** PR `staging → main` (merge commit). Después, crea el tag desde `main`:
   ```bash
   git switch main && git pull
   git tag v0.1.0 && git push origin v0.1.0
   ```
   El tag despliega a producción.
6. **Hotfix:** rama `hotfix/...` desde `main` → PR a `main` → tag. Al mergear, se abre solo un issue "Back-merge pendiente": abre la PR `main → staging` y mérgeala con merge commit para que staging no pierda el arreglo.

Reglas del equipo: a `staging` y `main` solo se llega por PR con CI en verde y 1 aprobación; `main` solo acepta PRs desde `staging` o `hotfix/*` (el check `source-branch` falla si no); `dev` solo la escribe GitHub Actions. **Nunca hagas push directo a `staging`, `main` ni `dev`.**

### PR vinculada a una issue (TR-004)

Toda PR, incluidas las `chore/`, necesita una issue. Escribe `Closes #28` o
`Fixes #28` en su descripción, fuera de comentarios HTML y bloques de código.
Para varias tareas resueltas, usa una referencia por issue. El check
`issue-reference` falla si falta la referencia y se repite al editar el cuerpo,
abrir/reabrir la PR o subir commits. No verifica que el cambio resuelva la issue:
eso sigue siendo responsabilidad de los tests y la revisión humana.

La protección de `staging` debe exigir `issue-reference`, además de CI (`checks`)
y una aprobación humana. Activación: integrar primero este workflow, actualizar
las ramas de las PRs abiertas para que lo incluyan y comprobar sus checks; solo
entonces exigirlo. Así no se bloquean PRs con un check que todavía no pueden emitir.
No se considera completada TR-004 hasta verificar la protección activa.

Prueba manual sobre una PR propia: quitar la referencia, comprobar el check rojo,
añadir `Closes #n` y comprobar el verde. No hace falta mergear. Nunca borrar el
vínculo de una PR ajena para ensayar. Pruebas locales: `node --test scripts/check-pr-issue.test.mjs`.

## Definition of Done

Una tarea solo pasa a Done cuando cumple todo esto. La [plantilla de PR](.github/pull_request_template.md) ya incluye el checklist.

- [ ] Cumple los criterios de aceptación de su user story (Trello).
- [ ] La PR va contra `staging` y cierra su issue (`Closes #n`).
- [ ] `pnpm lint && pnpm typecheck && pnpm build && pnpm test` pasan y la CI está en verde.
- [ ] Cada endpoint nuevo tiene su test en `apps/api/test/`.
- [ ] Se ha probado en dev (https://dev.luxydrive.workers.dev).
- [ ] Una persona del equipo (no el agente) ha revisado y aprobado la PR.
- [ ] La PR indica qué partes ha generado un agente y qué se ha corregido.
- [ ] README / AGENTS.md actualizados si el cambio lo necesita.
- [ ] La Product Owner ha aceptado la funcionalidad.
- [ ] La issue está en Done en el Project y la tarea al día en el Excel.

## Base de datos (D1)

- Una base de datos por entorno: `luxydrive-dev`, `luxydrive-staging`, `luxydrive-prod`.
- La CI aplica las migraciones pendientes antes de cada despliegue.
- **Nunca edites una migración ya mergeada**: crea una nueva con `pnpm db:new`.
- En dev las migraciones de PRs se acumulan (aunque la PR se cierre). Si dev queda inconsistente: Actions → **Reset dev DB** → escribe `reset-dev`. Borra las tablas de dev, reaplica las migraciones y carga `apps/api/seed/dev.sql` si existe.
- **Datos de demo en staging (TR-005):** Actions → **Seed staging** → escribe `seed-staging`. Primero comprueba el secret y espera a que no haya un deploy de staging en marcha; después registra por la API el proveedor de demo `proveedor.demo@luxydrive.test` (si ya existe, hace login y falla si la contraseña no es la del secret o la cuenta no es de proveedor) y, solo entonces, carga `apps/api/seed/staging.sql`: las mismas experiencias que dev (tres categorías, con ofertas activas), todas de ese proveedor, más su perfil. **Solo toca lo del proveedor de demo:** cada ejecución borra y vuelve a crear sus anuncios, y con ellos las reservas hechas sobre esos anuncios. Los anuncios, borradores y reservas de cualquier otra cuenta no cambian. Se puede repetir sin duplicar datos. La contraseña está en el secret `DEMO_PROVIDER_PASSWORD` del entorno `staging` (pídesela a DevOps). Producción nunca recibe datos de demo: el workflow solo apunta a staging.
- **Administrador de demo (US-025):** el mismo workflow registra también `admin.demo@luxydrive.test` como cliente, con la misma contraseña del secret, y `seed/staging.sql` le da el rol de admin (`users.is_admin = 1`). En local o en dev no hay seed de usuarios: regístrate con esa cuenta y marca el admin a mano, por ejemplo en local con `pnpm --filter @luxydrive/api exec wrangler d1 execute DB --local --command "UPDATE users SET is_admin = 1 WHERE email = 'admin.demo@luxydrive.test'"`.

### Modelo mínimo de experiencias (SP-001.a)

Una fila de `experiences` representa una experiencia concreta, con un vehículo descrito
como texto y una fecha de servicio. En Sprint 0 no hay reservas; no se modelan todavía
usuarios, proveedores ni inventarios separados. El seed ficticio pertenece a SP-001.b (#10).

| Campo | Convención |
| --- | --- |
| `id` | Entero, clave primaria; se genera si se omite al insertar. |
| `title`, `description`, `vehicle`, `location` | Nombre, descripción, vehículo y ciudad o ruta. |
| `category` | `jet`, `yacht` o `camper`, igual que `ListingCategory` en la UI. |
| `service_at`, `offer_expires_at` | Segundos Unix UTC, enteros (no milisegundos). |
| `capacity` | Entero mayor que cero. |
| `price_cents` | Entero no negativo en céntimos de EUR, por la experiencia completa. |
| `published`, `offer_active` | `0` o `1`; por defecto `0` para no publicar datos incompletos. |
| `offer_type` | `standard` (por defecto), `empty_leg` o `last_minute`. No cambia el filtro de disponibilidad. |

**Disponible** significa que se cumplen las cuatro condiciones a la vez:
`published = 1`, `offer_active = 1`, `offer_expires_at > now` y `service_at > now`.
`now` se calcula una vez por petición en segundos UTC. En el instante exacto de caducidad
o de inicio del servicio la experiencia deja de estar disponible. Una fila caducada se
conserva: el detalle debe poder distinguirla de un identificador inexistente (US-002).

Las fechas se guardan y comparan en UTC; la interfaz las presenta en **Europe/Madrid**,
incluidos sus cambios de horario. El precio es siempre en **EUR por la experiencia completa**,
no por persona. La UI convierte céntimos a euros dividiendo entre 100 cuando sea necesario.

Ejemplo de inserción ficticia para quien prepare el seed (las fechas deberán ajustarse
para que los casos disponibles sigan siendo futuros en la demo):

```sql
INSERT INTO experiences
  (title, description, category, vehicle, location, service_at, capacity,
   price_cents, published, offer_active, offer_expires_at, offer_type)
VALUES
  ('Vuelo de demo', 'Datos ficticios', 'jet', 'Jet ficticio', 'Madrid → Palma',
   unixepoch('2026-11-01T12:00:00Z'), 6, 125050, 1, 1,
   unixepoch('2026-10-31T12:00:00Z'), 'empty_leg');
```

Defaults del spike: una oferta y una fecha por experiencia, ubicación como texto libre y
precio total fijo. Son suficientes para US-001 y US-002; separar entidades o añadir
reservas queda para requisitos posteriores. Los casos de demo deben incluir las tres
categorías, un empty-leg y experiencias caducadas o con servicio pasado.

### API de catálogo (US-001.b)

`GET /api/experiences` devuelve `200` con un array de experiencias disponibles,
ordenadas por `service_at` y después `id`. Sin resultados devuelve `[]`.
No necesita parámetros ni autenticación en Sprint 0.

```json
[
  {
    "id": 1,
    "title": "Vuelo de demo",
    "category": "jet",
    "location": "Madrid → Palma",
    "serviceAt": "2026-11-01T12:00:00.000Z",
    "price": 1250.5,
    "currency": "EUR",
    "priceUnit": "experiencia completa",
    "offerType": "empty_leg"
  }
]
```

`price` ya está en euros: la API divide `price_cents` entre 100; el frontend no debe
volver a dividirlo. `serviceAt` es ISO 8601 UTC: presentar con `Intl.DateTimeFormat`
y `timeZone: "Europe/Madrid"`. `category` y `offerType` conservan los valores del modelo.
El frontend puede usar `client.api.experiences.$get()`; el tipo se deriva de `AppType`.
Un fallo interno devuelve `500` y `{ "error": "internal_error" }`, sin detalles de D1.
El seed y las pantallas se implementan en sus tareas correspondientes.

### Filtro por categoría (US-003.b)

`GET /api/experiences?category=jet|yacht|camper` devuelve solo las experiencias
disponibles de esa categoría, con el mismo objeto y orden que el catálogo. Sin
`category` devuelve todas. Desde el frontend:
`client.api.experiences.$get({ query: { category: "yacht" } })`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Categoría válida o sin `category` | `200` | Array de experiencias (o `[]`) |
| Categoría no válida (incluye vacía o en mayúsculas) | `400` | `{ "error": "invalid_category" }` |

### Filtro por ciudad (US-004.b)

`GET /api/experiences?location=<ciudad>` devuelve las experiencias disponibles cuya
ubicación contiene ese texto, sin distinguir mayúsculas ni acentos: "malaga" devuelve
lo mismo que "Málaga", y "palma" encuentra también la ruta "Madrid → Palma". Se combina
con `category` y se aplican los dos filtros. Desde el frontend:
`client.api.experiences.$get({ query: { location: "malaga", category: "yacht" } })`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Con o sin `location` | `200` | Array de experiencias (o `[]`) |
| `location` vacía, solo espacios o de más de 100 caracteres | `400` | `{ "error": "invalid_location" }` |

### Filtro por fecha de servicio (US-005.b)

`GET /api/experiences?from=YYYY-MM-DD&to=YYYY-MM-DD` devuelve las experiencias
disponibles con fecha de servicio entre esos dos días en hora de Madrid
(`Europe/Madrid`, con sus cambios de horario), **ambos incluidos**: el rango va desde
las 00:00 de `from` hasta las 23:59:59 de `to`. Se puede usar solo `from` o solo `to`,
y se combina con `category` y `location`. Desde el frontend:
`client.api.experiences.$get({ query: { from: "2026-11-10", to: "2026-11-12" } })`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Rango válido, o solo `from` o solo `to` | `200` | Array de experiencias (o `[]`) |
| Fecha mal formada o inexistente (`2026-02-30`, `15/06/2026`, vacía) | `400` | `{ "error": "invalid_date" }` |
| `to` anterior a `from` | `400` | `{ "error": "invalid_date_range" }` |

### API de detalle (US-002.b)

`GET /api/experiences/:id` devuelve el mismo objeto que el catálogo más `description`,
`vehicle` y `capacity`. El frontend puede usar
`client.api.experiences[":id"].$get({ param: { id: "1" } })`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Disponible | `200` | Detalle de la experiencia |
| `id` no es un entero positivo | `400` | `{ "error": "invalid_id" }` |
| No existe o no está publicada | `404` | `{ "error": "not_found" }` |
| Publicada pero ya no disponible (oferta inactiva o caducada, o servicio pasado) | `410` | `{ "error": "not_available" }` |
| Fallo interno | `500` | `{ "error": "internal_error" }` |

Una experiencia sin publicar responde como inexistente para no revelar borradores.
"Disponible" sigue la definición del modelo, con `now` calculado una vez por petición.

### Valoraciones (US-022.b)

`POST /api/reviews` con `{ "reservationId": 12, "rating": 5, "comment": "Una tarde perfecta." }`
valora una reserva del cliente de la sesión. Solo se puede valorar una reserva `confirmed`
cuyo servicio ya ha pasado, y una sola vez. `rating` es un entero de 1 a 5 y `comment`, un
texto de 1 a 500 caracteres (sin contar los espacios de los extremos). Responde `201` con
`{ id, reservationId, experienceId, rating, comment, createdAt }`. Desde el frontend:
`client.api.reviews.$post({ json: { reservationId, rating, comment } })`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Sin sesión | `401` | `{ "error": "unauthorized" }` |
| Sesión de proveedor, u `Origin` distinto | `403` | `{ "error": "forbidden" }` / `{ "error": "invalid_origin" }` |
| Reserva de otro cliente | `403` | `{ "error": "forbidden" }` |
| Campo no válido | `400` | `invalid_reservation_id`, `invalid_rating` o `invalid_comment` |
| La reserva no existe | `404` | `{ "error": "not_found" }` |
| Ya está valorada | `409` | `{ "error": "already_reviewed" }` |
| No está `confirmed` (pendiente, rechazada…) | `409` | `{ "error": "invalid_reservation_status" }` |
| El servicio aún no ha pasado | `409` | `{ "error": "service_not_finished" }` |

`GET /api/experiences/:id/reviews` es público y devuelve las valoraciones de una experiencia
publicada, de la más reciente a la más antigua. Responde aunque la experiencia ya no esté
disponible, porque solo se valora cuando el servicio ha pasado. Nunca dice quién la escribió.

```json
{
  "average": 4.5,
  "count": 2,
  "reviews": [{ "id": 3, "rating": 4, "comment": "Muy recomendable.", "createdAt": "2026-12-13T14:00:00.000Z" }]
}
```

`average` va redondeada a un decimal y es `null` si no hay valoraciones. Un borrador o una
experiencia que no existe responde `404 not_found`. `GET /api/reservations` y
`GET /api/provider/reservations` incluyen `review` (`{ rating, comment, createdAt }`), que es
`null` mientras la reserva no está valorada. Las valoraciones se guardan en la tabla `reviews`.

### API de ofertas (JS-001.b)

`GET /api/offers` devuelve `200` con las experiencias que tienen una oferta flash
(`last_minute`) o empty-leg activa, ordenadas por la que caduca antes y después `id`.
Sin ofertas devuelve `[]`. Desde el frontend: `client.api.offers.$get()`.

Una experiencia aparece si está **disponible** (definición de US-001), su `offer_type` es
`last_minute` o `empty_leg` y tiene un precio original mayor que el actual. Devuelve el
mismo objeto que el catálogo más `originalPrice` y `offerExpiresAt`:

```json
[
  {
    "id": 3,
    "title": "Escapada a Ibiza de última hora",
    "category": "jet",
    "location": "Valencia → Ibiza",
    "serviceAt": "2026-11-01T12:00:00.000Z",
    "price": 4800,
    "originalPrice": 6900,
    "currency": "EUR",
    "priceUnit": "experiencia completa",
    "offerType": "last_minute",
    "offerExpiresAt": "2026-10-31T12:00:00.000Z"
  }
]
```

`price` es el precio con descuento y `originalPrice` el de antes, los dos en EUR por la
experiencia completa (encajan con `price` y `originalPrice` de `ListingCard`).
`offerExpiresAt` es ISO 8601 UTC: presentar en `Europe/Madrid`. Un fallo interno devuelve
`500` y `{ "error": "internal_error" }`.

En la base de datos, `original_price_cents` (migración `add_offer_original_price`) guarda el
precio antes del descuento; `price_cents` sigue siendo el precio que se paga y `NULL`
significa que no hay descuento.

### API de registro de cliente (US-006.b)

`POST /api/auth/signup` con `{ "name", "email", "password" }` crea una cuenta de cliente,
inicia la sesión (cookie `luxydrive_session`) y devuelve `201` con
`{ "id", "name", "role": "client" }`. Desde el frontend:
`client.api.auth.signup.$post({ json: { name, email, password } })`.

- El email se guarda sin espacios y en minúsculas; si ya existe (como cliente o proveedor)
  responde `409` y `{ "error": "email_exists" }`.
- Nombre vacío, email no válido o contraseña de menos de 8 caracteres responden `400` con
  `invalid_name`, `invalid_email` o `invalid_password`.
- Una petición sin `Origin` o con otro origen responde `403` y `invalid_origin`.
- Tablas `users` y `sessions` (migración `create_users`), según SP-002. La contraseña se
  guarda con hash y nunca aparece en respuestas ni logs.

### API de acceso y cierre de sesión (US-007.b)

- `POST /api/auth/login` con `{ "email", "password" }`: si son correctos, inicia una sesión
  nueva (cookie `luxydrive_session`, 7 días) y devuelve `200` con `{ "id", "name", "role" }`.
  Contraseña incorrecta y email inexistente responden igual: `401` e `invalid_credentials`.
  Un cuerpo sin email o contraseña responde `400` e `invalid_body`.
- `POST /api/auth/logout`: borra la sesión en D1 y caduca la cookie. Responde `204` también sin
  sesión. Las sesiones de otros dispositivos siguen activas.
- `GET /api/auth/me`: usuario de la sesión actual (`200` con `{ "id", "name", "role" }`) o `401`
  y `unauthorized`. Sirve al frontend para proteger las páginas privadas.
- Desde el frontend: `client.api.auth.login.$post({ json })`, `client.api.auth.logout.$post()`
  y `client.api.auth.me.$get()`.
- Las rutas privadas usan el middleware `requireUser` (`apps/api/src/auth/session.ts`), que
  responde `401` sin sesión válida o con la sesión caducada.

### Verificación de identidad del cliente (US-031.b)

El cliente envía sus datos identificativos y sigue su revisión. Es una demo académica: los
datos son ficticios y no se sube ni se guarda ningún documento real. Rutas del cliente de la
sesión:

- `POST /api/client/verification` con
  `{ "fullName": "Lucía Demo", "documentNumber": "X1234567L", "birthDate": "1990-05-17" }`
  envía la solicitud, que queda `pending`. Se puede volver a enviar tras un rechazo.
- `GET /api/client/verification` devuelve el estado actual.

Las dos responden con `{ status, reason, submittedAt, resolvedAt }` y nunca devuelven los
datos enviados. `status` es `unverified` (sin solicitud), `pending`, `verified` o
`rejected`, y `reason` es el motivo del rechazo. Desde el frontend:
`client.api.client.verification.$get()` y
`client.api.client.verification.$post({ json: { fullName, documentNumber, birthDate } })`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Solicitud enviada | `201` | El estado, con `status: "pending"` |
| Sin sesión | `401` | `{ "error": "unauthorized" }` |
| Sesión de proveedor, u `Origin` distinto | `403` | `{ "error": "forbidden" }` / `{ "error": "invalid_origin" }` |
| `fullName` vacío o de menos de 3 caracteres | `400` | `{ "error": "invalid_full_name" }` |
| `documentNumber` no tiene de 5 a 20 letras, números o guiones | `400` | `{ "error": "invalid_document_number" }` |
| `birthDate` no es una fecha pasada `AAAA-MM-DD` | `400` | `{ "error": "invalid_birth_date" }` |
| Ya hay una solicitud pendiente | `409` | `{ "error": "already_pending" }` |
| Ya está verificado | `409` | `{ "error": "already_verified" }` |

`GET /api/provider/reservations` incluye `clientVerified`: `true` solo si la identidad del
cliente está `verified`. El cliente no lo ve en sus propias reservas. Se guarda en
`client_verifications`, con una fila por cliente.

**Revisión, solo para `admin`** (`401` sin sesión, `403` al resto):

- `GET /api/admin/verifications/clients` lista las solicitudes, primero las pendientes y
  después de la más reciente a la más antigua: `[{ id, name, fullName, documentNumber,
  birthDate, status, reason, submittedAt, resolvedAt }]`. `id` es el del cliente. Es la única
  ruta que devuelve los datos identificativos.
- `PATCH /api/admin/verifications/clients/:id` resuelve la solicitud pendiente de ese cliente
  y responde `200` con ella: `{ "status": "verified" }` o
  `{ "status": "rejected", "reason": "El documento no coincide con el nombre." }`. El motivo
  es obligatorio al rechazar, y el cliente lo ve en `GET /api/client/verification`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Rechazo sin motivo, en blanco o de más de 500 caracteres | `400` | `{ "error": "invalid_reason" }` |
| `status` distinto de `verified` o `rejected` | `400` | `{ "error": "invalid_status" }` |
| `id` no es un entero positivo | `400` | `{ "error": "invalid_id" }` |
| El cliente no ha enviado ninguna solicitud | `404` | `{ "error": "not_found" }` |
| La solicitud ya estaba resuelta | `409` | `{ "error": "already_resolved" }` |

### API de registro de proveedor y rutas de proveedor (US-033.b)

- `POST /api/auth/signup/provider`: igual que el registro de cliente (mismas validaciones,
  `409 email_exists` si el email ya existe como cliente o proveedor), pero crea la cuenta con
  rol `provider` e inicia su sesión. Desde el frontend:
  `client.api.auth.signup.provider.$post({ json: { name, email, password } })`.
- Las funciones de proveedor se montan en `apps/api/src/routes/provider.ts` y cuelgan de
  `/api/provider/*`: sin sesión responden `401 unauthorized` y con una cuenta de cliente
  `403 forbidden`. El rol sale siempre de la sesión en D1, nunca de la petición.

### API de perfil de proveedor (US-008.b)

Con sesión de proveedor (si no, `401` o `403` como el resto de `/api/provider/*`):

- `POST /api/provider/profile` con `{ "tradeName", "description", "phone" }` crea el perfil de
  empresa propio y devuelve `201` con `{ "id", "tradeName", "description", "phone" }`. Un
  segundo perfil para la misma cuenta responde `409 profile_exists`.
- `GET /api/provider/profile`: el perfil propio (`200`) o `404 not_found` si aún no existe.
- `PATCH /api/provider/profile/:id` con uno o varios campos los cambia y devuelve el perfil.
  El perfil de otro proveedor responde `403 forbidden` y no cambia; uno inexistente, `404`.
- Un campo vacío responde `400` con `invalid_trade_name`, `invalid_description` o
  `invalid_phone`, y no se guarda nada. El contacto es un teléfono: `+` opcional y de 9 a 15
  dígitos, con espacios o guiones sueltos entre ellos.
- Desde el frontend: `client.api.provider.profile.$post({ json })`,
  `client.api.provider.profile.$get()` y
  `client.api.provider.profile[":id{[0-9]+}"].$patch({ param: { id }, json })`.
- Tabla `provider_profiles` (migración `create_provider_profiles`), una fila por cuenta.

### API de anuncios en borrador (US-009.b)

Un proveedor prepara sus anuncios como borrador y vuelve a ellos más tarde. Todo cuelga
de `/api/provider/experiences`, detrás de la sesión de proveedor de US-033 (`401` sin
sesión, `403` a una cuenta de cliente). Las escrituras exigen el `Origin` propio.

| Petición | Respuesta |
| --- | --- |
| `POST /api/provider/experiences` con al menos `title` | `201` con el borrador |
| `GET /api/provider/experiences` | `200` con los anuncios propios (borradores y publicados), del más nuevo al más antiguo |
| `GET /api/provider/experiences/:id` | `200` con el anuncio propio; `403 forbidden` si es de otro proveedor; `404 not_found` si no existe |
| `PATCH /api/provider/experiences/:id` con uno o varios campos | `200` con el anuncio actualizado (borrador o publicado, ver US-013.b); `403` si es de otro; `409 already_withdrawn` si está retirado; `409 offer_active` si cambia el precio con una oferta especial |

Campos: `title` (obligatorio, hasta 120 caracteres), y opcionales `description`,
`category` (`jet`, `yacht` o `camper`), `vehicle`, `location` y `capacity` (entero
positivo). Un campo no válido responde `400` con `invalid_<campo>`, por ejemplo
`{ "error": "invalid_title" }`. La respuesta es el anuncio con `status`: `draft` o
`published`; los campos sin rellenar van a `null`.

Los borradores (`published = 0`) no salen en `GET /api/experiences` ni en el detalle
público. La propiedad se comprueba en SQL con `provider_id`, no solo con el rol (SP-002).

En la base de datos, la migración `experience_drafts` rehace la tabla `experiences`:
todos los campos salvo `title` pasan a ser opcionales, se añade `provider_id` (`NULL` en
los datos de demo) y una restricción obliga a que un anuncio publicado tenga todos los
campos que necesitan el catálogo y el detalle.

### Precio y fecha de servicio del borrador (US-011.b)

`POST` y `PATCH /api/provider/experiences[/:id]` aceptan también:

- `price`: número en EUR por la experiencia completa, mayor o igual que 0 y con dos
  decimales como máximo. Se guarda en céntimos en `price_cents`.
- `serviceAt`: fecha y hora **en hora de Madrid** con el formato de un
  `<input type="datetime-local">`, por ejemplo `"2026-11-10T18:00"`. Se guarda en
  segundos UTC en `service_at`, teniendo en cuenta el cambio de hora.

La respuesta del anuncio incluye `price`, `currency: "EUR"`,
`priceUnit: "experiencia completa"` y `serviceAt` en ISO 8601 UTC (`null` si no se ha
rellenado). Si algo no es válido, no se guarda ningún campo de esa petición:

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Precio negativo, con más de dos decimales o que no es un número | `400` | `{ "error": "invalid_price" }` |
| Fecha mal escrita o inexistente | `400` | `{ "error": "invalid_service_at" }` |
| Fecha y hora ya pasadas | `400` | `{ "error": "service_at_in_past" }` |

### Publicar un anuncio (US-010.b)

`POST /api/provider/experiences/:id/publish` hace público un borrador propio. Queda
disponible en el catálogo a su precio normal: oferta `standard` activa hasta la fecha de
servicio, según la definición de «disponible» de US-001.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Borrador propio completo con fecha futura | `200` | El anuncio con `status: "published"` |
| Faltan campos | `400` | `{ "error": "missing_fields", "fields": ["price", "serviceAt", …] }` |
| La fecha de servicio ya ha pasado | `400` | `{ "error": "service_at_in_past" }` |
| Anuncio de otro proveedor | `403` | `{ "error": "forbidden" }` |
| Ya publicado | `409` | `{ "error": "already_published" }` |
| No existe | `404` | `{ "error": "not_found" }` |

Para publicar hacen falta el precio y la fecha de servicio, y también lo que muestran el
catálogo y el detalle: `description`, `category`, `vehicle`, `location` y `capacity`.
`fields` los lista todos, con el precio y la fecha primero. Si no se publica, el anuncio
sigue siendo un borrador oculto.

### Corregir un anuncio publicado (US-013.b)

`PATCH /api/provider/experiences/:id` también corrige un anuncio propio **ya publicado**,
con los mismos campos y validaciones que el borrador (US-009.b y US-011.b). Antes respondía
`409 already_published`. El cambio se ve enseguida en el catálogo, las ofertas y el detalle.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Cambio válido | `200` | El anuncio con `status: "published"` |
| Deja vacío un campo de texto que el catálogo necesita (`description`, `vehicle`, `location`) | `400` | `{ "error": "missing_fields", "fields": [...] }` |
| Fecha y hora ya pasadas | `400` | `{ "error": "service_at_in_past" }` |
| Anuncio de otro proveedor | `403` | `{ "error": "forbidden" }` (no cambia) |
| Anuncio retirado (US-014.b) | `409` | `{ "error": "already_withdrawn" }` (no cambia) |
| Otro precio con una oferta especial sin terminar (US-016.b) | `409` | `{ "error": "offer_active" }` (no cambia) |
| Otro `bookingMode` con reservas pendientes o confirmadas sin anular (US-028.b) | `409` | `{ "error": "booking_mode_locked" }` (no cambia) |
| El anuncio se retira o recibe una oferta mientras se guarda | `409` | `{ "error": "listing_changed" }` (no cambia) |

Si cambia `serviceAt`, la oferta se ajusta para que siga siendo coherente: una oferta
`standard` dura hasta la nueva fecha de servicio, y una oferta especial (`last_minute` o
`empty_leg`) nunca termina después del servicio. Si no se guarda, no cambia ningún campo.

El precio no se cambia mientras el anuncio tiene una oferta especial, en curso o caducada:
primero se termina con `DELETE /api/provider/experiences/:id/offer` (US-016.b), que devuelve
el precio normal. Los demás campos sí se corrigen durante la oferta.

### Retirar un anuncio publicado (US-014.b)

`POST /api/provider/experiences/:id/withdraw` deja de ofrecer un anuncio publicado propio.
El anuncio no se borra: queda con la oferta inactiva y deja de estar **disponible**
(definición de US-001), así que desaparece de `GET /api/experiences` y de `GET /api/offers`,
y su detalle responde `410 not_available`. En `GET /api/provider/experiences[/:id]` aparece
con `status: "withdrawn"` (los otros estados son `draft` y `published`).

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Anuncio propio publicado | `200` | El anuncio con `status: "withdrawn"` |
| Anuncio de otro proveedor | `403` | `{ "error": "forbidden" }` (sigue disponible) |
| Es un borrador | `409` | `{ "error": "not_published" }` |
| Ya estaba retirado | `409` | `{ "error": "already_withdrawn" }` |
| No existe | `404` | `{ "error": "not_found" }` |
| `id` no válido | `400` | `{ "error": "invalid_id" }` |

En la base de datos, `withdrawn_at` (migración `experience_withdrawn_at`, segundos Unix UTC)
guarda cuándo se retiró; `NULL` significa que no está retirado. Desde el frontend:
`client.api.provider.experiences[":id"].withdraw.$post({ param: { id: "1" } })`.

### Denunciar y ocultar un anuncio (US-030.b)

`POST /api/experiences/:id/report` con `{ "reason": "Las fotos no corresponden al vehículo." }`
registra una denuncia para que la revise un administrador. Vale cualquier sesión (cliente o
proveedor). La denuncia **no** oculta el anuncio por sí sola. Responde `201` con
`{ id, experienceId, reason, status: "pending", createdAt }`. Desde el frontend:
`client.api.experiences[":id"].report.$post({ param: { id }, json: { reason } })`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Sin sesión | `401` | `{ "error": "unauthorized" }` |
| `Origin` distinto | `403` | `{ "error": "invalid_origin" }` |
| `reason` vacío, de menos de 10 o de más de 500 caracteres | `400` | `{ "error": "invalid_reason" }` |
| `id` no es un entero positivo | `400` | `{ "error": "invalid_id" }` |
| No existe, es un borrador o ya está ocultado | `404` | `{ "error": "not_found" }` |
| Ya tiene una denuncia pendiente suya de ese anuncio | `409` | `{ "error": "already_reported" }` |

Un anuncio **ocultado** (`experiences.hidden_at`, con su motivo en `hidden_reason`) deja de
estar disponible: desaparece del catálogo y de las ofertas, su detalle responde
`404 not_found`, igual que sus valoraciones (`GET /api/experiences/:id/reviews`), no se puede
solicitar, el proveedor no puede confirmar solicitudes y sale de los favoritos (tampoco se
puede guardar). Las denuncias se guardan en `reports`, con el estado `pending`, `hidden` o
`dismissed`.

**Moderación, solo para `admin`** (`401` sin sesión, `403` al resto):

- `GET /api/admin/reports` lista las denuncias, primero las pendientes y después de la más
  reciente a la más antigua: `[{ id, experienceId, experienceTitle, reporterName, reason,
  status, createdAt, resolvedAt, hiddenReason }]`.
- `PATCH /api/admin/reports/:id` resuelve una denuncia pendiente y responde `200` con ella:
  - `{ "status": "hidden", "reason": "Fotos engañosas" }` oculta el anuncio con ese motivo
    (obligatorio) y da por resueltas todas sus denuncias pendientes. Si ya estaba ocultado,
    conserva el primer motivo.
  - `{ "status": "dismissed" }` descarta la denuncia sin tocar el anuncio.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Ocultar sin motivo, en blanco o de más de 500 caracteres | `400` | `{ "error": "invalid_reason" }` |
| `status` distinto de `hidden` o `dismissed` | `400` | `{ "error": "invalid_status" }` |
| `id` no es un entero positivo | `400` | `{ "error": "invalid_id" }` |
| La denuncia no existe | `404` | `{ "error": "not_found" }` |
| La denuncia ya estaba resuelta | `409` | `{ "error": "already_resolved" }` |

### Ofertas especiales de un anuncio propio (US-016.b)

Un proveedor rebaja un anuncio publicado propio con una oferta flash (`last_minute`) o
empty-leg, que aparece en `GET /api/offers` (JS-001) con su precio, el precio de antes y su
vigencia. Un anuncio tiene una sola oferta a la vez.

`POST /api/provider/experiences/:id/offer` con
`{ "type": "last_minute" | "empty_leg", "price": 650.5, "until": "2030-06-14T20:00" }`.
`price` es el precio rebajado en EUR por la experiencia completa y `until`, el fin de la
oferta en hora de Madrid (formato de `<input type="datetime-local">`). Responde `201` con
`{ id, offerType, price, originalPrice, currency, priceUnit, offerExpiresAt }`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Precio igual o mayor que el normal | `400` | `{ "error": "price_not_lower" }` |
| `until` ya ha pasado | `400` | `{ "error": "until_in_past" }` |
| `until` después de la fecha de servicio | `400` | `{ "error": "until_after_service" }` |
| Campo no válido | `400` | `invalid_offer_type`, `invalid_price` o `invalid_until` |
| Ya hay una oferta especial en curso | `409` | `{ "error": "offer_active" }` (no quedan dos precios) |
| Borrador, anuncio retirado o servicio pasado | `409` | `{ "error": "not_available" }` |
| Anuncio de otro proveedor | `403` | `{ "error": "forbidden" }` |

`DELETE /api/provider/experiences/:id/offer` termina la oferta especial y devuelve el
anuncio a su precio normal hasta la fecha de servicio (`200` con la oferta `standard`).
Sirve también para una oferta ya caducada: al caducar, el anuncio deja de estar disponible
(definición de US-001) hasta que se termina la oferta o se lanza otra. Sin oferta especial
responde `409 no_active_offer`.

En la base de datos se reutilizan las columnas de JS-001: `offer_type`, `price_cents`
(precio rebajado), `original_price_cents` (precio normal) y `offer_expires_at`.

### Fotografía de un anuncio (US-015.b)

Un anuncio puede tener una fotografía propia. `POST /api/provider/experiences` y
`PATCH /api/provider/experiences/:id` aceptan `imageUrl`, con las mismas reglas en borrador
y en publicado. Solo se guardan dos formas de dirección, porque el front la pone en
`<img src>`:

- `https://` con dominio y sin usuario ni contraseña: `https://images.example.com/velero.jpg`.
- Un archivo propio de `apps/web/public/images/`: `/images/yacht.jpg`.

En el `PATCH`, `imageUrl: null` quita la foto propia. Si un cambio no incluye `imageUrl`,
la foto no cambia.

`GET /api/experiences`, `GET /api/offers`, `GET /api/experiences/:id` y las rutas
`/api/provider/experiences` devuelven `imageUrl`, que es `null` si el anuncio no tiene foto
propia. Con `null`, o si la imagen no carga, el front muestra la imagen por defecto de su
categoría (US-015.a).

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Dirección no segura: `http://`, `javascript:`, `data:`, `//host`, otra carpeta, `..`, vacía, con espacios o de más de 2048 caracteres | `400` | `{ "error": "invalid_image_url" }` (no cambia) |
| Anuncio de otro proveedor | `403` | `{ "error": "forbidden" }` (no cambia) |

En la base de datos, `image_url` (migración `experience_image_url`) admite `NULL`. Desde el
frontend: `client.api.provider.experiences[":id"].$patch({ param: { id }, json: { imageUrl } })`.

## Despliegue y credenciales

Los despliegues los hace siempre GitHub Actions; nadie necesita acceso a Cloudflare para desarrollar.

- Secret `CLOUDFLARE_API_TOKEN`: token con permisos de Workers, D1 y R2 de la cuenta.
- Variable `CLOUDFLARE_ACCOUNT_ID`.
- Secret de Workers `AUTH_PEPPER` en `dev`, `staging` y `production`: valor aleatorio de al menos
  32 bytes y distinto en cada entorno (SP-002). Sin él, registro y login responden `500`. Lo
  configura DevOps con `wrangler secret put AUTH_PEPPER --env <entorno>`; en local va en
  `apps/api/.dev.vars` (`AUTH_PEPPER=...`).
- Secret `DEMO_PROVIDER_PASSWORD` en el entorno `staging` de GitHub: contraseña del proveedor de demo
  (mínimo 8 caracteres). Solo lo usa el workflow **Seed staging**.
- Configuración de los tres entornos: `apps/api/wrangler.jsonc`.

| Workflow | Disparador |
| --- | --- |
| `ci.yml` | PR contra `staging` o `main` |
| `dev.yml` | PRs contra `staging` y push a `staging` |
| `deploy-staging.yml` | push a `staging` |
| `deploy-production.yml` | tag `v*` en `main` |
| `main-guard.yml` | PR contra `main` |
| `back-merge.yml` | push a `main` |
| `reset-dev-db.yml` | manual |
| `seed-staging.yml` | manual |
| `acceptance.yml` | manual |

Después de cada despliegue (dev, staging y producción), la acción `.github/actions/deploy` llama a
`/api/health` del entorno y el job falla si no responde `200` tras 5 intentos (TR-006). El error
aparece en la pestaña Actions con el nombre del entorno: `Health check (<entorno>)`.

## SP-002: autenticación y roles (Sprint 1)

Decisión de diseño para #29. La implementación corresponde a #45 (registro de
cliente y BD), #48 (login/logout) y #51 (registro y autorización de proveedor).
No añade endpoints ni migraciones por sí sola.

### Contraseñas

- Usar Web Crypto nativo de Workers: PBKDF2-HMAC-SHA-256, 100 000 iteraciones,
  salt aleatorio de 16 bytes por contraseña y resultado de 32 bytes. Guardar
  versión, algoritmo, iteraciones, salt y hash; nunca la contraseña ni sus logs.
- Antes de PBKDF2, aplicar HMAC-SHA-256 a la contraseña UTF-8 con un secreto
  `AUTH_PEPPER` aleatorio de al menos 32 bytes, distinto por entorno. El resultado
  binario es la entrada de PBKDF2. El pepper va en Workers Secrets y en
  `.dev.vars` en local, nunca en D1 ni en Git. Si falta, fallar de forma cerrada.
  Los tests usarán un secreto ficticio. No cambiar el pepper sin planificar el
  restablecimiento de contraseñas: cambiarlo invalida las verificaciones existentes.
- Comparar hashes con una función de tiempo constante disponible en Workers.
  Para email inexistente, ejecutar también la derivación con un registro ficticio
  y responder igual que para contraseña incorrecta: `401 invalid_credentials`.
- Motivo: funciona sin librerías nativas ni servicios externos. **Compromiso del
  sprint:** el límite de Workers es 100 000 iteraciones; no equivale a la
  recomendación de OWASP de 600 000 para PBKDF2-SHA-256. El pepper separado de D1
  reduce el riesgo de una filtración solo de la BD, pero no sustituye ese coste.
  Antes de abrir registro público real, revisar el hash y limitar intentos de
  registro/login; no presentar esta decisión como un endurecimiento de producción.
- Referencias: [Web Crypto de Workers](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/),
  [límite de PBKDF2 en workerd](https://github.com/cloudflare/workerd/issues/1346),
  [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

### Usuarios y sesiones en D1

- `users`: id, nombre, email normalizado (trim + minúsculas, `UNIQUE`), datos del
  hash y rol restringido a `client` o `provider`. Un email identifica una sola
  cuenta entre ambos roles. La restricción SQL resuelve también registros simultáneos.
- El endpoint de registro de cliente fija `client`; el de proveedor fija
  `provider`. No aceptar un rol arbitrario enviado por el navegador. El registro
  de proveedor es público según US-033; no implica aprobación de una empresa.
- `sessions`: hash SHA-256 del token como clave, `user_id` como clave foránea y
  `expires_at` como timestamp Unix UTC en segundos. El token se genera con
  `crypto.getRandomValues` (32 bytes), se codifica en base64url y solo se entrega
  al navegador. SHA-256 es adecuado aquí porque el token es aleatorio de alta
  entropía; no lo es para guardar contraseñas.
- Cookie `luxydrive_session`: `HttpOnly; Secure; SameSite=Lax; Path=/`, sin
  `Domain` (aislada por host), `Max-Age=604800`. En desarrollo local HTTP se omite
  únicamente `Secure`. Duración fija de 7 días, sin renovación automática.
- Registro y login crean un token nuevo y devuelven solo id, nombre y rol.
  Cada petición privada consulta sesión y usuario en D1; una sesión vencida
  (`expires_at <= ahora`) se rechaza aunque siga existiendo su fila.
- Logout mediante POST: borrar la sesión de D1 y expirar la cookie con el mismo
  nombre y Path. Es idempotente (204 incluso sin sesión). No basta con borrar
  la cookie: un token copiado también debe quedar invalidado. Las sesiones de
  otros dispositivos siguen activas. La limpieza de filas vencidas no condiciona
  la autorización.

### Autorización y contrato compartido

- Sin sesión válida: `401 unauthorized`. Con sesión de cliente en una ruta de
  proveedor: `403 forbidden`. Resolver el rol en servidor, nunca desde un campo
  de la petición o del almacenamiento del navegador.
- Un proveedor solo puede consultar o modificar sus propios recursos: comprobar
  también la relación de propiedad en SQL. El rol por sí solo no basta (#54, #57).
- Registro: nombre no vacío, email válido y contraseña de al menos 8 caracteres;
  `400` con campo inválido, `409 email_exists` si ya existe el email, y sesión
  iniciada tras éxito. No devolver hashes, salts, pepper ni tokens en JSON.
- Operaciones con efectos usan POST/PATCH/DELETE, nunca GET. Rechazar escrituras
  de autenticación o autenticadas cuyo `Origin` no coincida con el origen de la
  petición (también si falta); frontend y API comparten origen. Esto complementa
  SameSite frente a CSRF, incluido login/logout. No habilitar CORS con credenciales
  para orígenes arbitrarios.
- Tests de implementación: registro válido/duplicado/campos, credenciales erróneas,
  sesión ausente/vencida/revocada, separación client/provider, propiedad de recursos
  y Origin incorrecto. Las migraciones serán nuevas y compatibles con el despliegue.

## SP-003: estados y reglas de una reserva (Sprint 2)

Decisión de diseño para #93. La implementación corresponde a #106 (solicitar,
US-018.b), #109 (resolver, US-020.b) y #112 (mis reservas, US-019.b). En Sprint 2 una
reserva es una **reserva privada completa** (EP-004): un único cliente se queda la
experiencia entera, sea cual sea su capacidad. Las experiencias compartidas son EP-015.

### Estados y transiciones

| Estado | Significa | Quién llega a él |
| --- | --- | --- |
| `pending` | Solicitud enviada, esperando al proveedor | El cliente, al solicitar |
| `confirmed` | El proveedor la ha aceptado: la experiencia es de ese cliente | El proveedor dueño del anuncio |
| `rejected` | El proveedor la ha rechazado, o ha confirmado otra | El proveedor dueño del anuncio, o el sistema al confirmar otra |

- Solo se pasa de `pending` a `confirmed` o a `rejected`. `confirmed` y `rejected` son
  finales en este sprint: anular una reserva es US-026 y el pago es US-021.
- Resolver una solicitud que ya no está pendiente responde `409 already_resolved`, sin
  cambiar nada. Así, dos decisiones a la vez nunca se pisan.

### Disponibilidad y competencia entre solicitudes

- Se puede solicitar una experiencia **disponible**: la definición de US-001 (publicada,
  oferta activa y sin caducar, servicio futuro) y, además, **sin reserva confirmada**.
  El catálogo, las ofertas y el detalle usan esa misma definición: una experiencia
  confirmada desaparece del catálogo y su detalle responde `410 not_available`.
- Varias solicitudes pendientes pueden convivir sobre la misma experiencia: el
  proveedor elige. Un mismo cliente solo puede tener una pendiente por experiencia
  (`409 already_requested`). Tras un rechazo puede volver a solicitar mientras siga
  disponible.
- Al confirmar una solicitud, en la misma transacción (`DB.batch`) se rechazan las
  demás pendientes de esa experiencia. Esas solicitudes pasan a `rejected` y su cliente
  lo ve en sus reservas.
- **Solo una confirmada por experiencia**: lo garantiza la base de datos con un índice
  único parcial (`experience_id` donde `status = 'confirmed'`), no solo la API. Si dos
  confirmaciones compiten, la segunda falla y responde `409`.
- El proveedor solo puede confirmar mientras la experiencia sigue disponible (si el
  servicio ya pasó, la oferta caducó o la retiró con US-014, responde
  `409 not_available`). Rechazar una pendiente siempre está permitido.

### Qué se guarda

Tabla `reservations` (migración nueva):

- `id`, `experience_id` (FK a `experiences`) y `client_id` (FK a `users`), ambas con
  `ON DELETE CASCADE`.
- `status`, restringido a `pending`, `confirmed` o `rejected`.
- `price_cents`: el precio de la experiencia **en el momento de solicitar**. US-013
  permite corregir un anuncio publicado, y el cliente ha pedido a un precio concreto.
  La fecha de servicio, en cambio, se lee siempre del anuncio.
- `created_at` y `decided_at`, en segundos Unix UTC (`decided_at` es `NULL` mientras
  está pendiente).

### Rutas y protección

| Ruta | Quién | Historia |
| --- | --- | --- |
| `POST /api/reservations` con `{ "experienceId": 7 }` | Cliente | US-018.b |
| `GET /api/reservations` | Cliente: solo las suyas | US-019.b |
| `GET /api/provider/reservations` | Proveedor: solo las de sus anuncios | US-020.b |
| `PATCH /api/provider/reservations/:id` con `{ "status": "confirmed" }` o `"rejected"` | Proveedor dueño del anuncio | US-020.b |

- Se aplican las reglas de SP-002: sin sesión `401 unauthorized`; con el rol equivocado
  `403 forbidden` (un proveedor no puede solicitar, un cliente no puede resolver); las
  escrituras exigen el mismo `Origin`.
- La propiedad se comprueba en SQL: `client_id` es siempre el de la sesión, nunca un
  campo de la petición, y el proveedor se comprueba con `experiences.provider_id`.
  Resolver una solicitud del anuncio de otro proveedor responde `403 forbidden` y no
  cambia su estado.
- Solicitar algo que no existe o que no está publicado responde `404 not_found` (igual
  que el detalle, para no revelar borradores). Si está publicado pero ya no está
  disponible, `410 not_available`.
- Cada solicitud se devuelve con `id`, `experienceId`, `experienceTitle`, `serviceAt`
  (ISO 8601 UTC), `price`, `currency`, `status` y `createdAt`; al proveedor se le añade
  `clientName`. Nunca se devuelve el email del cliente.

## API de reservas (Sprint 2)

Implementación de SP-003. Las reglas completas están en la sección anterior.

### Solicitar una reserva (US-018.b)

`POST /api/reservations` con `{ "experienceId": 7 }` crea una solicitud de reserva del
cliente de la sesión, con las reglas de SP-003 (#93). Desde el frontend:
`client.api.reservations.$post({ json: { experienceId } })`. Responde `201` con:

```json
{
  "id": 12,
  "experienceId": 7,
  "experienceTitle": "Velero en Palma",
  "serviceAt": "2026-12-05T17:30:00.000Z",
  "price": 900,
  "currency": "EUR",
  "status": "pending",
  "createdAt": "2026-11-24T19:00:00.000Z"
}
```

`price` es el precio en el momento de solicitar; se guarda en `reservations.price_cents`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Sin sesión | `401` | `{ "error": "unauthorized" }` |
| Sesión de proveedor, u `Origin` distinto | `403` | `{ "error": "forbidden" }` / `{ "error": "invalid_origin" }` |
| `experienceId` no es un entero positivo | `400` | `{ "error": "invalid_experience_id" }` |
| No existe o es un borrador | `404` | `{ "error": "not_found" }` |
| Publicada pero no disponible (oferta caducada o retirada, servicio pasado o ya reservada) | `410` | `{ "error": "not_available" }` |
| El cliente ya tiene una solicitud pendiente de esa experiencia | `409` | `{ "error": "already_requested" }` |

"Disponible" es la definición de US-001 más **sin reserva confirmada**: una experiencia
reservada sale del catálogo y de las ofertas, y su detalle responde `410`. La base de datos
impide dos reservas confirmadas para la misma experiencia (índice único parcial).

### Mis reservas (US-019.b)

`GET /api/reservations` devuelve las solicitudes del cliente de la sesión, primero las de
servicio más próximo, con su estado actual (`pending`, `confirmed` o `rejected`). Desde el
frontend: `client.api.reservations.$get()`. Responde `200` con una lista (vacía si no tiene
ninguna) de objetos con la misma forma que `POST /api/reservations`. Nunca incluye
solicitudes de otros clientes ni el email del cliente.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Sin sesión | `401` | `{ "error": "unauthorized" }` |
| Sesión de proveedor | `403` | `{ "error": "forbidden" }` |

### Avisos de cambio en una reserva (US-024.b)

Cuando el proveedor confirma o rechaza una solicitud (US-020.b), el cliente recibe un aviso en
su cuenta. Lo reciben también los clientes cuyas solicitudes se rechazan al confirmar otra.
Los avisos están activados por defecto y el cliente puede desactivarlos. Mientras están
desactivados no se genera ningún aviso. Rutas del cliente de la sesión:

- `GET /api/notifications` devuelve sus avisos, del más reciente al más antiguo:

  ```json
  {
    "unreadCount": 1,
    "preferences": { "reservationChanges": true },
    "notifications": [
      {
        "id": 4,
        "reservationId": 12,
        "experienceId": 7,
        "experienceTitle": "Velero en Palma",
        "status": "confirmed",
        "createdAt": "2026-12-13T14:05:00.000Z",
        "read": false
      }
    ]
  }
  ```

  `createdAt` es cuándo cambió la reserva, en UTC; el front lo muestra en hora de Madrid.
- `PATCH /api/notifications/:id/read` marca un aviso como leído y devuelve el aviso con el
  `unreadCount` actualizado.
- `PATCH /api/notifications/read-all` los marca todos como leídos: `{ "updated": 2, "unreadCount": 0 }`.
- `PATCH /api/notifications/preferences` con `{ "reservationChanges": false }` desactiva
  los avisos, y con `true` los vuelve a activar.

Desde el frontend: `client.api.notifications.$get()`,
`client.api.notifications[":id"].read.$patch({ param: { id } })`,
`client.api.notifications["read-all"].$patch()` y
`client.api.notifications.preferences.$patch({ json: { reservationChanges } })`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Sin sesión | `401` | `{ "error": "unauthorized" }` |
| Sesión de proveedor, u `Origin` distinto | `403` | `{ "error": "forbidden" }` / `{ "error": "invalid_origin" }` |
| Aviso de otro cliente (no cambia) | `403` | `{ "error": "forbidden" }` |
| El aviso no existe | `404` | `{ "error": "not_found" }` |
| `id` no es un entero positivo | `400` | `{ "error": "invalid_id" }` |
| `reservationChanges` no es un booleano | `400` | `{ "error": "invalid_preferences" }` |

En la base de datos van en `notifications`, con un aviso por reserva y estado, y en
`notification_preferences`, donde no tener fila significa que los avisos están activados.
Para avisar de otros cambios, como anular una reserva (US-026), se usa
`notifyReservationChanges` (`apps/api/src/routes/notifications.ts`) en el mismo `DB.batch`
que el cambio.

### Resolver solicitudes de reserva (US-020.b)

Rutas de proveedor, con las reglas de SP-003 (#93):

- `GET /api/provider/reservations` devuelve las solicitudes de **sus** anuncios, de la más
  nueva a la más antigua, con el mismo objeto que US-018.b más `clientName`.
- `PATCH /api/provider/reservations/:id` con `{ "status": "confirmed" }` o
  `{ "status": "rejected" }` resuelve una solicitud pendiente y devuelve la solicitud
  actualizada. Confirmar rechaza en la misma transacción las demás pendientes de esa
  experiencia, que deja de estar disponible. El cliente ve el estado nuevo en sus reservas.

Desde el frontend: `client.api.provider.reservations.$get()` y
`client.api.provider.reservations[":id"].$patch({ param: { id }, json: { status } })`.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Sin sesión | `401` | `{ "error": "unauthorized" }` |
| Sesión de cliente, u `Origin` distinto | `403` | `{ "error": "forbidden" }` / `{ "error": "invalid_origin" }` |
| Solicitud sobre el anuncio de otro proveedor (no cambia nada) | `403` | `{ "error": "forbidden" }` |
| `id` no es un entero positivo | `400` | `{ "error": "invalid_id" }` |
| `status` distinto de `confirmed` o `rejected` | `400` | `{ "error": "invalid_status" }` |
| La solicitud no existe | `404` | `{ "error": "not_found" }` |
| Ya no está pendiente (incluido rechazada al confirmar otra) | `409` | `{ "error": "already_resolved" }` |
| Confirmar cuando la experiencia ya no está disponible | `409` | `{ "error": "not_available" }` |

Rechazar una solicitud pendiente siempre está permitido.

### Pagar una reserva confirmada (US-021.b)

Pago **simulado** (sandbox): no hay pasarela ni cobros reales. `POST /api/reservations/:id/pay`
con `{ "method": "test_card", "amount": 900 }` paga una reserva `confirmed` del cliente de la
sesión. `method` es `test_card` o `test_transfer`, y `amount` debe ser exactamente el precio
de la reserva (el que el cliente ha confirmado). Desde el frontend:
`client.api.reservations[":id"].pay.$post({ param: { id }, json: { method, amount } })`.
Responde `201` con la reserva, igual que en US-019.b, con su comprobante en `payment`:

```json
{
  "id": 12,
  "status": "confirmed",
  "price": 900,
  "payment": {
    "reference": "LD-7KQ2M9XH4P",
    "method": "test_card",
    "paidAt": "2026-12-13T14:05:00.000Z"
  }
}
```

`paidAt` va en UTC; el front lo muestra en hora de Madrid. `GET /api/reservations` y
`GET /api/provider/reservations` también devuelven `payment`, que es `null` mientras la
reserva no está pagada. El pago se guarda en la tabla `reservation_payments`, con un único
pago por reserva garantizado por la base de datos.

| Caso | Status | Cuerpo |
| --- | --- | --- |
| Sin sesión | `401` | `{ "error": "unauthorized" }` |
| Sesión de proveedor, u `Origin` distinto | `403` | `{ "error": "forbidden" }` / `{ "error": "invalid_origin" }` |
| Reserva de otro cliente (no cambia nada) | `403` | `{ "error": "forbidden" }` |
| `id` no es un entero positivo | `400` | `{ "error": "invalid_id" }` |
| `method` distinto de `test_card` o `test_transfer` | `400` | `{ "error": "invalid_payment_method" }` |
| `amount` no es un importe válido | `400` | `{ "error": "invalid_amount" }` |
| `amount` distinto del precio de la reserva | `400` | `{ "error": "amount_mismatch" }` |
| La reserva no existe | `404` | `{ "error": "not_found" }` |
| Ya está pagada | `409` | `{ "error": "already_paid" }` |
| No está `confirmed` (pendiente, rechazada…) | `409` | `{ "error": "invalid_reservation_status" }` |
