# Plan de QA · Sprint 3 (TR-012)

Qué comprobamos, con qué tests, cómo lo medimos y cuándo damos una historia por buena. Aplica a la entrega del Sprint 3 (v1.0.0) y a todo lo ya entregado en los Sprints 0, 1 y 2.

## 1. Principio: los tests salen de las user stories

Cada user story de Trello tiene criterios de aceptación («Dado… cuando… entonces…»). **Cada criterio tiene exactamente un test de aceptación**, y el test lleva la historia y el criterio en el título:

```
US-026 · C3 · No se puede anular a menos de 24 horas del servicio
└ historia   └ criterio nº 3 de la tarjeta de Trello
```

Así, de cualquier test se llega a su criterio y de cualquier criterio a su test. Una historia está terminada cuando todos sus criterios están en PASS, no cuando «parece que funciona».

## 2. Niveles de test

| Nivel | Qué comprueba | Dónde | Cuándo se ejecuta | ¿Bloquea el merge? |
| --- | --- | --- | --- | --- |
| Integración de la API | Cada endpoint: caso correcto, errores, permisos y reglas de negocio, con una base de datos real de prueba | `apps/api/test/` (Vitest dentro del runtime de Workers) | En cada PR (CI) | Sí |
| Unitario de front y UI | Lógica pura: precios, fechas en hora de Madrid, utilidades | `apps/web/src/*.test.ts`, `packages/ui/src/*.test.ts` | En cada PR (CI) | Sí |
| Aceptación (E2E) | Un test por criterio de aceptación, como lo haría una persona: por la API pública o por pantalla, contra un entorno desplegado | `apps/acceptance/tests/us-0XX.spec.ts` (Playwright) | Manual o Actions → **Acceptance tests**, contra dev o staging | No: informa (dev es compartido) |
| Regresión | Que lo entregado en sprints anteriores sigue funcionando | La suma de los dos niveles anteriores sobre las historias de S0, S1 y S2 | En cada PR (API) y antes de cada release (aceptación) | Sí para la release |
| Exploratorio manual | Lo que un test no ve: aspecto, textos, móvil a 375 px | Dev, staging y producción (solo lectura) | Antes de la release | Sí si hay un defecto alto |

Los tests de aceptación crean sus propios datos (cuentas `qa-…@luxydrive.test`, anuncios `QA · …`) y por eso **nunca se ejecutan contra producción**; en producción solo se hace comprobación manual de lectura y `/api/health`.

## 3. Trazabilidad

- El inventario de historias está en [`apps/acceptance/stories.json`](../../apps/acceptance/stories.json): identificador, sprint, tarjeta de Trello y número de criterios.
- `pnpm traceability` cruza el inventario con los títulos de los tests y devuelve la matriz historia → criterios → tests, con los criterios que no tienen test.
- `pnpm traceability --strict` falla si falta algún test o si un test apunta a un criterio que no existe.
- Con el informe de Playwright (`--results`), la misma matriz añade PASS o FAIL por criterio. El workflow **Acceptance tests** la publica en el resumen de cada ejecución: ese resumen es la evidencia que QA enlaza en la tarjeta de Trello.

Si la Product Owner añade, quita o reordena criterios en Trello, se actualiza `stories.json` y el test correspondiente en la misma PR.

## 4. Métricas y objetivos

Línea base medida el 12-dic-2026 sobre `staging` (commit `75b0c60`) y dev. El inventario tiene 118 criterios: 7 del Sprint 0, 42 del Sprint 1, 16 del Sprint 2 y 53 del Sprint 3 (13 historias).

