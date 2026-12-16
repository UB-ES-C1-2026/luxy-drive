// Tabla de coverage por paquete a partir de los `coverage-summary.json` que deja `pnpm coverage`.
// En la CI se escribe en el resumen del job; en local, por la salida estándar.
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const packages = ["apps/api", "apps/web", "packages/ui"];
const metrics = ["statements", "branches", "functions", "lines"];

const rows = packages.map((pkg) => {
  const file = `${pkg}/coverage/coverage-summary.json`;
  if (!existsSync(file)) return `| \`${pkg}\` | sin datos | | | |`;
  const { total } = JSON.parse(readFileSync(file, "utf8"));
  const cells = metrics.map((m) => `${total[m].pct} % (${total[m].covered}/${total[m].total})`);
  return `| \`${pkg}\` | ${cells.join(" | ")} |`;
});

const table = [
  "## Coverage",
  "",
  "| Paquete | Sentencias | Ramas | Funciones | Líneas |",
  "| --- | --- | --- | --- | --- |",
  ...rows,
  "",
].join("\n");

if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, table);
console.log(table);
