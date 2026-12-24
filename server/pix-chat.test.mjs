import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openLedger } from "./pix-drill.mjs";

test("ride chat isolates participants, retries and archives closed conversations", async () => {
  const db = await openLedger();
  try {
    await db.exec(`insert into public.pix_sandbox(customer,account) values('cus_demo',fixture_id(1));
 insert into leva_private.pix_wallets(id,account) values(fixture_id(3),fixture_id(3)),(fixture_id(4),fixture_id(4));`);
    async function as(n, sql, args = []) {
      await db.exec("begin");
      try {
        await db.query("select fixture_as($1)", [n]);
        await db.exec("set local role authenticated");
        const rows = (await db.query(sql, args)).rows;
        await db.exec("commit");
        return rows;
      } catch (e) {
        await db.exec("rollback");
        throw e;
      }
    }
    const run = async (n, cmd, id = null, route = null) =>
      (await as(n, "select public.natal_pix_journey($1,$2,$3) as j", [cmd, id, route]))[0].j;
    const start = async () => {
      await run(3, "online", null, "campus");
      return (await run(1, "request", randomUUID(), "campus")).trip.id;
    };
    const ride = await start();
    const send = async (n, text, nonce = randomUUID()) =>
      (await as(n, "select public.natal_pix_chat($1,$2,$3) as m", [ride, nonce, text]))[0].m;
    const read = (n) => as(n, "select * from public.pix_chat where ride=$1 order by seq", [ride]);
    const history = async (n) => (await as(n, "select public.natal_pix_chat() as h"))[0].h;
    await assert.rejects(send(1, "Oi"), /closed/);
    await run(3, "accept", ride);
    await assert.rejects(send(4, "Oi"), /unavailable/);
    await assert.rejects(send(1, "123 456"), /invalid chat text/);
    await assert.rejects(send(1, "  "), /invalid chat text/);
    await assert.rejects(send(1, "a".repeat(401)), /invalid chat text/);
    const token = randomUUID();
    const msg = await send(1, "  Estou aqui! ", token);
    assert.equal(msg.sender, "passenger");
    assert.deepEqual(await send(1, "Estou aqui!", token), msg);
    await assert.rejects(send(1, "outra", token), /conflicting/);
    assert.equal((await send(3, "A caminho")).sender, "driver");
    assert.equal((await read(1)).length, 2);
    assert.equal((await read(3))[0].body, "Estou aqui!");
    assert.deepEqual(await read(4), []);
    await assert.rejects(as(3, "delete from public.pix_chat"), /permission denied/);
    await assert.rejects(as(1, "insert into public.pix_chat default values"), /permission denied/);
    for (let i = 0; i < 14; i++) await send(1, "Teste");
    await assert.rejects(send(1, "Limite"), /message limit/);
    await run(1, "cancel", ride);
    await assert.rejects(send(3, "Depois"), /closed/);
    assert.deepEqual(await send(1, "Estou aqui!", token), msg);
    const other = await start();
    assert.equal((await history(1))[0].id, ride);
    assert.equal((await history(3))[0].role, "driver");
    assert.deepEqual(await history(4), []);
    assert.equal((await read(3)).length, 16);
    assert.deepEqual(await as(1, "select * from public.pix_chat where ride=$1", [other]), []);
    assert.equal(
      (await db.query("select has_table_privilege('anon','public.pix_chat','select') as allowed"))
        .rows[0].allowed,
      false,
    );
  } finally {
    await db.close();
  }
});