| Métrica | Cómo se mide | Línea base | Objetivo para la entrega |
| --- | --- | --- | --- |
| Criterios de aceptación con test | `pnpm traceability` | 16 de 118 (13,6 %): solo el Sprint 2 | 118 de 118 (100 %) |
| Criterios en PASS, Sprints 0–2 (regresión) | Workflow **Acceptance tests** contra dev y staging | 16 de 16 medidos; 49 sin test | 65 de 65 |
| Criterios en PASS, Sprint 3 | Igual | 0 de 53 (13 historias sin implementar) | 100 % de los criterios de cada historia que entre en la release |
| Coverage de la API: líneas | `pnpm coverage` | 95,6 % | ≥ 90 % (umbral en CI) |
| Coverage de la API: ramas | `pnpm coverage` | 88,1 % | ≥ 85 % (umbral en CI) |
| Coverage de la API: funciones | `pnpm coverage` | 100 % | ≥ 95 % (umbral en CI) |
| Coverage de la API: sentencias | `pnpm coverage` | 93,4 % | ≥ 90 % (umbral en CI) |
| Tests automáticos en CI | `pnpm test` | 270 (API 244, web 19, UI 7), todos en verde | Todos en verde; cada endpoint nuevo con caso correcto y caso de error |
| Tests inestables | La suite de aceptación tres veces seguidas | 0 | 0 |
| Defectos abiertos en la release | Issues con etiqueta `bug` | 0 | 0 de severidad alta |

Sobre el coverage:

- **El umbral de la API es un suelo, no una meta.** Está justo por debajo de lo medido para que la CI falle si una PR añade código sin tests. Solo se mueve hacia arriba.
- **El coverage de web (1,4 %) y de UI (2,6 %) es bajo a propósito y no tiene umbral.** Las pantallas no se prueban con tests unitarios, sino con los tests de aceptación en un navegador real, que es donde un fallo de pantalla se ve. Los tests unitarios de front cubren solo la lógica pura (precios y fechas). La métrica que mide las pantallas es la de criterios en PASS.
- Coverage alto no significa que el producto haga lo que debe: dice qué código se ejecuta en los tests. Lo que dice si el producto cumple es la trazabilidad con los criterios.

## 5. Regresión

La suite de regresión son los tests de aceptación de las historias ya entregadas (S0, S1 y S2) más los tests de la API.

| Momento | Qué se ejecuta | Qué pasa si falla |
| --- | --- | --- |
| Cada PR contra `staging` | `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm coverage` (CI) | La PR no se puede mergear |
| Historia del Sprint 3 desplegada en dev | Sus tests de aceptación y la suite de regresión completa, contra dev | La historia no pasa a Done; se abre un `BUG-0XX` si rompe algo anterior |
| Antes de la release `staging` → `main` | Suite de aceptación completa contra staging | No se hace la release |
| Después de desplegar producción | `/api/health` (automático, TR-006) y recorrido manual de lectura | Se revierte la release |

## 6. Cuándo una historia pasa a Done (puerta de QA)

1. La CI de su PR está en verde, con el coverage de la API por encima del umbral.
2. Sus tests de aceptación existen (un test por criterio) y están todos en PASS contra dev.
3. La suite de regresión sigue entera en PASS contra dev.
4. Revisión manual a 375 px de sus pantallas: sin scroll horizontal y con los textos en español.
5. QA deja en la tarjeta de Trello el comentario `QA en dev <fecha>: X/X PASS` con el enlace a la ejecución de **Acceptance tests**, y marca los criterios.

Si un criterio falla, la historia vuelve a In Progress con el criterio y la evidencia. Un test no se modifica para que pase: o se corrige el código, o la Product Owner cambia el criterio en Trello y entonces se cambia el test.

## 7. Cómo ejecutarlo

```bash
pnpm coverage                          # tests + coverage; falla si la API baja del umbral
pnpm traceability                      # matriz criterio → test
pnpm traceability --detail --sprint 3  # una fila por criterio del sprint: historia, test y estado
pnpm acceptance                        # aceptación contra dev
pnpm acceptance us-026                 # solo una historia

# Matriz con PASS/FAIL por criterio a partir de una ejecución local
cd apps/acceptance && CI=1 pnpm exec playwright test; cd ../..
node scripts/acceptance-traceability.mjs --results apps/acceptance/acceptance-results.json
```
