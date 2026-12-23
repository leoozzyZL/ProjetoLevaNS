import test from "node:test";
import assert from "node:assert/strict";
import { openLedger } from "./pix-drill.mjs";

test("Sandbox Pix credits the correct driver once, holds refunds and offsets late reversals", async () => {
  const pg = await openLedger();
  try {
    await pg.exec(`update leva_private.payment_gate set accepting=false;
 insert into public.pix_sandbox(customer,account) values('cus_test',fixture_id(1));
 insert into leva_private.pix_wallets(id,account) select fixture_id(n),fixture_id(n) from generate_series(3,4) n;
 insert into leva_private.ride_quotes(id,passenger,origin,destination,meters,seconds,fare_cents,fee_cents,commission_cents,tariff_version,expires_at)
 select fixture_id(i),fixture_id(1),'A','B',5100,480,1020,100,31,'sandbox-v1',now()+interval '1 hour' from generate_series(21,24) i;
 do $$begin for i in 21..24 loop
 insert into leva_private.rides(id,quote,passenger,driver,phase)
 values(fixture_id(i+50),fixture_id(i),fixture_id(1),fixture_id(3),'underway');
 update leva_private.rides set phase='completed' where id=fixture_id(i+50);
 end loop;end $$;
 update public.pix_trips set phase='pending',payment='pay_'||replace(ride::text,'-','');
 update public.pix_trips set phase='cancelled',closed_at=now() where ride=fixture_id(74);`);
    async function wallet(n, key = null, cents = null) {
      await pg.exec("begin");
      await pg.query("select fixture_as($1)", [n]);
      await pg.exec("set role authenticated");
      try {
        return (
          await pg.query("select public.natal_pix_wallet(fixture_id($1),$2) result", [key, cents])
        ).rows[0].result;
      } finally {
        await pg.exec("reset role; commit");
      }
    }
    const receive = (n) =>
      pg.query(
        "update public.pix_trips set phase='received',received_at=now() where ride=fixture_id($1)",
        [n],
      );
    const refund = (n) =>
      pg.query(
        "update public.pix_trips set phase='refunded',closed_at=now() where ride=fixture_id($1)",
        [n],
      );
    assert.equal(await wallet(1), null);
    assert.equal((await wallet(3)).available, 0);
    await receive(71);
    await receive(71);
    assert.equal((await wallet(3)).available, 989);
    assert.equal((await wallet(4)).available, 0);
    assert.equal((await wallet(3, 90, 1120)).outcome, "changed");
    await pg.exec("update public.pix_trips set phase='refunding' where ride=fixture_id(71)");
    assert.equal((await wallet(3)).held, 989);
    assert.equal((await wallet(3, 90, 989)).outcome, "changed");
    await refund(71);
    assert.equal((await wallet(3)).available, 0);
    await receive(72);
    assert.equal((await wallet(3, 91, 989)).outcome, "posted");
    assert.equal((await wallet(3, 91, 989)).outcome, "replayed");
    assert.equal((await wallet(3, 92, 989)).outcome, "changed");
    await refund(72);
    const adjusted = await wallet(3);
    assert.equal(adjusted.available, 0);
    assert.equal(adjusted.adjustment, 989);
    assert.equal(adjusted.paid, 989);
    await receive(73);
    assert.equal((await wallet(3)).adjustment, 0);
    assert.equal((await wallet(3)).history.length, 6);
    assert.equal(
      (await pg.query("select count(*)::int as n from leva_private.payment_ledger")).rows[0].n,
      0,
    );
  } finally {
    await pg.close();
  }
});
