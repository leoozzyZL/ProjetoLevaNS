import test from "node:test";
import assert from "node:assert/strict";
import { checkSandbox } from "../scripts/check-asaas.mjs";
const inactive = {
  enabled: true,
  emailEnabledForProvider: false,
  smsEnabledForProvider: false,
  emailEnabledForCustomer: false,
  smsEnabledForCustomer: false,
  phoneCallEnabledForCustomer: false,
  whatsappEnabledForCustomer: false,
};
test("Sandbox check distinguishes login from notification settings without making writes", async () => {
  for (const [rules, expected] of [
    [{ data: [inactive] }, "verified"],
    [{ data: [{ enabled: false, emailEnabledForCustomer: true }] }, "verified"],
    [{ data: [{ ...inactive, whatsappEnabledForCustomer: true }] }, "active"],
    [{ data: [{ ...inactive, smsEnabledForProvider: true }] }, "active"],
    [{ data: [inactive], hasMore: true }, "notifications"],
    [{ data: [{ enabled: true }] }, "notifications"],
    [null, "notifications"],
  ]) {
    const paths = [];
    const result = await checkSandbox("$aact_hmlg_fixture", async (url, opts) => {
      assert.equal(url.origin, "https://api-sandbox.asaas.com");
      assert.equal(opts.redirect, "error");
      assert.equal(opts.method ?? "GET", "GET");
      paths.push(url.pathname);
      if (paths.length === 1)
        return Response.json({
          data: [
            { name: url.searchParams.get("name"), id: "cus_test", notificationDisabled: false },
          ],
        });
      return rules ? Response.json(rules) : new Response(null, { status: 403 });
    });
    assert.equal(result, expected);
    assert.deepEqual(paths, ["/v3/customers", "/v3/customers/cus_test/notifications"]);
  }
});
test("rejects production keys locally", async () => {
  assert.equal(await checkSandbox("$aact_prod_fixture", () => assert.fail()), "wrongKey");
});
