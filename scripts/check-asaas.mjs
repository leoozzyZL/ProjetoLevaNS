// Local operator check only. No disk persistence, analytics, or payment calls.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

const name = "Passageiro Teste Leva Nos";
export async function checkSandbox(key, request = fetch, onVerified = () => {}) {
  if (!/^\$aact_hmlg_[!-~]+$/.test(key)) return "wrongKey";
  const url = new URL("https://api-sandbox.asaas.com/v3/customers");
  url.searchParams.set("name", name);
  url.searchParams.set("limit", "2");
  const response = await request(url, {
    headers: { access_token: key, "User-Agent": "LevaNos-Sandbox/1.0" },
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return [401, 403].includes(response.status) ? "denied" : "unavailable";
  const result = await response.json();
  if (result.hasMore || result.data?.length !== 1) return "unmatched";
  const customer = result.data[0];
  if (customer.name !== name || customer.deleted || !/^cus_[a-zA-Z0-9_-]+$/.test(customer.id))
    return "unmatched";
  const verified = () => {
    onVerified(
      customer.id,
      /^\d{11}(?:\d{3})?$/.test(String(customer.cpfCnpj ?? "").replace(/[.\/-]/g, "")),
    );
    return "verified";
  };
  if (customer.notificationDisabled === true) return verified();
  const channels = [
    "emailEnabledForProvider",
    "smsEnabledForProvider",
    "emailEnabledForCustomer",
    "smsEnabledForCustomer",
    "phoneCallEnabledForCustomer",
    "whatsappEnabledForCustomer",
  ];
  try {
    const prefs = await request(
      new URL(url.origin + "/v3/customers/" + customer.id + "/notifications"),
      {
        headers: { access_token: key, "User-Agent": "LevaNos-Sandbox/1.0" },
        redirect: "error",
        signal: AbortSignal.timeout(12000),
      },
    );
    if (!prefs.ok) return "notifications";
    const { data, hasMore, totalCount } = await prefs.json();
    if (
      !Array.isArray(data) ||
      !data.length ||
      hasMore ||
      (totalCount != null && totalCount !== data.length)
    )
      return "notifications";
    if (
      data.some(
        (rule) => rule.enabled === true && channels.some((channel) => rule[channel] === true),
      )
    )
      return "active";
    if (
      data.every(
        (rule) =>
          rule.enabled === false ||
          (rule.enabled === true && channels.every((channel) => rule[channel] === false)),
      )
    )
      return verified();
  } catch {
    /* Authentication succeeded even if the preference lookup failed. */
  }
  return "notifications";
}
const messages = {
  wrongKey: "Use somente a chave de API de teste iniciada por $aact_hmlg_.",
  denied: "O Asaas recusou a chave. Confira a chave de teste e as permissões.",
  unavailable: "Não foi possível consultar o Asaas. Tente novamente.",
  unmatched: "A API respondeu, mas não identificou um único passageiro de teste.",
  active:
    "Conexão confirmada. Há um canal de notificação ativo. Revise os avisos no cadastro de teste.",
  notifications:
    "Conexão confirmada. A consulta não confirmou todos os canais de notificação. Confira o cadastro no painel do Asaas.",
  verified: "Conexão confirmada. Passageiro de teste encontrado com notificações desativadas.",
};
function run() {
  const path = "/" + randomBytes(24).toString("hex");
  const csrf = randomBytes(32).toString("hex");
  let origin,
    busy = false;
  const server = createServer(async (req, res) => {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    });
    if ("http://" + req.headers.host !== origin || req.url !== path)
      return res.end("Página indisponível.");
    let result;
    if (req.method === "POST") {
      if (
        req.headers.origin !== origin ||
        req.headers["content-type"]?.split(";")[0].trim() !== "application/x-www-form-urlencoded" ||
        !(Number(req.headers["content-length"]) <= 2048) ||
        busy
      )
        return res.end("Solicitação recusada.");
      busy = true;
      try {
        let body = "";
        for await (const chunk of req) body += chunk;
        const form = new URLSearchParams(body);
        if (form.get("csrf") !== csrf) return res.end("Formulário expirado.");
        result = await checkSandbox(form.get("key")?.trim() ?? "");
      } catch {
        result = "unavailable";
      } finally {
        busy = false;
      }
      console.log("Asaas Sandbox:", result);
    } else if (req.method !== "GET") return res.end();
    res.end(`<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Leva Nós · Teste local</title>
    <style>body{background:#f2f7fd;color:#092d59;font:17px/1.55 system-ui;margin:5vh auto;max-width:520px;padding:1rem}main{padding:2rem;border-radius:20px;background:white}b{color:#0863b4}h1{font-size:26px}input,button{display:block;width:100%;box-sizing:border-box;padding:14px;border-radius:10px;margin:10px 0;font:inherit}input{border:1px solid #607a95}button{background:#075fa8;color:white;border:none;font-weight:700;cursor:pointer}strong{display:block;background:#eaf5ff;padding:16px;border-radius:10px}</style>
    <main><b>Leva Nós · Asaas Sandbox</b><h1>Verificar conexão de teste</h1>
    ${result ? '<strong role="status">' + messages[result] + "</strong>" : ""}
    <p>Esta página local consulta o passageiro fictício e suas preferências de notificação no Asaas Sandbox. Nenhuma cobrança será criada. A chave não será salva pelo projeto.</p>
    ${result === "verified" ? "<p>Feche esta aba e volte ao chat.</p>" : '<form method="post" autocomplete="off"><input type="hidden" name="csrf" value="' + csrf + '"><label>Chave de API do Sandbox<input name="key" type="password" required autocomplete="off" maxlength="512"></label><button>Verificar conexão</button></form>'}
    </main></html>`);
    if (result === "verified") server.close();
  });
  server.listen(0, "127.0.0.1", () => {
    origin = "http://127.0.0.1:" + server.address().port;
    console.log(origin + path);
  });
  setTimeout(() => server.close(), 20 * 60 * 1000).unref();
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
