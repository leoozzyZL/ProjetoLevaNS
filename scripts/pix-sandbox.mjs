import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { openLedger, runDrill } from "../server/pix-drill.mjs";

process.umask(0o077);
const folder = join(homedir(), ".local", "state", "leva-nos", "pix-sandbox");
await mkdir(folder, { recursive: true, mode: 0o700 });
const pg = await openLedger(folder);
const path = "/" + randomBytes(24).toString("hex");
const csrf = randomBytes(32).toString("hex");
let origin,
  busy = false,
  report = null;

const labels = {
  document:
    "Falta CPF ou CNPJ de teste no cadastro do passageiro no Sandbox. Corrija o cadastro antes de continuar. Nenhuma cobrança solicitada.",
  review:
    "A consulta não identificou uma única cobrança. Emissão bloqueada. Confira o histórico do Asaas.",
  qrError: "Não foi possível validar o QR Code. Consulte a cobrança existente no Sandbox.",
  wrongKey: "Use a chave de API do Sandbox, iniciada por $aact_hmlg_.",
  denied: "A API recusou o acesso. Confira a chave de teste.",
  unavailable: "Não foi possível consultar o cliente.",
  unmatched: "O cliente de teste não foi identificado de forma única.",
  active: "Existem notificações ativas. Teste interrompido antes da cobrança.",
  notifications: "Não foi possível verificar as notificações. Nenhuma emissão solicitada.",
  error: "Teste interrompido. Volte ao chat para conferirmos a etapa. Não crie outra cobrança.",
  pending: "QR Code gerado. O Asaas ainda não confirmou o recebimento. Volte ao chat.",
  confirmed: "Pagamento fictício confirmado. A segunda consulta não duplicou o crédito.",
};
function html() {
  const final = report?.state === "confirmed";
  const qr = report?.qr;
  return `<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Leva Nós · Testar Pix</title>
  <style>body{font:16px/1.5 system-ui;color:#092d59;background:#edf6ff;margin:4vh auto;max-width:510px;padding:16px}
  main{background:white;padding:clamp(18px,5vw,34px);border-radius:22px}b{color:#0064b8}h1{font-size:26px;margin:.5em 0}
  label,button{font-weight:600}input,button{font:inherit;box-sizing:border-box;width:100%;padding:14px;border-radius:12px;margin:8px 0;border:1px solid #5f7893}
  button{background:#0064b8;color:white;font-weight:700;cursor:pointer}strong{display:block;padding:16px;border-radius:10px;background:#e6f3ff}img{display:block;margin:auto;width:min(100%,240px)}
  textarea{width:100%;height:90px}small{display:block;margin-top:12px}</style>
  <main><b>Leva Nós · Asaas Sandbox</b><h1>Pix de teste · R$ 13,34</h1>
  ${report ? '<strong role="status">' + labels[report.state] + "</strong>" : ""}
  ${qr ? '<p>QR Code de teste. Não use o aplicativo do seu banco.</p><img alt="QR Code Pix fictício" src="data:image/png;base64,' + qr.encodedImage + '"><details><summary>Pix Copia e Cola de teste</summary><textarea readonly aria-label="Código de teste">' + qr.payload.replaceAll("&", "&amp;").replaceAll("<", "&lt;") + "</textarea></details>" : ""}
  ${
    final
      ? "<p>Motorista <b>R$ 11,89</b> · Plataforma <b>R$ 1,45</b></p><p>Um lançamento no banco de teste. Nenhum dinheiro movimentado.</p>"
      : '<p>O servidor local vai consultar o passageiro fictício, gerar o QR Code e simular a confirmação no Asaas Sandbox. Nenhum valor real será transferido.</p><form method="post" autocomplete="off"><input type="hidden" name="csrf" value="' +
        csrf +
        '"><label>Chave de API do Sandbox<input name="key" type="password" maxlength="512" required autocomplete="off"></label><button>Testar Pix fictício</button></form><small>A chave fica em memória durante a operação. Aguarde o resultado sem atualizar a página.</small>'
  }
  </main></html>`;
}
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  if ("http://" + req.headers.host !== origin || req.url !== path) {
    res.writeHead(404);
    return res.end();
  }
  if (req.method === "GET") return res.end(html());
  if (
    req.method !== "POST" ||
    req.headers.origin !== origin ||
    req.headers["content-type"]?.split(";")[0] !== "application/x-www-form-urlencoded" ||
    !(Number(req.headers["content-length"]) <= 2048) ||
    busy ||
    report?.state === "confirmed"
  ) {
    res.writeHead(403);
    return res.end("Solicitação recusada.");
  }
  busy = true;
  try {
    let body = "";
    for await (const chunk of req) body += chunk;
    const form = new URLSearchParams(body);
    if (form.get("csrf") !== csrf) {
      res.writeHead(403);
      return res.end("Formulário expirado.");
    }
    report = await runDrill(pg, form.get("key")?.trim() ?? "", fetch, (step) =>
      console.log("Pix:", step),
    );
  } catch (error) {
    report = {
      state:
        error.message === "Review existing reservation"
          ? "review"
          : ["Invalid QR", "Missing Pix payload"].includes(error.message)
            ? "qrError"
            : "error",
    };
    console.log(
      /^Sandbox HTTP [0-9]{3}$/.test(error.message)
        ? error.message
        : "Falha sem detalhes sensíveis",
    );
  } finally {
    busy = false;
  }
  console.log("Pix:", report.state, report.entry ?? "");
  res.writeHead(303, { Location: path });
  res.end();
});
server.listen(0, "127.0.0.1", () => {
  origin = "http://127.0.0.1:" + server.address().port;
  console.log(origin + path);
});
setTimeout(() => server.close(() => pg.close()), 30 * 60 * 1000).unref();
