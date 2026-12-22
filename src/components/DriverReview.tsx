import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

type Item = { id: string; name: string | null; submitted: string };
const labels = {
  new: "Você pode solicitar a análise do seu pré-cadastro. Não envie documentos nesta etapa.",
  pending: "Solicitação recebida. Aguarde a avaliação da equipe.",
  advance:
    "Pré-cadastro aprovado para a próxima etapa. A verificação dos documentos ainda está pendente.",
  decline:
    "O pré-cadastro não avançou. Para solicitar revisão, use o contato de privacidade abaixo.",
};
const checks = {
  valid: "Identidade, CNH e veículo com verificação válida. A operação comercial continua fechada.",
  revoked: "Verificação revogada. Entre em contato com a equipe antes de dirigir.",
  expired: "Verificação vencida. Solicite uma nova análise à equipe.",
  pending: labels.advance,
};
type View =
  | { mode: "none" }
  | { mode: "driver"; status: keyof typeof labels; verification?: keyof typeof checks }
  | { mode: "review"; items: Item[] }
  | { mode: "setup" }
  | { mode: "challenge"; factor: string };
type Decision = { id: string; choice: "advance" | "decline" };
const buttonLabel = { advance: "Avançar para documentos", decline: "Não avançar" };

export default function DriverReview({ enabled }: { enabled: boolean }) {
  const [state, setState] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [decision, setDecision] = useState<Decision | null>(null);
  const [pair, setPair] = useState<{ factor: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [verified, setVerified] = useState(false);

  async function sync(action = "status", application?: string, signal?: AbortSignal) {
    if (!supabase) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const req = supabase.rpc("natal_review", { action, application: application ?? null });
      const { data, error } = await (signal ? req.abortSignal(signal) : req);
      if (signal?.aborted) return;
      if (error?.code === "PT429") {
        setDecision(null);
        setError("Limite de análises atingido. Aguarde um minuto e atualize a fila.");
        return;
      }
      if (error || !data) throw error;
      setDecision(null);
      setState(data);
      if (action === "advance" || action === "decline")
        setMessage("Decisão registrada. A fila foi atualizada.");
    } catch {
      if (!signal?.aborted) {
        setState(null);
        setDecision(null);
        setError(
          "Não foi possível confirmar o estado do pré-cadastro. Atualize antes de tentar novamente.",
        );
      }
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const c = new AbortController();
    void sync("status", undefined, c.signal);
    return () => c.abort();
  }, []);

  async function enroll() {
    if (!supabase) return;
    setBusy(true);
    setError("");
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        issuer: "Leva Nós",
        friendlyName: "Análise " + Date.now(),
      });
      if (error || !data) throw error;
      setPair({ factor: data.id, qr: data.totp.qr_code });
    } catch {
      setError("Falha ao configurar o autenticador. Confira sua sessão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  async function verify() {
    const factorId = state?.mode === "challenge" ? state.factor : pair?.factor;
    if (!factorId || !supabase) return;
    setBusy(true);
    setError("");
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) throw error;
      setPair(null);
      setVerified(true);
      await sync();
    } catch {
      setError("Não foi possível verificar o código. Use um código novo do autenticador.");
    } finally {
      setBusy(false);
      setCode("");
    }
  }

  if (state?.mode === "none" || (!state && !error)) return null;
  return (
    <section
      className="launch-info review-panel"
      aria-label="Pré-cadastro de motoristas"
      aria-busy={busy}
    >
      <h2>
        {state?.mode === "driver" ? "Meu pré-cadastro de motorista" : "Análise de pré-cadastros"}
      </h2>
      {state?.mode === "driver" && (
        <>
          <p role="status">{state.status === "advance" ? checks[state.verification ?? "pending"] : labels[state.status]}</p>
          {state.status === "new" &&
            (enabled ? (
              <button className="primary" disabled={busy} onClick={() => sync("submit")}>
                Solicitar análise
              </button>
            ) : (
              <p>Novas solicitações estão pausadas.</p>
            ))}
        </>
      )}
      {state?.mode === "setup" && !pair && (
        <>
          <p>O responsável precisa validar o seu segundo fator antes de liberar o acesso.</p>
          {!verified && (
            <button className="primary" disabled={busy} onClick={enroll}>
              Configurar autenticador
            </button>
          )}
          {verified && (
            <p role="status">Autenticador confirmado. Aguarde a vinculação pelo responsável.</p>
          )}
        </>
      )}
      {pair && (
        <>
          <p>Escaneie o QR com seu aplicativo autenticador. Não compartilhe esta imagem.</p>
          <img width="200" height="200" src={pair.qr} alt="QR de configuração do autenticador" />
        </>
      )}
      {(state?.mode === "challenge" || pair) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <label>
            Código do autenticador
            <input
              value={code}
              inputMode="numeric"
              pattern="[0-9]{6}"
              autoComplete="one-time-code"
              required
              maxLength={6}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <button type="submit" className="primary" disabled={busy}>
            Verificar código
          </button>
        </form>
      )}
      {state?.mode === "review" && (
        <>
          <p>
            Até 30 solicitações por vez, começando pelas mais antigas. Confira o nome declarado. A
            decisão não autoriza corridas.
          </p>
          {!state.items.length && <p>Não há solicitações pendentes.</p>}
          {state.items.map((item) => (
            <article key={item.id}>
              <strong>{item.name || "Nome não informado"}</strong>
              <p>
                Recebido em {new Date(item.submitted).toLocaleString("pt-BR")} · Protocolo{" "}
                {item.id.slice(0, 8)}
              </p>
              {decision?.id === item.id ? (
                <div>
                  <p>
                    Confirmar a decisão “{buttonLabel[decision.choice]}” para este protocolo? Ela
                    não poderá ser alterada aqui.
                  </p>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => sync(decision.choice, item.id)}
                  >
                    Confirmar decisão
                  </button>
                  <button className="secondary" disabled={busy} onClick={() => setDecision(null)}>
                    Voltar
                  </button>
                </div>
              ) : (
                <div>
                  {(["advance", "decline"] as const).map((choice) => (
                    <button
                      key={choice}
                      disabled={busy}
                      className={choice === "advance" ? "primary" : "secondary"}
                      onClick={() => setDecision({ id: item.id, choice })}
                    >
                      {buttonLabel[choice]}
                    </button>
                  ))}
                </div>
              )}
            </article>
          ))}
        </>
      )}
      <p role="status">{message}</p>
      {error && <p role="alert">{error}</p>}
      {!pair && (
        <button className="secondary" disabled={busy} onClick={() => sync()}>
          Atualizar pré-cadastro
        </button>
      )}
      <small>Esta etapa não libera acesso a corridas ou pagamentos.</small>
    </section>
  );
}
