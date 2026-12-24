import { test } from "node:test";
import assert from "node:assert/strict";
import { journeyGate, watchJourney, confirmJourney } from "./journeySync.ts";

test("a slow read survives polling and cannot overwrite a newer command", () => {
  const gate = journeyGate();
  const read = gate.begin(false);
  assert.equal(gate.begin(false), undefined);
  assert.ok(read.current());
  const write = gate.begin(true);
  assert.ok(read.signal.aborted);
  assert.equal(read.current(), false);
  read.finish();
  assert.ok(write.current());
  assert.equal(gate.begin(true), undefined);
  assert.equal(gate.begin(false), undefined);
  write.finish();
  const resumed = gate.begin(false);
  gate.clear();
  assert.ok(resumed.signal.aborted);
  assert.equal(resumed.current(), false);
});
test("timeout aborts the request without replaying the command", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const gate = journeyGate();
  const write = gate.begin(true);
  t.mock.timers.tick(15000);
  assert.ok(write.signal.aborted);
  assert.equal(gate.begin(true), undefined);
  write.finish();
  assert.ok(gate.begin(false));
  gate.clear();
});
test("refresh on resume, stop in background, remove all listeners", () => {
  const page = new EventTarget();
  const host = new EventTarget();
  let tick,
    reads = 0,
    lost = 0;
  host.setInterval = (fn, ms) => {
    assert.equal(ms, 5000);
    tick = fn;
    return 1;
  };
  host.clearInterval = (id) => {
    assert.equal(id, 1);
    tick = null;
  };
  const stop = watchJourney(
    () => reads++,
    () => lost++,
    page,
    host,
  );
  tick();
  page.hidden = true;
  tick();
  host.dispatchEvent(new Event("focus"));
  assert.equal(reads, 1);
  host.dispatchEvent(new Event("offline"));
  assert.equal(lost, 1);
  page.hidden = false;
  page.dispatchEvent(new Event("visibilitychange"));
  for (const e of ["focus", "pageshow", "online"]) host.dispatchEvent(new Event(e));
  assert.equal(reads, 5);
  stop();
  assert.equal(tick, null);
  page.dispatchEvent(new Event("visibilitychange"));
  for (const e of ["focus", "pageshow", "online", "offline"]) host.dispatchEvent(new Event(e));
  assert.equal(reads, 5);
  assert.equal(lost, 1);
});
test("destructive actions can be dismissed before sending", () => {
  for (const cmd of ["cancel", "finish", "decline"]) {
    assert.equal(
      confirmJourney(cmd, () => false),
      false,
    );
    assert.equal(
      confirmJourney(cmd, () => true),
      true,
    );
  }
  assert.equal(
    confirmJourney("accept", () => assert.fail()),
    true,
  );
});
