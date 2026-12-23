import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const compiled = ts.transpileModule(
  await readFile(new URL("./pixRefresh.ts", import.meta.url), "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } },
).outputText;
const { watchPixStatus } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled).toString("base64")
);
test("Pix follows a background payment and checks again after returning, including after polling stops", () => {
  const page = new EventTarget(),
    host = new EventTarget();
  let tick,
    reads = 0;
  host.setInterval = (fn, ms) => {
    assert.equal(ms, 5000);
    tick = fn;
    return 1;
  };
  host.clearInterval = () => {
    tick = null;
  };
  page.hidden = true;
  const stop = watchPixStatus(() => reads++, page, host);
  for (let i = 0; i < 36; i++) tick();
  assert.equal(tick, null);
  assert.equal(reads, 36);
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(reads, 36);
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  host.dispatchEvent(new Event("online"));
  assert.equal(reads, 38);
  stop();
  page.dispatchEvent(new Event("visibilitychange"));
  host.dispatchEvent(new Event("focus"));
  assert.equal(reads, 38);
});
