import { loadEnv } from "vite";
const env = loadEnv("production", process.cwd(), "VITE_");
const fail = (msg) => {
  throw new Error(msg);
};
for (const [name, value] of Object.entries(env)) {
  if (/SECRET|SERVICE_ROLE|PASSWORD|PRIVATE_KEY/i.test(name) || value.startsWith("sb_secret_"))
    fail("Uma credencial privada não pode ser incluída no navegador.");
}
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
if (url || key) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.origin !== url.replace(/\/$/, ""))
    fail("Use a origem HTTPS do projeto Supabase.");
  if (!key?.startsWith("sb_publishable_")) {
    const payload = key?.split(".")[1];
    if (!payload || JSON.parse(Buffer.from(payload, "base64url").toString()).role !== "anon")
      fail("Use a chave pública do Supabase.");
  }
}
if (
  env.VITE_WAITLIST_ENABLED === "true" &&
  (!key ||
    !env.VITE_OPERATOR_NAME?.trim() ||
    !/^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(env.VITE_PRIVACY_EMAIL?.trim() || ""))
)
  fail("Defina o Supabase, o responsável e o contato antes de habilitar inscrições.");
