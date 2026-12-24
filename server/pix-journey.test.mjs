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
    const online = () => run(3, "online", null, "campus");
    await assert.rejects(request(), /no driver/);
    await assert.rejects(run(1, "online", null, "campus"));
    await online();
    await run(3, "offline");
    await assert.rejects(request(), /no driver/);
    await online();
    let t = (await request()).trip;
    assert.equal((await run(3, "decline", t.id)).trip.phase, "declined");
    await assert.rejects(run(3, "accept", t.id));
    await online();
    t = (await request()).trip;
    assert.equal((await run(1, "cancel", t.id)).trip.phase, "cancelled");
    await online();
    t = (await request()).trip;
    await db.exec(
      "update leva_private.pix_journeys set expires=now()-interval '1 minute' where phase='requested'",
    );
    assert.equal((await run(3, "accept", t.id)).trip.phase, "expired");
    await db.exec(
      "insert into leva_private.pix_wallets(id,account) values(fixture_id(4),fixture_id(4))",
    );
    await run(4, "online", null, "praia");
    await online();
    const key = randomUUID();
    t = (await request(key)).trip;
    assert.equal((await request(key)).trip.id, t.id);
    await assert.rejects(request());
    await assert.rejects(run(1, "accept", t.id));
    async function gps(n, cmd, share = null, lat = -5.84, age = 0) {
      await db.exec("begin");
      try {
        await db.query("select fixture_as($1)", [n]);
        await db.exec("set local role authenticated");
        const r = await db.query(
          "select public.natal_pix_tracking($1,$2,$3,-35.20,10,clock_timestamp()-make_interval(secs=>$4),$5) as gps",
          [cmd, t.id, lat, age, share],
        );
        await db.exec("commit");
        return r.rows[0].gps;
      } catch (err) {
        await db.exec("rollback");
        throw err;
      }
    }
    assert.equal((await run(4)).trip, null);
    await assert.rejects(gps(3, "start"));
    await run(3, "accept", t.id);
    await assert.rejects(online());
    await assert.rejects(gps(1, "start"));
    const token = (await gps(3, "start")).sharing;
    await assert.rejects(gps(3, "publish", token, 100));
    await assert.rejects(gps(3, "publish", token, -5.84, 40));
    await gps(3, "publish", token);
    assert.equal((await gps(1, "status")).point.lat, -5.84);
    assert.equal(await gps(4, "status"), null);
    await assert.rejects(gps(4, "publish", token));
    await gps(3, "stop", token);
    assert.equal((await gps(1, "status")).point, null);
    const second = (await gps(3, "start")).sharing;
    await assert.rejects(gps(3, "publish", token));
    await gps(3, "publish", second);
    await db.exec("update leva_private.pix_position set sampled_at=now()-interval '31 seconds'");
    assert.equal((await gps(1, "status")).point, null);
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
    assert.equal(await gps(1, "status"), null);
    await assert.rejects(gps(3, "publish", second));
    assert.equal(
      (await db.query("select count(*)::int n from leva_private.pix_position")).rows[0].n,
      0,
    );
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
