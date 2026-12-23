import { timingSafeEqual } from "node:crypto";
const api = "https://api-sandbox.asaas.com/v3/";
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (data, status = 200) => Response.json(data, { headers, status });
const validId = (id) => typeof id === "string" && /^pay_[a-zA-Z0-9_-]{1,80}$/.test(id);
const uuid = (id) =>
  typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);
function verify(p, row, allowDeleted = false) {
  if (
    !validId(p.id) ||
    (row.payment && row.payment !== p.id) ||
    p.customer !== row.customer ||
    p.billingType !== "PIX" ||
    p.externalReference !== row.reference ||
    !Number.isSafeInteger(row.total) ||
    row.total < 500 ||
    p.value !== row.total / 100 ||
    (!allowDeleted && p.deleted)
  )
    throw Error("mismatch");
}

export function handler(env, request = fetch) {
  const key = env.ASAAS_SANDBOX_KEY,
    token = env.ASAAS_WEBHOOK_TOKEN;
  const root = env.SUPABASE_URL,
    service = env.SUPABASE_SERVICE_ROLE_KEY;
  async function call(url, headers, body, method = body ? "POST" : "GET") {
    const res = await request(url, {
      method,
      headers: { ...headers, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw Error("unavailable");
    return res.json();
  }
  const asaas = (path, body, method) =>
    call(api + path, { access_token: key, "User-Agent": "LevaNos-Sandbox/1.0" }, body, method);
  async function db(filter, patch, list = false) {
    const rows = await call(
      root + "/rest/v1/pix_trips?limit=100" + filter,
      { apikey: service, Authorization: "Bearer " + service, Prefer: "return=representation" },
      patch,
      patch ? "PATCH" : "GET",
    );
    if (!Array.isArray(rows) || (!list && rows.length > 1)) throw Error("invalid result");
    return list ? rows : rows[0];
  }
  const now = () => new Date().toISOString();
  const trip = (r) => "&ride=eq." + r.ride;
  const change = (r, from, phase, extra = {}) =>
    db(trip(r) + "&phase=in.(" + from + ")", { phase, ...extra });
  async function reconcile(row, id) {
    const p = await asaas("payments/" + id);
    verify(p, row, true);
    if (p.id !== id) throw Error("wrong charge");
    if (p.status === "REFUNDED" && !p.deleted && row.received_at)
      return change(row, "received,refunding", "refunded", { closed_at: now() });
    if (p.deleted === true && ["PENDING", "OVERDUE"].includes(p.status))
      return change(row, "pending,cancelling", "cancelled", { closed_at: now() });
    if (!p.deleted && p.status === "RECEIVED" && !row.received_at)
      return change(row, "issuing,pending,cancelling", "received", {
        payment: id,
        received_at: now(),
      });
    return null;
  }
  return async (req) => {
    if (req.method === "OPTIONS") return new Response(null, { headers });
    if (req.method !== "POST") return reply({}, 405);
    const hook = new URL(req.url).pathname.endsWith("/webhook");
    try {
      const configured = key?.startsWith("$aact_hmlg_") && token?.length >= 32 && key !== token;
      if (hook) {
        const given = new TextEncoder().encode(req.headers.get("asaas-access-token") || "");
        const expected = new TextEncoder().encode(token || "");
        if (!configured || given.length !== expected.length || !timingSafeEqual(given, expected))
          return reply({}, 401);
        if (Number(req.headers.get("content-length")) > 65536) return reply({}, 413);
        const event = await req.json();
        const p = event.payment;
        if (
          !["PAYMENT_RECEIVED", "PAYMENT_REFUNDED", "PAYMENT_DELETED"].includes(event.event) ||
          !uuid(p?.externalReference)
        )
          return reply({});
        if (!validId(p.id)) return reply({}, 400);
        const row = await db("&reference=eq." + p.externalReference);
        if (
          !row ||
          row.phase === "ready" ||
          row.closed_at ||
          (event.event === "PAYMENT_RECEIVED" && row.received_at)
        )
          return reply({});
        const updated = await reconcile(row, p.id);
        if (!updated) {
          const latest = await db(trip(row));
          if (
            !latest ||
            latest.payment !== p.id ||
            (!latest.closed_at && !(event.event === "PAYMENT_RECEIVED" && latest.received_at))
          )
            throw Error("unconfirmed");
        }
        return reply({});
      }
      const auth = req.headers.get("authorization");
      if (!auth?.startsWith("Bearer ")) return reply({}, 401);
      let user;
      try {
        user = await call(root + "/auth/v1/user", {
          apikey: env.SUPABASE_ANON_KEY,
          Authorization: auth,
        });
      } catch {
        return reply({}, 401);
      }
      if (!user.email_confirmed_at || !user.id) return reply({}, 403);
      const { action, ride } = await req.json();
      if (!uuid(user.id)) return reply({}, 403);
      const owner = "&account=eq." + user.id;
      if (action === "list") {
        const trips = await db(
          owner + "&select=ride,label,fare,fee,total,phase&order=created_at.desc,ride",
          undefined,
          true,
        );
        return reply({ trips });
      }
      if (!uuid(ride)) return reply({}, 400);
      let row = await db(owner + "&ride=eq." + ride);
      if (!row || row.account !== user.id || row.ride !== ride) return reply({ phase: "hidden" });
      const status = async () => reply({ phase: (await db(owner + trip(row)))?.phase ?? "hidden" });
      if (row.closed_at || row.ride === row.reference) return reply({ phase: row.phase });
      if (!configured) return reply({ phase: "setup" });
      if (action === "status") {
        if (["cancelling", "refunding"].includes(row.phase)) {
          await reconcile(row, row.payment);
          return status();
        }
        return reply({ phase: row.phase });
      }
      if (["cancel", "refund", "simulate"].includes(action)) {
        const refund = action === "refund";
        if (row.phase !== (refund ? "received" : "pending") || !validId(row.payment))
          return reply({ phase: row.phase });
        const path = "payments/" + row.payment;
        const current = await asaas(path);
        verify(current, row);
        if (current.status !== (refund ? "RECEIVED" : "PENDING")) {
          await reconcile(row, row.payment);
          return status();
        }
        if (action === "simulate") {
          // Test-only provider action. Only the verified webhook confirms this payment.
          await asaas("sandbox/payment/" + row.payment + "/confirm", {});
          return status();
        }
        if (!(await change(row, row.phase, refund ? "refunding" : "cancelling"))) return status();
        if (refund) {
          await asaas(path + "/refund", { value: row.total / 100 });
        } else {
          const removed = await asaas(path, undefined, "DELETE");
          if (removed.id === row.payment && removed.deleted === true) {
            await change(row, "cancelling", "cancelled", { closed_at: now() });
            return status();
          }
        }
        await reconcile(row, row.payment);
        return status();
      }
      if (action !== "qr" || !["ready", "issuing", "pending"].includes(row.phase))
        return reply({ phase: row.phase });
      if (row.phase === "ready") {
        const customer = await asaas("customers/" + row.customer);
        if (
          customer.id !== row.customer ||
          customer.deleted ||
          !customer.cpfCnpj ||
          customer.name !== "Passageiro Teste Leva Nos"
        )
          return reply({ phase: "setup" });
        if (customer.notificationDisabled !== true) {
          const prefs = await asaas("customers/" + row.customer + "/notifications");
          if (
            !prefs.data?.length ||
            prefs.hasMore ||
            prefs.totalCount !== prefs.data.length ||
            !prefs.data.every(
              (r) =>
                r.enabled === false ||
                (r.enabled === true &&
                  [
                    "emailEnabledForProvider",
                    "smsEnabledForProvider",
                    "emailEnabledForCustomer",
                    "smsEnabledForCustomer",
                    "phoneCallEnabledForCustomer",
                    "whatsappEnabledForCustomer",
                  ].every((k) => r[k] === false)),
            )
          )
            return reply({ phase: "setup" });
        }
        const claimed = await db(
          "&account=eq." + user.id + "&reference=eq." + row.reference + "&phase=eq.ready",
          { phase: "issuing" },
        );
        if (!claimed) return reply({ phase: "issuing" });
        const payment = await asaas("payments", {
          billingType: "PIX",
          customer: row.customer,
          value: row.total / 100,
          externalReference: row.reference,
          dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
        });
        verify(payment, row);
        row = await db("&phase=eq.issuing&reference=eq." + row.reference, {
          phase: "pending",
          payment: payment.id,
        });
        if (!row) return reply({ phase: "issuing" });
      } else if (row.phase === "issuing") {
        const result = await asaas("payments?limit=2&externalReference=" + row.reference);
        if (result.data?.length !== 1 || result.hasMore) return reply({ phase: "issuing" });
        verify(result.data[0], row);
        row = await db("&phase=eq.issuing&reference=eq." + row.reference, {
          phase: "pending",
          payment: result.data[0].id,
        });
        if (!row) return reply({ phase: "issuing" });
      }
      if (!validId(row.payment)) throw Error("missing");
      const qr = await asaas("payments/" + row.payment + "/pixQrCode");
      if (
        typeof qr.payload !== "string" ||
        !qr.payload.startsWith("000201") ||
        qr.payload.length > 2048 ||
        typeof qr.encodedImage !== "string" ||
        qr.encodedImage.length > 500000 ||
        !/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(qr.encodedImage)
      )
        throw Error("invalid QR");
      return reply({ phase: "pending", payload: qr.payload, image: qr.encodedImage });
    } catch {
      return reply({ error: "unavailable" }, 503);
    }
  };
}
