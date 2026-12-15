import assert from "node:assert/strict";
import test from "node:test";
import {
  buildMatrix,
  criteriaInSpec,
  renderDetail,
  renderMarkdown,
  resultsByCriterion,
  testsInSpec,
} from "./acceptance-traceability.mjs";

const stories = [
  { id: "US-018", title: "Solicitar", sprint: 2, trello: "https://trello.com/c/x", criteria: 3 },
  { id: "JS-001", title: "Ofertas", sprint: 1, trello: "https://trello.com/c/y", criteria: 1 },
];

test("reads the criterion from test titles, also when the title is on the next line", () => {
  const source = `
    test("US-018 · C1 · El cliente solicita", async () => {});
    test(
      "US-018 · C2 · Solo una queda confirmada",
      async () => {},
    );
    // test("US-018 · C9 · comentado, pero sigue contando como declarado") no se usa aquí
    test("sin identificador", async () => {});
  `;
  assert.deepEqual(criteriaInSpec(source).slice(0, 2), ["US-018 · C1", "US-018 · C2"]);
});

test("reports covered, missing, orphan and duplicated criteria", () => {
  const tested = ["US-018 · C1", "US-018 · C2", "US-018 · C2", "US-018 · C4", "US-099 · C1"];
  const matrix = buildMatrix(stories, tested, null);
  assert.deepEqual(matrix.rows[0].covered, ["US-018 · C1", "US-018 · C2"]);
  assert.deepEqual(matrix.rows[0].missing, ["US-018 · C3"]);
  assert.deepEqual(matrix.rows[1].missing, ["JS-001 · C1"]);
  assert.deepEqual(matrix.orphans, ["US-018 · C4", "US-099 · C1"]);
  assert.deepEqual(matrix.duplicated, ["US-018 · C2"]);
});

test("a criterion passes only if every test carrying it passes", () => {
  const report = {
    suites: [
      {
        specs: [{ title: "US-018 · C1 · a", ok: true }],
        suites: [
          {
            specs: [
              { title: "US-018 · C2 · b", ok: true },
              { title: "US-018 · C2 · b bis", ok: false },
              { title: "JS-001 · C1 · c", ok: false },
            ],
          },
        ],
      },
    ],
  };
  const results = resultsByCriterion(report);
  assert.equal(results.get("US-018 · C1"), "PASS");
  assert.equal(results.get("US-018 · C2"), "FAIL");
  assert.equal(results.get("JS-001 · C1"), "FAIL");

  const tested = ["US-018 · C1", "US-018 · C2", "US-018 · C3", "JS-001 · C1"];
  const markdown = renderMarkdown(buildMatrix(stories, tested, results));
  assert.match(markdown, /Criterios con test: 4\/4 \(100\.0 %\)/);
  assert.match(markdown, /Criterios en PASS: 1\/4 \(25\.0 %\)/);
});

test("the detail has one row per criterion with its test and state", () => {
  const source = `
    test("US-018 · C1 · El cliente solicita", async () => {});
    test("US-018 · C2 · Solo una queda confirmada", async ({
      signUp,
    }) => {});
  `;
  const tests = testsInSpec(source).map((found) => ({ ...found, file: "us-018.spec.ts" }));
  assert.deepEqual(
    tests.map((found) => found.title),
    ["El cliente solicita", "Solo una queda confirmada"],
  );

  const results = new Map([
    ["US-018 · C1", "PASS"],
    ["US-018 · C2", "FAIL"],
  ]);
  const lines = renderDetail(stories.slice(0, 1), tests, results).split("\n");
  assert.match(lines[2], /US-018.*\| C1 \| `us-018\.spec\.ts` · El cliente solicita \| PASS \|/);
  assert.match(lines[3], /\| C2 \| .*Solo una queda confirmada \| FAIL \|/);
  assert.match(lines[4], /\| C3 \| — \| sin test \|/);
});
