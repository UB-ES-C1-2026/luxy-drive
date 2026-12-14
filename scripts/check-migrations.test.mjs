import assert from "node:assert/strict";
import { test } from "node:test";
import { findMigrationViolations } from "./check-migrations.mjs";

// base: migraciones en el merge-base con la rama destino (nombre -> contenido).
// head: migraciones en el último commit de la PR.
// history: para cada commit de la PR, sus migraciones (del más antiguo al más nuevo).
const base = { "001_users.sql": "A" };

test("pasa si la PR no toca migraciones", () => {
  assert.deepEqual(findMigrationViolations({ base, head: base, history: [base] }), []);
});

test("pasa si la PR solo añade una migración nueva", () => {
  const head = { ...base, "002_new.sql": "B" };
  assert.deepEqual(findMigrationViolations({ base, head, history: [head] }), []);
});

test("falla si la PR cambia una migración de la rama base", () => {
  const head = { "001_users.sql": "A2" };
  assert.deepEqual(findMigrationViolations({ base, head, history: [head] }), [
    { file: "001_users.sql", reason: "changed" },
  ]);
});

test("falla si la PR borra o renombra una migración de la rama base", () => {
  const head = { "009_users.sql": "A" };
  assert.deepEqual(findMigrationViolations({ base, head, history: [head] }), [
    { file: "001_users.sql", reason: "removed" },
  ]);
});

test("falla si una migración de la PR cambia entre commits (caso #185)", () => {
  const first = { ...base, "002_cancel.sql": "recrear tabla" };
  const second = { ...base, "002_cancel.sql": "ALTER TABLE" };
  assert.deepEqual(findMigrationViolations({ base, head: second, history: [first, second] }), [
    { file: "002_cancel.sql", reason: "rewritten" },
  ]);
});

test("pasa si la PR borra una migración que solo existía en la PR y crea otra (arreglo de #185)", () => {
  const first = { ...base, "002_cancel.sql": "recrear tabla" };
  const second = { ...base, "002_cancel.sql": "ALTER TABLE" };
  const third = { ...base, "003_cancelled_at.sql": "ALTER TABLE" };
  assert.deepEqual(
    findMigrationViolations({ base, head: third, history: [first, second, third] }),
    [],
  );
});

test("falla si una migración de la PR se borra y vuelve con otro contenido", () => {
  const first = { ...base, "002_x.sql": "v1" };
  const second = { ...base };
  const third = { ...base, "002_x.sql": "v2" };
  assert.deepEqual(
    findMigrationViolations({ base, head: third, history: [first, second, third] }),
    [{ file: "002_x.sql", reason: "rewritten" }],
  );
});

test("ordena los fallos por nombre de fichero", () => {
  const head = { "000_a.sql": "x", "001_users.sql": "A2" };
  const prev = { ...base, "000_a.sql": "y" };
  assert.deepEqual(
    findMigrationViolations({ base, head, history: [prev, head] }).map((v) => v.file),
    ["000_a.sql", "001_users.sql"],
  );
});
