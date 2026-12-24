import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const compiled = ts.transpileModule(
  await readFile(new URL("./locationFeedback.ts", import.meta.url), "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } },
).outputText;
const { locationProblem, positionProblem } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled).toString("base64")
);
test("distinguishes permission, unavailable provider and timeout without exposing coordinates", () => {
  assert.match(locationProblem({ code: 1 }), /negado/);
  assert.match(locationProblem({ code: 2 }), /serviços/);
  assert.match(locationProblem({ code: 3 }), /Tempo esgotado/);
  assert.doesNotMatch(locationProblem(new Error("secret")), /secret/);
});
test("matches server freshness and accuracy boundaries", () => {
  const check = (accuracy, timestamp) =>
    positionProblem({ coords: { accuracy }, timestamp }, 30000);
  assert.equal(check(200, 10000), "");
  assert.equal(check(5, 35000), "");
  assert.match(check(201, 30000), /Precisão/);
  assert.match(check(5, 9999), /desatualizada/);
  assert.match(check(5, 35001), /desatualizada/);
});
