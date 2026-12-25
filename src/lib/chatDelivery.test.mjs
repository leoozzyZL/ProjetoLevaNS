import { test } from "node:test";
import assert from "node:assert/strict";
import { chatDelivery } from "./chatDelivery.ts";
const row = (seq) => ({
  ride: "test",
  seq,
  sender: "driver",
  nonce: String(seq),
  body: "Teste",
  sent_at: new Date().toISOString(),
});
test("socket renders immediately without a follow-up query; HTTP echoes do not render twice", () => {
  const frames = [];
  const feed = chatDelivery("test", (rows) => frames.push(rows.map((m) => m.seq)));
  assert.equal(feed.accept([row(1)]), false);
  assert.deepEqual(frames, [[1]]);
  feed.accept([row(1)]);
  feed.accept([row(2)]);
  feed.accept([row(1)]);
  assert.deepEqual(frames, [[1], [1, 2]]);
});
test("out of order acknowledgements recover gaps without skipping or repeating messages", () => {
  const frames = [];
  const feed = chatDelivery("test", (rows) => frames.push(rows.map((m) => m.seq)));
  assert.equal(feed.accept([row(3)]), true);
  assert.equal(feed.cursor(), 0);
  assert.equal(feed.accept([row(1)]), true);
  assert.equal(feed.cursor(), 1);
  assert.equal(feed.accept([row(2), row(3)]), false);
  assert.deepEqual(frames, [[1], [1, 2, 3]]);
  assert.equal(feed.cursor(), 3);
});
test("wrong ride and incomplete events require a fresh read", () => {
  const feed = chatDelivery("test", () => assert.fail());
  for (const m of [
    null,
    {},
    row(0),
    row(201),
    { ...row(1), ride: "another" },
    { ...row(1), body: null },
  ])
    assert.equal(feed.accept([m]), true);
  assert.equal(feed.cursor(), 0);
});
