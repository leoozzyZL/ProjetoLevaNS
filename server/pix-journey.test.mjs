import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openLedger } from "./pix-drill.mjs";

test("invited passenger → driver PIN → single checkout → verified credit → payout", async () => {
  const db = await openLedger();
  try {
    await db.exec(`update leva_private.payment_gate set accepting=false;
 insert into public.pix_sandbox(customer,account) values('cus_demo',fixture_id(1));
 insert into leva_private.pix_wallets(id,account) values(fixture_id(3),fixture_id(3));`);
    async function run(n, cmd = "status", target = null, route = null, pin = null) {
      await db.exec("begin");
      try {
        await db.query("select fixture_as($1)", [n]);
        await db.exec("set local role authenticated");
        const result = (
          await db.query("select public.natal_pix_journey($1,$2,$3,$4) as j", [
            cmd,
            target,
            route,
            pin,
          ])
        ).rows[0].j;
        await db.exec("commit");
        return result;
      } catch (e) {
        await db.exec("rollback");
        throw e;
      }
    }
    const request = (key = randomUUID()) => run(1, "request", key, "campus");
    assert.equal(await run(2), null);
    await assert.rejects(run(3, "request", randomUUID(), "campus"));
    await assert.rejects(run(1, "request", randomUUID(), "invalid"));
    let t = (await request()).trip;
    assert.equal((await run(3, "decline", t.id)).trip.phase, "declined");
    await assert.rejects(run(3, "accept", t.id));
    t = (await request()).trip;
    assert.equal((await run(1, "cancel", t.id)).trip.phase, "cancelled");
    t = (await request()).trip;
    await db.exec(
      "update leva_private.pix_journeys set expires=now()-interval '1 minute' where phase='requested'",
    );
    assert.equal((await run(3, "accept", t.id)).trip.phase, "expired");
    const key = randomUUID();
    t = (await request(key)).trip;
    assert.equal((await request(key)).trip.id, t.id);
    await assert.rejects(request());
    await assert.rejects(run(1, "accept", t.id));
    await run(3, "accept", t.id);
    await assert.rejects(run(3, "finish", t.id));
    assert.equal((await run(3, "arrive", t.id)).trip.pin, null);
    const pin = (await run(1)).trip.pin;
    assert.match(pin, /^\d{6}$/);
    assert.equal((await run(3, "start", t.id, null, "wrong")).outcome, "invalid_pin");
    await run(3, "start", t.id, null, pin);
    assert.equal((await run(1)).trip.pin, null);
    await assert.rejects(run(1, "cancel", t.id));
    await assert.rejects(run(1, "finish", t.id));
    assert.equal((await run(3, "finish", t.id)).payment, "ready");
    await assert.rejects(run(3, "finish", t.id));
    await assert.rejects(request());
    assert.deepEqual(
      (
        await db.query(
          "select total,commission from public.pix_trips join leva_private.pix_splits using(ride)",
        )
      ).rows,
      [{ total: 1120, commission: 31 }],
    );
    await db.exec(
      "update public.pix_trips set phase='pending',payment='pay_test'; update public.pix_trips set phase='received',received_at=now();update public.pix_trips set phase='received'",
    );
    assert.equal((await run(1)).payment, "received");
    await db.exec("begin;select fixture_as(3);set local role authenticated");
    const pay = async () =>
      (await db.query("select public.natal_pix_wallet(fixture_id(94),989) as w")).rows[0].w;
    assert.equal((await pay()).outcome, "posted");
    assert.equal((await pay()).outcome, "replayed");
    assert.equal((await pay()).available, 0);
    await db.exec("commit");
    assert.equal(
      (await db.query("select count(*)::int n from leva_private.pix_entries")).rows[0].n,
      2,
    );
  } finally {
    await db.close();
  }
});
