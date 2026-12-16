// Matriz de trazabilidad de QA (TR-012): cada criterio de aceptación de cada user story debe
// tener un test de aceptación con su mismo identificador en el título (`US-018 · C2 · …`).
//
//   node scripts/acceptance-traceability.mjs                    matriz y % de criterios con test
//   node scripts/acceptance-traceability.mjs --strict           además falla si falta o sobra alguno
//   node scripts/acceptance-traceability.mjs --results r.json   añade PASS/FAIL del informe JSON de Playwright
//   node scripts/acceptance-traceability.mjs --detail --sprint 3   una fila por criterio: historia, test y estado
//
// El inventario de historias y su número de criterios (los de Trello) está en
// apps/acceptance/stories.json.
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const TITLE = /\b((?:US|JS)-\d{3}) · C(\d+) · /;

/** Identificadores `US-018 · C2` de los tests declarados en el código de un spec. */
export function criteriaInSpec(source) {
  const found = [];
  for (const match of source.matchAll(/\btest\(\s*["'`]((?:US|JS)-\d{3}) · C(\d+) · /g)) {
    found.push(`${match[1]} · C${Number(match[2])}`);
  }
  return found;
}

/** Los mismos tests con su título, para la matriz por criterio. */
export function testsInSpec(source) {
  const found = [];
  for (const match of source.matchAll(
    /\btest\(\s*["'`]((?:US|JS)-\d{3}) · C(\d+) · ([^\n]*?)["'`],\s*(?:\n|async)/g,
  )) {
    found.push({ key: `${match[1]} · C${Number(match[2])}`, title: match[3] });
  }
  return found;
}

/**
 * Una fila por criterio de aceptación: historia, criterio, test que lo comprueba y estado
 * (PASS o FAIL si hay resultados; «con test» o «sin test» si no).
 */
export function renderDetail(stories, tests, results) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  const rows = [];
  for (const story of stories) {
    for (let n = 1; n <= story.criteria; n++) {
      const key = `${story.id} · C${n}`;
      const test = tests.find((candidate) => candidate.key === key);
      const state = test ? (results?.get(key) ?? "con test") : "sin test";
      rows.push(
        line([
          n === 1 ? `[${story.id}](${story.trello}) · ${story.title}` : "",
          `C${n}`,
          test ? `\`${test.file}\` · ${test.title}` : "—",
          state,
        ]),
      );
    }
  }
  const header = ["Historia", "Criterio", "Test", "Estado"];
  return [line(header), line(header.map(() => "---")), ...rows, ""].join("\n");
}

/** PASS o FAIL por criterio a partir del informe JSON de Playwright. */
export function resultsByCriterion(report) {
  const results = new Map();
  const visit = (suite) => {
    for (const spec of suite.specs ?? []) {
      const match = TITLE.exec(spec.title);
      if (!match) continue;
      const key = `${match[1]} · C${Number(match[2])}`;
      // Un criterio solo pasa si pasan todos los tests que lo llevan en el título.
      results.set(key, results.get(key) !== "FAIL" && spec.ok ? "PASS" : "FAIL");
    }
    for (const child of suite.suites ?? []) visit(child);
  };
  for (const suite of report.suites ?? []) visit(suite);
  return results;
}

/** Cruza el inventario de historias con los tests encontrados (y sus resultados, si los hay). */
export function buildMatrix(stories, tested, results) {
  const counts = new Map();
  for (const key of tested) counts.set(key, (counts.get(key) ?? 0) + 1);

  const known = new Set();
  const rows = stories.map((story) => {
    const criteria = Array.from({ length: story.criteria }, (_, i) => `${story.id} · C${i + 1}`);
    for (const key of criteria) known.add(key);
    return {
      ...story,
      covered: criteria.filter((key) => counts.has(key)),
      missing: criteria.filter((key) => !counts.has(key)),
      passed: results ? criteria.filter((key) => results.get(key) === "PASS") : null,
      failed: results ? criteria.filter((key) => results.get(key) === "FAIL") : null,
    };
  });
  return {
    rows,
    // Tests cuyo criterio no existe en el inventario (historia desconocida o número de más).
    orphans: [...counts.keys()].filter((key) => !known.has(key)),
    duplicated: [...counts].filter(([, n]) => n > 1).map(([key]) => key),
  };
}

const pct = (part, total) => (total === 0 ? "n/a" : `${((100 * part) / total).toFixed(1)} %`);
const short = (keys) => keys.map((key) => key.split(" · ")[1]).join(", ") || "—";

export function renderMarkdown({ rows, orphans, duplicated }) {
  const withResults = rows.some((row) => row.passed);
  const header = ["Sprint", "Historia", "Criterios", "Con test", "Sin test"];
  if (withResults) header.push("PASS", "FAIL");

  const line = (cells) => `| ${cells.join(" | ")} |`;
  const body = rows.map((row) => {
    const cells = [
      `S${row.sprint}`,
      `[${row.id}](${row.trello}) · ${row.title}`,
      row.criteria,
      row.covered.length,
      short(row.missing),
    ];
    if (withResults) cells.push(row.passed.length, short(row.failed));
    return line(cells);
  });

  const sum = (pick) => rows.reduce((total, row) => total + pick(row), 0);
  const total = sum((row) => row.criteria);
  const covered = sum((row) => row.covered.length);
  const summary = [`**Criterios con test: ${covered}/${total} (${pct(covered, total)}).**`];
  for (const sprint of [...new Set(rows.map((row) => row.sprint))].sort()) {
    const own = rows.filter((row) => row.sprint === sprint);
    const ownTotal = own.reduce((n, row) => n + row.criteria, 0);
    const ownCovered = own.reduce((n, row) => n + row.covered.length, 0);
    summary.push(`- Sprint ${sprint}: ${ownCovered}/${ownTotal} (${pct(ownCovered, ownTotal)})`);
  }
  if (withResults) {
    const passed = sum((row) => row.passed.length);
    summary.push("", `**Criterios en PASS: ${passed}/${total} (${pct(passed, total)}).**`);
  }
  if (orphans.length > 0)
    summary.push("", `Tests sin criterio en el inventario: ${orphans.join("; ")}`);
  if (duplicated.length > 0)
    summary.push("", `Criterios con más de un test: ${duplicated.join("; ")}`);

  return [
    "## Trazabilidad: criterios de aceptación → tests",
    "",
    line(header),
    line(header.map(() => "---")),
    ...body,
    "",
    ...summary,
    "",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const resultsFile = args.includes("--results") ? args[args.indexOf("--results") + 1] : null;
  const dir = "apps/acceptance/tests";

  const stories = JSON.parse(readFileSync("apps/acceptance/stories.json", "utf8"));
  const tested = readdirSync(dir)
    .filter((file) => file.endsWith(".spec.ts"))
    .flatMap((file) => criteriaInSpec(readFileSync(`${dir}/${file}`, "utf8")));
  const results = resultsFile
    ? resultsByCriterion(JSON.parse(readFileSync(resultsFile, "utf8")))
    : null;

  const sprint = args.includes("--sprint") ? Number(args[args.indexOf("--sprint") + 1]) : null;
  const selected = sprint === null ? stories : stories.filter((story) => story.sprint === sprint);
  const matrix = buildMatrix(selected, tested, results);
  // Con --sprint, los tests de los demás sprints no son huérfanos.
  if (sprint !== null) matrix.orphans = [];
  let markdown = renderMarkdown(matrix);
  if (args.includes("--detail")) {
    const tests = readdirSync(dir)
      .filter((file) => file.endsWith(".spec.ts"))
      .flatMap((file) =>
        testsInSpec(readFileSync(`${dir}/${file}`, "utf8")).map((test) => ({ ...test, file })),
      );
    markdown += `\n### Detalle por criterio\n\n${renderDetail(selected, tests, results)}`;
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  console.log(markdown);

  const gaps = matrix.rows.some((row) => row.missing.length > 0) || matrix.orphans.length > 0;
  if (args.includes("--strict") && gaps) {
    console.error("Hay criterios sin test o tests sin criterio.");
    process.exitCode = 1;
  }
}
