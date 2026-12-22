// Server only. No browser imports, production host selection or automatic retries.
import { randomUUID } from "node:crypto";

async function call(fetcher, url, credentials, payload) {
  const response = await fetcher(url, {
    method: payload ? "POST" : "GET",
    headers: {
      ...credentials,
      "Content-Type": "application/json",
      "User-Agent": "LevaNos-Sandbox/1.0",
    },
    body: payload ? JSON.stringify(payload) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("Sandbox HTTP " + response.status);
  return response.json();
}

// Generate a synthetic case, never transmit an account identifier or media.
// Live applications reject sandbox_scenario. No result here grants permission to drive.
export async function testIdentity({ apiKey, workflow, scenario }, fetcher = fetch) {
  if (!apiKey || !workflow || !["approve", "decline_document_expired"].includes(scenario))
    throw new Error("Invalid identity test");
  const result = await call(
    fetcher,
    "https://verification.didit.me/v3/session/",
    { "x-api-key": apiKey },
    { workflow_id: workflow, vendor_data: randomUUID(), sandbox_scenario: scenario },
  );
  if (!result.session_id) throw new Error("Missing sandbox session");
  return { session: result.session_id, scenario };
}

const provider = "asaas_sandbox";
const host = "https://api-sandbox.asaas.com/v3/payments";
const idPattern = /^pay_[a-zA-Z0-9_-]+$/;
function verify(payment, ref, customer, id) {
  if (
    typeof payment.id !== "string" ||
    !idPattern.test(payment.id) ||
    payment.id !== id ||
    payment.externalReference !== ref.key ||
    payment.customer !== customer ||
    payment.billingType !== "PIX" ||
    payment.value !== ref.amount_cents / 100
  )
    throw new Error("Payment mismatch");
}

// db.reserve must return only AFTER the reservation transaction commits.
// db.record calls record_payment in a separate transaction on the test database.
export function sandboxPix({ apiKey, customer, db }, fetcher = fetch) {
  if (!apiKey || !/^cus_[a-zA-Z0-9_-]+$/.test(customer) || !db)
    throw new Error("Missing sandbox configuration");
  const headers = { access_token: apiKey };
  async function reserve(ride) {
    const ref = await db.reserve(ride, provider);
    if (
      !ref.key ||
      ref.currency !== "BRL" ||
      !Number.isSafeInteger(ref.amount_cents) ||
      ref.amount_cents <= 0
    )
      throw new Error("Invalid reservation");
    return ref;
  }
  async function qrFor(payment, ref) {
    verify(payment, ref, customer, payment.id);
    const qr = await call(fetcher, host + "/" + payment.id + "/pixQrCode", headers);
    if (typeof qr.payload !== "string" || !qr.payload) throw new Error("Missing Pix payload");
    return {
      id: payment.id,
      payload: qr.payload,
      encodedImage: qr.encodedImage,
      status: payment.status,
    };
  }
  async function issue(ref) {
    const payment = await call(fetcher, host, headers, {
      billingType: "PIX",
      customer,
      value: ref.amount_cents / 100,
      externalReference: ref.key,
      dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    });
    return qrFor(payment, ref);
  }
  return {
    async create(ride) {
      const ref = await reserve(ride);
      if (ref.dispatch !== true) return { status: "reconcile" };
      return issue(ref);
    },
    async recover(ride, claimRejected) {
      const ref = await db.lookup(ride, provider);
      const url = new URL(host);
      url.searchParams.set("externalReference", ref.key);
      url.searchParams.set("limit", "2");
      const found = await call(fetcher, url.href, headers);
      if (
        claimRejected &&
        found.hasMore === false &&
        found.totalCount === 0 &&
        Array.isArray(found.data) &&
        found.data.length === 0 &&
        ref.key &&
        ref.currency === "BRL" &&
        ref.amount_cents === 1334 &&
        (await claimRejected(ref.key))
      )
        return issue(ref);
      if (found.hasMore || found.data?.length !== 1) throw new Error("Review existing reservation");
      return qrFor(found.data[0], ref);
    },
    async simulateReceipt(ride, id) {
      if (!idPattern.test(id)) throw new Error("Invalid payment ID");
      const ref = await db.lookup(ride, provider);
      const current = await call(fetcher, host + "/" + id, headers);
      verify(current, ref, customer, id);
      if (current.status === "RECEIVED") return;
      if (current.deleted || current.status !== "PENDING") throw new Error("Unexpected status");
      await call(
        fetcher,
        "https://api-sandbox.asaas.com/v3/sandbox/payment/" + id + "/confirm",
        headers,
        {},
      );
    },
    async reconcile(ride, id) {
      if (typeof id !== "string" || !idPattern.test(id)) throw new Error("Invalid payment ID");
      // A read must never claim a dispatch slot. Also works with issuance paused.
      const ref = await db.lookup(ride, provider);
      if (
        !ref?.key ||
        ref.currency !== "BRL" ||
        !Number.isSafeInteger(ref.amount_cents) ||
        ref.amount_cents <= 0
      )
        throw new Error("Unknown reservation");
      const payment = await call(fetcher, host + "/" + id, headers);
      verify(payment, ref, customer, id);
      if (payment.deleted || payment.status !== "RECEIVED") return { status: "review" };
      const posted = await db.record(
        ref.key,
        provider,
        "received:" + id,
        id,
        "capture",
        ref.amount_cents,
        "BRL",
      );
      return { status: "received", posted };
    },
  };
}

// Pass a dedicated, disposable pg Pool. Each pool.query commits before dispatch.
// Never pass a client holding an open transaction or a production connection.
export function sandboxStore(pool) {
  async function scalar(sql, args) {
    const { rows } = await pool.query(sql, args);
    if (rows.length !== 1) throw new Error("Missing payment record");
    return rows[0].value;
  }
  return {
    reserve: (ride, provider) =>
      scalar("select leva_private.reserve_charge($1,$2) as value", [ride, provider]),
    lookup: (ride, provider) =>
      scalar(
        `select jsonb_build_object('key',i.token,'amount_cents',b.total,'currency','BRL') as value
      from leva_private.charge_intents i join leva_private.ride_bills b using(ride)
      where i.ride=$1 and i.provider=$2`,
        [ride, provider],
      ),
    record: (...args) =>
      scalar("select leva_private.record_payment($1,$2,$3,$4,$5,$6,$7) as value", args),
  };
}
