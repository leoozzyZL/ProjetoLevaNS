// Public builds may run without accounts. Never inherit the academic backend.
export async function checkLaunch(env, request = fetch) {
  const url = env.VITE_LAUNCH_SUPABASE_URL?.trim();
  const key = env.VITE_LAUNCH_SUPABASE_PUBLISHABLE_KEY?.trim();
  const enabled = env.VITE_WAITLIST_ENABLED === "true";
  if (!url && !key && !enabled) return;
  if (
    !url ||
    !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key || "")
  ) {
    throw new Error("Configure a URL HTTPS do projeto público e sua chave publishable.");
  }
  const origin = new URL(url).origin;
  if (env.VITE_SUPABASE_URL && origin === new URL(env.VITE_SUPABASE_URL).origin)
    throw new Error("Separe a demonstração e o pré-lançamento em projetos diferentes.");
  if (
    !env.VITE_OPERATOR_NAME?.trim() ||
    !/^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(env.VITE_PRIVACY_EMAIL?.trim() || "")
  )
    throw new Error("Defina o responsável e o contato de privacidade.");
  const response = await request(origin + "/rest/v1/rpc/natal_launch_status", {
    headers: { apikey: key },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  const status = response.ok ? await response.json() : null;
  if (status !== "open" && status !== "paused")
    throw new Error("Banco de pré-lançamento não confirmado. Verifique a migração e o projeto.");
  if (enabled && status !== "open")
    throw new Error("A lista está pausada no servidor. Mantenha as inscrições desativadas.");
}
