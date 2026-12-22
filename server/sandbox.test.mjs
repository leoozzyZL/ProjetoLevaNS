import test from "node:test";
import assert from "node:assert/strict";
import { sandboxPix, testIdentity } from "./sandbox.mjs";
const config = { apiKey: "mock", customer: "cus_test" };
const ref = { key: "fixture", currency: "BRL", amount_cents: 1334 };
const payment = {
  customer: "cus_test",
  billingType: "PIX",
  id: "pay_test",
  externalReference: "fixture",
  value: 13.34,
  status: "RECEIVED",
};
test("sandbox scenarios accept no personal data or live mode", async () => {
  for (const scenario of ["approve", "decline_document_expired"]) {
    const result = await testIdentity(
      { apiKey: "mock", workflow: "test", scenario },
      async (url, opt) => {
        const payload = JSON.parse(opt.body);
        assert.equal(payload.sandbox_scenario, scenario);
        assert.deepEqual(Object.keys(payload).sort(), [
          "sandbox_scenario",
          "vendor_data",
          "workflow_id",
        ]);
        assert.equal(opt.redirect, "error");
        return Response.json({ session_id: "fake" });
      },
    );
    assert.equal(result.session, "fake");
    assert.equal(result.verified, undefined);
  }
  await assert.rejects(testIdentity({ apiKey: "mock", workflow: "test", scenario: "live" }));
});
test("Pix dispatches once and credits only after querying the provider", async () => {
  let reserved = false,
    posts = 0,
    credits = 0;
  const db = {
    async reserve() {
      const dispatch = !reserved;
      reserved = true;
      return { ...ref, dispatch };
    },
    async lookup() {
      return ref;
    },
    async record(...args) {
      assert.deepEqual(args, [
        "fixture",
        "asaas_sandbox",
        "received:pay_test",
        "pay_test",
        "capture",
        1334,
        "BRL",
      ]);
      return credits++ === 0;
    },
  };
  const pix = sandboxPix({ ...config, db }, async (url, opt) => {
    assert.equal(new URL(url).origin, "https://api-sandbox.asaas.com");
    assert.equal(opt.redirect, "error");
    if (opt.method === "POST") {
      posts++;
      assert.equal(JSON.parse(opt.body).value, 13.34);
      return Response.json({ ...payment, status: "PENDING" });
    }
    return Response.json(url.endsWith("pixQrCode") ? { payload: "test" } : payment);
  });
  assert.equal((await pix.create("ride")).payload, "test");
  assert.equal((await pix.create("ride")).status, "reconcile");
  assert.equal(posts, 1);
  assert.equal(credits, 0);
  assert.equal((await pix.reconcile("ride", "pay_test")).posted, true);
  assert.equal((await pix.reconcile("ride", "pay_test")).posted, false);
});
test("wrong payment, amount, reference, method or customer never credit", async () => {
  const db = { lookup: async () => ref };
  for (const mismatch of [
    { value: 1 },
    { id: "pay_other" },
    { externalReference: "other" },
    { billingType: "CREDIT_CARD" },
    { customer: "cus_other" },
  ]) {
    const pix = sandboxPix({ ...config, db }, async () =>
      Response.json({ ...payment, ...mismatch }),
    );
    await assert.rejects(pix.reconcile("ride", "pay_test"), /mismatch/);
  }
  const pix = sandboxPix({ ...config, db }, async () =>
    Response.json({ ...payment, status: "PENDING" }),
  );
  assert.equal((await pix.reconcile("ride", "pay_test")).status, "review");
});
test("an ambiguous timeout never retries the Pix request", async () => {
  let attempts = 0;
  const db = { reserve: async () => ({ ...ref, dispatch: attempts === 0 }) };
  const pix = sandboxPix({ ...config, db }, async () => {
    attempts++;
    throw new Error("timeout");
  });
  await assert.rejects(pix.create("ride"), /timeout/);
  assert.equal((await pix.create("ride")).status, "reconcile");
  assert.equal(attempts, 1);
});
