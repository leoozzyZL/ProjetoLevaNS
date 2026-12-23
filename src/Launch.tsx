import DriverPix from "./components/DriverPix";
import PassengerPix from "./components/PassengerPix";
import LiveTracking from "./components/LiveTracking";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import AuthDialog, { type AccountRole, type AuthMode } from "./components/AuthDialog";
import AccessibilityPanel from "./components/AccessibilityPanel";
import { supabase, launchRecovery } from "./lib/supabase";
import DriverReview from "./components/DriverReview";
import "./launch.css";

const audiences: Record<AccountRole, string> = {
  Passageiro: "Quero saber quando poderei pedir uma viagem.",
  Motorista: "Quero conhecer as condições para dirigir em Natal.",
  "Parceiro local": "Quero oferecer benefícios aos clientes do meu negócio.",
  Universidade: "Quero discutir mobilidade para a comunidade acadêmica.",
};

function Waitlist({ user, enabled }: { user: User; enabled: boolean }) {
  const [joined, setJoined] = useState<boolean | null>(null);
  const [pending, setPending] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function sync(action: "status" | "join" | "leave", signal?: AbortSignal) {
    if (!supabase) return;
    setPending(true);
    setError("");
    setMessage("");
    try {
      const request = supabase.rpc("natal_waitlist", { action });
      const { data, error } = await (signal ? request.abortSignal(signal) : request);
      if (signal?.aborted) return;
      if (error?.code === "PT429") {
        setError("Limite temporário de inscrições atingido. Aguarde um minuto e tente novamente.");
        return;
      }
      if (error?.code === "P0001" && error.message === "registration paused") {
        setError("Novas inscrições estão pausadas. Consulte sua inscrição a qualquer momento.");
        setJoined(null);
        return;
      }
      if (error || typeof data !== "boolean") throw error;
      setJoined(data);
      if (action !== "status")
        setMessage(
          data ? "Inscrição confirmada." : "Você saiu da lista. Sua conta continua ativa.",
        );
    } catch {
      if (!signal?.aborted) {
        setJoined(null);
        setError(
          "Não conseguimos confirmar sua inscrição. Confira a conexão e consulte novamente.",
        );
      }
    } finally {
      if (!signal?.aborted) setPending(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void sync("status", controller.signal);
    return () => controller.abort();
  }, []);
  if (!user.email_confirmed_at)
    return <p>Confirme o e-mail da sua conta e entre novamente para participar.</p>;
  if (!enabled && joined === false)
    return (
      <div role="status">
        {message || "Você não está na lista. Novas inscrições estão pausadas."}
      </div>
    );
  return (
    <>
      <h2>{joined ? "Você está na lista de Natal" : "Lista de interesse"}</h2>
      <p>
        {joined
          ? "O aviso de lançamento será enviado para"
          : enabled
            ? "Ao entrar, você autoriza um aviso de lançamento por e-mail em"
            : "Consulte a inscrição de"}{" "}
        <strong>{user.email}</strong>.
      </p>
      <p>
        Guardamos o identificador da conta, a data e a versão do aviso. Ao sair, removemos sua
        inscrição. Mantemos um registro de segurança da entrada e da saída com o identificador da conta e a data.
      </p>
      <div role="status">{pending ? "Consultando a lista…" : message}</div>
      {error && <p role="alert">{error}</p>}
      <button
        className="primary full"
        disabled={pending}
        onClick={() => sync(joined === null ? "status" : joined ? "leave" : "join")}
      >
        {joined === null
          ? "Consultar inscrição"
          : joined
            ? "Sair da lista"
            : "Entrar na lista de interesse"}
      </button>
    </>
  );
}

export default function Launch() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!supabase);
  const [slow, setSlow] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [invalidLink, setInvalidLink] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener("offline", update);
    window.addEventListener("online", update);
    return () => {
      window.removeEventListener("offline", update);
      window.removeEventListener("online", update);
    };
  }, []);
  const [access, setAccess] = useState(false);
  const [role, setRole] = useState<AccountRole>("Passageiro");
  const [mode, setMode] = useState<AuthMode | null>(null);
  const contact = import.meta.env.VITE_PRIVACY_EMAIL?.trim();
  const operator = import.meta.env.VITE_OPERATOR_NAME?.trim();
  const configured = !!(
    supabase &&
    operator &&
    /^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(contact || "")
  );
  const enabled = configured && import.meta.env.VITE_WAITLIST_ENABLED === "true";
  useEffect(() => {
    if (!supabase) return;
    const slowTimer = window.setTimeout(() => setSlow(true), 15000);
    let invalidTimer: number | undefined;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      window.clearTimeout(slowTimer);
      setReady(true);
      setUser(session?.user ?? null);
      if (launchRecovery.consume(session?.user.id)) {
        window.clearTimeout(invalidTimer);
        setInvalidLink(false);
        setMode("update-password");
        window.history.replaceState({}, document.title, location.pathname);
      } else if (event === "INITIAL_SESSION" &&
                 new URLSearchParams(location.search).get("auth") === "update-password") {
        // The SDK may deliver PASSWORD_RECOVERY immediately after INITIAL_SESSION.
        invalidTimer = window.setTimeout(() => {
          setInvalidLink(true);
          window.history.replaceState({}, document.title, location.pathname);
        }, 1500);
      }
      if (event === "SIGNED_OUT") setMode(null);
      if (event === "SIGNED_IN") setMode(old => old === "update-password" ? null : old);
    });
    return () => {
      window.clearTimeout(slowTimer);
      window.clearTimeout(invalidTimer);
      data.subscription.unsubscribe();
    };
  }, []);
  return (
    <div className="launch">
      <a className="skip-link" href="#principal">
        Pular para o conteúdo
      </a>
      <AccessibilityPanel open={access} onClose={() => setAccess(false)} />
      <header>
        <a className="brand" href="#principal">
          <span>leva</span>nós
          <i />
        </a>
        <button onClick={() => setAccess(true)}>Acessibilidade</button>
        {ready && supabase && (
          <button className="primary small" onClick={() => setMode(user ? "account" : "login")}>
            {user ? "Minha conta" : "Entrar"}
          </button>
        )}
      </header>
      <main id="principal" tabIndex={-1}>
        <div className="launch-band">
          <div className="launch-grid">
            <section>
              <strong>PRÉ-LANÇAMENTO · NATAL, RN</strong>
              <h1>
                Mobilidade feita <br />
                para <em>Natal.</em>
              </h1>
              <p>
                A Leva Nós quer conectar quem precisa de uma viagem, quem dirige e os negócios da
                cidade.
              </p>
              <p>
                Estamos preparando a operação. Ainda não há corridas, cobranças ou vagas garantidas.
              </p>
            </section>
            <section className="launch-card">
              {offline && <p role="status">Sem internet. As informações desta página continuam disponíveis. Reconecte-se para confirmar alterações.</p>}
              {invalidLink && (
                <div role="alert">
                  <p>Não conseguimos validar o link de recuperação.</p>
                  <button className="secondary" onClick={() => { setInvalidLink(false); setMode("forgot"); }}>
                    Pedir novo link
                  </button>
                </div>
              )}
              {!ready && slow ? (
                <div role="alert">
                  <p>O serviço de contas está demorando para responder.</p>
                  <button className="secondary" onClick={() => location.reload()}>Tentar novamente</button>
                </div>
              ) : !ready ? (
                <p role="status">Consultando sua conta…</p>
              ) : user && configured ? (
                <Waitlist key={user.id} user={user} enabled={enabled} />
              ) : !enabled ? (
                <>
                  <h2>Inscrições em breve</h2>
                  <p>
                    Quando a lista abrir, você poderá escolher seu perfil e pedir para receber o
                    aviso de lançamento.
                  </p>
                </>
              ) : (
                <>
                  <h2>Como quer participar?</h2>
                  <label>
                    Escolha seu perfil
                    <select value={role} onChange={(e) => setRole(e.target.value as AccountRole)}>
                      {Object.keys(audiences).map((item) => (
                        <option key={item}>{item}</option>
                      ))}
                    </select>
                  </label>
                  <p aria-live="polite">{audiences[role]}</p>
                  <button className="primary full" onClick={() => setMode("signup")}>
                    Criar conta gratuita
                  </button>
                  <p>
                    Depois de confirmar seu e-mail, entre na conta e escolha se quer receber o
                    aviso.
                  </p>
                </>
              )}
            </section>
          </div>
        </div>
        {user?.email_confirmed_at && configured && (!user.user_metadata?.role || user.user_metadata.role === "Passageiro") && (
          <PassengerPix key={user.id} onPassword={() => setMode("update-password")} />
        )}
        {user?.email_confirmed_at && configured && <DriverPix key={user.id} onPassword={() => setMode("update-password")} />}
        {user?.email_confirmed_at && configured && <DriverReview key={user.id} enabled={enabled} />}
        {user?.email_confirmed_at && configured && <LiveTracking key={user.id} />}
        <section className="launch-info">
          <h2>Perguntas frequentes</h2>
          <details>
            <summary>Quando começam as viagens?</summary>A data e as áreas atendidas em Natal ainda
            estão em definição. O cadastro é gratuito e não reserva viagens.
          </details>
          <details>
            <summary>Já posso enviar meus documentos?</summary>Ainda não. Motoristas e parceiros
            passarão por uma etapa específica antes de operar. Não envie documentos, fotos ou dados
            bancários agora.
          </details>
          <details id="privacidade">
            <summary>Como são usados meus dados?</summary>
            O Supabase processa o cadastro e a autenticação. Usamos nome, e-mail, perfil e, quando
            aplicável, organização para identificar a conta. A sessão fica nesta aba. As
            preferências de acessibilidade ficam no navegador.
            {configured && (
              <>
                {" "}
                Se você solicitar a análise de motorista, a equipe autorizada verá seu nome e
                registrará a decisão. Durante uma viagem, o motorista pode compartilhar a posição com o passageiro. Guardamos o último ponto até o fim da viagem ou a interrupção confirmada. A inscrição no aviso de Natal é opcional e pode ser cancelada
                nesta página. Registramos identificadores internos, ações e horários para investigar
                falhas e prevenir abusos. Para consultar, corrigir ou solicitar exclusão dos dados, fale com{" "}
                {operator} pelo e-mail <a href={"mailto:" + contact}>{contact}</a>.
              </>
            )}
          </details>
        </section>
      </main>
      <AuthDialog
        open={!!mode}
        initialMode={mode ?? "login"}
        initialRole={role}
        pendingInterest=""
        user={user}
        onClose={() => setMode(null)}
        onModeChange={setMode}
        allowSignup={enabled}
      />
    </div>
  );
}
