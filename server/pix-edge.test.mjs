import test from "node:test";
import assert from "node:assert/strict";
import { handler } from "../supabase/functions/pix-sandbox/handler.mjs";
import { openLedger } from "./pix-drill.mjs";

test("single invitation with public registration paused, no client table access", async () => {
  const pg = await openLedger();
  try {
    await pg.exec(`alter table auth.users add column email text, add column invited_at timestamptz;
 insert into public.pix_sandbox(customer) values ('cus_test');
 insert into leva_private.pix_invitation(recipient,expires) values('a@example.org',now()+interval '1 hour');`);
    const create = (n, email, when) =>
      pg.exec(
        `insert into auth.users(id,email,invited_at) values(fixture_id(${n}),'${email}',${when})`,
      );
    await assert.rejects(create(81, "a@example.org", "null"), /paused/);
    await assert.rejects(create(82, "b@example.org", "now()"), /paused/);
    await create(83, "a@example.org", "now()");
    await pg.exec(
      "insert into leva_private.pix_invitation(recipient,expires,driver) values('driver@example.org',now()+interval '1 hour',true)",
    );
    await assert.rejects(create(85, "driver@example.org", "null"), /paused/);
    await create(86, "driver@example.org", "now()");
    assert.equal(
      (await pg.query("select account=fixture_id(86) as bound from leva_private.pix_wallets"))
        .rows[0].bound,
      true,
    );
    await assert.rejects(create(84, "a@example.org", "now()"), /paused/);
    assert.deepEqual(
      (
        await pg.query(
          `select account=fixture_id(83) as bound,has_table_privilege('anon','public.pix_sandbox','select') as anon,has_table_privilege('authenticated','public.pix_sandbox','select') as client from public.pix_sandbox`,
        )
      ).rows,
      [{ bound: true, anon: false, client: false }],
    );
  } finally {
    await pg.close();
  }
});

test("Pix checkout checks ownership, lost response, webhook authentication, amount and replay", async () => {
  const env = {
    SUPABASE_URL: "https://example.test",
    ASAAS_SANDBOX_KEY: "$aact_hmlg_fixture",
    ASAAS_WEBHOOK_TOKEN: "x".repeat(40),
  };
  const ride = crypto.randomUUID(),
    account = crypto.randomUUID();
  const row = {
    ride,
    total: 1560,
    phase: "ready",
    customer: "cus_test",
    account,
    reference: crypto.randomUUID(),
  };
  let posted = 0,
    received = 0,
    owner = crypto.randomUUID(),
    payment;
  const send = handler(env, async (url, opts) => {
    const { pathname, searchParams } = new URL(url);
    const json = (data) => Response.json(data);
    if (pathname === "/auth/v1/user") return json({ id: owner, email_confirmed_at: "today" });
    if (pathname === "/rest/v1/pix_trips") {
      if (opts.method === "PATCH") {
        const phase = searchParams.get("phase");
        if (
          phase.startsWith("in.")
            ? !phase.slice(4, -1).split(",").includes(row.phase)
            : phase !== "eq." + row.phase
        )
          return json([]);
        Object.assign(row, JSON.parse(opts.body));
        if (row.phase === "received") received++;
      }
      return json([row]);
    }
    assert.equal(new URL(url).origin, "https://api-sandbox.asaas.com");
    if (pathname.includes("customers"))
      return json({
        id: row.customer,
        cpfCnpj: "fixture",
        name: "Passageiro Teste Leva Nos",
        notificationDisabled: true,
      });
    if (pathname === "/v3/payments" && opts.method === "POST") {
      posted++;
      assert.equal(JSON.parse(opts.body).value, 15.6);
      payment = { ...JSON.parse(opts.body), id: "pay_test", status: "PENDING" };
      throw Error("lost response");
    }
    if (pathname === "/v3/payments") return json({ data: [payment], hasMore: false });
    if (pathname.endsWith("pixQrCode"))
      return json({ payload: "000201example", encodedImage: "iVBORw0KGgoAAA==" });
    if (pathname.endsWith("/refund")) {
      assert.equal(JSON.parse(opts.body).value, 15.6);
      payment.status = "REFUNDED";
    }
    if (opts.method === "DELETE") payment.deleted = true;
    return json(payment);
  });
  const call = (action, token) =>
    send(
      new Request("https://local.test/pix-sandbox" + (token ? "/webhook" : ""), {
        method: "POST",
        headers: token ? { "asaas-access-token": token } : { authorization: "Bearer fake" },
        body: JSON.stringify(
          token ? { event: "PAYMENT_RECEIVED", payment } : { action, ride, total: 1 },
        ),
      }),
    );
  const hook = () => call(null, env.ASAAS_WEBHOOK_TOKEN);
  assert.equal((await (await call("qr")).json()).phase, "hidden");
  owner = account;
  await Promise.all([call("qr"), call("qr")]);
  assert.equal((await (await call("qr")).json()).payload, "000201example");
  assert.equal(posted, 1);
  assert.equal((await call(null, "wrong")).status, 401);
  assert.equal((await hook()).status, 503);
  payment.status = "RECEIVED";
  payment.value = 1;
  assert.equal((await hook()).status, 503);
  assert.equal(received, 0);
  payment.value = 15.6;
  row.phase = "issuing";
  row.payment = null;
  for (const r of await Promise.all([hook(), hook(), hook()])) assert.equal(r.status, 200);
  assert.equal(received, 1);
  assert.deepEqual(await (await call("status")).json(), { phase: "received" });
  assert.equal((await hook()).status, 200);
  assert.equal(received, 1);
  assert.equal((await (await call("refund")).json()).phase, "refunded");
  assert.equal((await (await call("refund")).json()).phase, "refunded");
  assert.equal((await hook()).status, 200);
  assert.equal(row.phase, "refunded");
  Object.assign(row, { phase: "pending", received_at: null, closed_at: null });
  payment.status = "PENDING";
  assert.equal((await (await call("cancel")).json()).phase, "cancelled");
  assert.equal((await (await call("qr")).json()).phase, "cancelled");
  assert.equal(posted, 1);
});
test("completed Sandbox bill carries server quote while commercial gate remains closed", async () => {
  const pg = await openLedger();
  try {
    await pg.exec(`update leva_private.payment_gate set accepting=false;
 insert into public.pix_sandbox(customer,account) values('cus_test',fixture_id(1));
 insert into leva_private.ride_quotes(id,passenger,origin,destination,meters,seconds,fare_cents,fee_cents,commission_cents,tariff_version,expires_at)
 values(fixture_id(29),fixture_id(1),'A','B',5100,480,1020,100,31,'sandbox-v1',now()+interval '1 hour');
 insert into leva_private.rides(id,quote,passenger,driver,phase)
 values(fixture_id(71),fixture_id(29),fixture_id(1),fixture_id(3),'underway');
 update leva_private.rides set phase='completed' where id=fixture_id(71);`);
    assert.deepEqual((await pg.query("select total,fare,fee from public.pix_trips")).rows, [
      { total: 1120, fare: 1020, fee: 100 },
    ]);
  } finally {
    await pg.close();
  }
});
