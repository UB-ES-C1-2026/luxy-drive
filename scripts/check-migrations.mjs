// TR-013: impide cambiar migraciones que ya se han podido aplicar en algún entorno.
// D1 registra las migraciones solo por nombre: si se reescribe un fichero ya aplicado,
// el despliegue dice "No migrations to apply!" y el cambio nunca llega a la BD (#185).
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const MIGRATIONS_DIR = "apps/api/migrations";

/**
 * @param {object} input
 * @param {Record<string, string>} input.base migraciones del merge-base con la rama destino
 * @param {Record<string, string>} input.head migraciones del último commit de la PR
 * @param {Record<string, string>[]} input.history migraciones de cada commit de la PR, en orden
 * @returns {{ file: string, reason: "changed" | "removed" | "rewritten" }[]}
 */
export function findMigrationViolations({ base, head, history }) {
  const violations = [];
  for (const [file, content] of Object.entries(base)) {
    if (!(file in head)) violations.push({ file, reason: "removed" });
    else if (head[file] !== content) violations.push({ file, reason: "changed" });
  }
  // Cada push a una PR redespliega dev, así que cualquier versión subida puede estar aplicada.
  // Solo cuentan las que siguen en la PR: borrar una migración propia y crear otra está bien.
  for (const file of Object.keys(head)) {
    if (file in base) continue;
    const versions = new Set(history.filter((m) => file in m).map((m) => m[file]));
    if (versions.size > 1) violations.push({ file, reason: "rewritten" });
  }
  return violations.sort((a, b) => a.file.localeCompare(b.file));
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

// nombre -> hash del blob, para los .sql del directorio de migraciones en un commit.
function migrationsAt(commit) {
  const out = git("ls-tree", commit, `${MIGRATIONS_DIR}/`);
  const files = {};
  for (const line of out.split("\n").filter(Boolean)) {
    const [meta, path] = line.split("\t");
    if (path.endsWith(".sql")) files[path.slice(MIGRATIONS_DIR.length + 1)] = meta.split(" ")[2];
  }
  return files;
}

const MESSAGES = {
  changed: "ya está en la rama base y la PR cambia su contenido",
  removed: "ya está en la rama base y la PR la borra o la renombra",
  rewritten:
    "cambia de contenido entre commits de la PR y dev ya pudo aplicar una versión anterior",
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { BASE_SHA, HEAD_SHA } = process.env;
  if (!BASE_SHA || !HEAD_SHA) {
    console.error("Faltan BASE_SHA y HEAD_SHA.");
    process.exit(1);
  }
  const mergeBase = git("merge-base", BASE_SHA, HEAD_SHA);
  const commits = git("rev-list", "--reverse", `${mergeBase}..${HEAD_SHA}`)
    .split("\n")
    .filter(Boolean);
  const violations = findMigrationViolations({
    base: migrationsAt(mergeBase),
    head: migrationsAt(HEAD_SHA),
    history: commits.map(migrationsAt),
  });
  for (const { file, reason } of violations) {
    console.error(
      `::error file=${MIGRATIONS_DIR}/${file}::${file} ${MESSAGES[reason]}. ` +
        "No edites una migración ya aplicada: crea una nueva con `pnpm db:new <nombre>`.",
    );
  }
  if (violations.length > 0) process.exitCode = 1;
  else console.log("Ninguna migración ya aplicada ha cambiado.");
}
