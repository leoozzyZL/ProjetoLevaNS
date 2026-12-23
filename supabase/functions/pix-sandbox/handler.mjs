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
function verify(p, row) {
  if (
    !validId(p.id) ||
    (row.payment && row.payment !== p.id) ||
    p.customer !== row.customer ||
    p.billingType !== "PIX" ||
    p.externalReference !== row.reference ||
    p.value !== 13.34 ||
    p.deleted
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
  const asaas = (path, body) =>
    call(api + path, { access_token: key, "User-Agent": "LevaNos-Sandbox/1.0" }, body);
  async function db(filter, patch) {
    const rows = await call(
      root + "/rest/v1/pix_sandbox?singleton=eq.true" + filter,
      { apikey: service, Authorization: "Bearer " + service, Prefer: "return=representation" },
      patch,
      patch ? "PATCH" : "GET",
    );
    if (!Array.isArray(rows) || rows.length > 1) throw Error("invalid result");
    return rows[0];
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
        if (event.event !== "PAYMENT_RECEIVED") return reply({});
        const p = event.payment;
        if (!validId(p?.id)) return reply({}, 400);
        const row = await db("");
        if (
          !row ||
          row.reference !== p.externalReference ||
          row.phase === "received" ||
          row.phase === "ready"
        )
          return reply({});
        const current = await asaas("payments/" + p.id);
        verify(current, row);
        if (current.id !== p.id || current.status !== "RECEIVED") throw Error("unconfirmed");
        // Conditional transition doubles as a unique receipt, including concurrent retries.
        const done = await db(
          "&reference=eq." +
            row.reference +
            "&phase=in.(issuing,pending)&or=(payment.is.null,payment.eq." +
            p.id +
            ")",
          { phase: "received", payment: p.id, received_at: new Date().toISOString() },
        );
        if (!done && (await db(""))?.payment !== p.id) throw Error("receipt conflict");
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
      let row = await db("");
      if (!row || row.account !== user.id) return reply({ phase: "hidden" });
      if (!configured) return reply({ phase: "setup" });
      const { action } = await req.json();
      if (action === "status" || row.phase === "received") return reply({ phase: row.phase });
      if (action !== "qr") return reply({}, 400);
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
          value: 13.34,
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
