import test from "node:test";
import assert from "node:assert/strict";
import { openLedger, runDrill } from "./pix-drill.mjs";
test("sandbox server through actual migrations credits once and recovers a replay", async () => {
  const pg = await openLedger();
  try {
    let creates = 0,
      confirms = 0,
      payment;
    const request = async (url, opts) => {
      const { origin, pathname, searchParams } = new URL(url);
      assert.equal(origin, "https://api-sandbox.asaas.com");
      assert.equal(opts.redirect, "error");
      if (pathname === "/v3/customers")
        return Response.json({
          data: [
            {
              id: "cus_fixture",
              name: searchParams.get("name"),
              notificationDisabled: true,
            },
          ],
        });
      if (pathname === "/v3/payments" && opts.method === "POST") {
        creates++;
        payment = { ...JSON.parse(opts.body), id: "pay_test", status: "PENDING" };
        assert.equal(payment.value, 13.34);
        return Response.json(payment);
      }
      if (pathname === "/v3/payments") {
        assert.equal(searchParams.get("externalReference"), payment.externalReference);
        return Response.json({ data: [payment] });
      }
      if (pathname === "/v3/payments/pay_test/pixQrCode")
        return Response.json({ payload: "000201test", encodedImage: "iVBORw0KGgoAAA==" });
      if (pathname === "/v3/sandbox/payment/pay_test/confirm") {
        confirms++;
        payment.status = "RECEIVED";
        throw Error("simulated lost response");
      }
      assert.equal(pathname, "/v3/payments/pay_test");
      return Response.json(payment);
    };
    assert.equal((await runDrill(pg, "invalid", request)).state, "wrongKey");
    for (let n = 0; n < 2; n++) {
      const result = await runDrill(pg, "$aact_hmlg_fixture", request);
      assert.equal(result.state, "confirmed");
      assert.deepEqual(result.entry, { entries: 1, total: 1334, driver: 1189, platform: 145 });
    }
    assert.equal(creates, 1);
    assert.equal(confirms, 1);
  } finally {
    await pg.close();
  }
});
