import { useEffect, useRef, useState } from "react";
import { chatDelivery, type Message } from "../lib/chatDelivery";
import { supabase } from "../lib/supabase";

type Role = "passenger" | "driver";
type Archive = { id: string; origin: string; destination: string; created_at: string; role: Role };
const time = (date: string) =>
  new Date(date).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Fortaleza",
  });
const shortcuts = {
  passenger: ["Estou no embarque.", "Estou a caminho do ponto.", "Qual é o ponto de encontro?"],
  driver: ["Estou a caminho.", "Cheguei ao ponto de embarque.", "Onde você está aguardando?"],
};

function Conversation({
  ride,
  role,
  archive = false,
}: {
  ride: string;
  role: Role;
  archive?: boolean;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [delivery] = useState(() => chatDelivery(ride, setMessages));
  const refreshNow = useRef<() => void>(() => {});
  const [open, setOpen] = useState(archive);
  const [read, setRead] = useState(0);
  const [notice, setNotice] = useState("Carregando conversa…");
  const [live, setLive] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const attempt = useRef<{ content: string; token: string } | null>(null);
  const last = messages.at(-1);
  const unread = messages.filter((m) => m.seq > read && m.sender !== role).length;
  const peer = role === "passenger" ? "motorista" : "passageiro";
  const invalid = (draft.match(/[0-9]/g)?.length ?? 0) >= 6;

  useEffect(() => {
    const db = supabase;
    if (!db) return;
    let alive = true,
      reading = false,
      again = false;
    let timer: number | undefined;
    setLive(false);
    const controller = new AbortController();
    async function refresh() {
      if (!alive || document.hidden || !db) return;
      if (reading) {
        again = true;
        return;
      }
      reading = true;
      try {
        const { data, error } = await db
          .from("pix_chat")
          .select("ride,seq,sender,nonce,body,sent_at")
          .eq("ride", ride)
          .gt("seq", delivery.cursor())
          .order("seq")
          .abortSignal(controller.signal);
        if (!alive) return;
        if (error) throw error;
        if (delivery.accept(data as Message[])) throw new Error("Incomplete history");
        setNotice("");
      } catch {
        if (alive) setNotice("Não foi possível atualizar a conversa.");
      } finally {
        reading = false;
        if (again) {
          again = false;
          void refresh();
        }
      }
    }
    const resume = () => void refresh();
    refreshNow.current = resume;
    function schedule(connected: boolean) {
      window.clearInterval(timer);
      if (!archive) timer = window.setInterval(resume, connected ? 15000 : 3000);
    }
    schedule(false);
    const channel = archive
      ? null
      : db
          .channel("trip-chat-" + ride + "-" + crypto.randomUUID())
          .on(
            "postgres_changes",
            { event: "INSERT", schema: "public", table: "pix_chat", filter: "ride=eq." + ride },
            ({ new: row }) => {
              if (!alive) return;
              if (delivery.accept([row])) resume();
              else setNotice("");
            },
          )
          .subscribe((status) => {
            if (!alive) return;
            setLive(status === "SUBSCRIBED");
            schedule(status === "SUBSCRIBED");
            if (status === "SUBSCRIBED") resume();
          });
    resume();
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      alive = false;
      refreshNow.current = () => {};
      window.removeEventListener("pageshow", resume);
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      if (channel) void db.removeChannel(channel);
    };
  }, [ride, archive, retry, delivery]);

  useEffect(() => {
    if (!open || !last) return;
    function visible() {
      if (document.hidden || !last) return;
      const box = list.current;
      if (box) box.scrollTop = box.scrollHeight;
      setRead(last.seq);
    }
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [open, last?.seq]);

  async function send() {
    const content = draft.trim();
    if (!supabase || archive || sending.current || invalid || !content) return;
    sending.current = true;
    setBusy(true);
    setError("");
    if (attempt.current?.content !== content)
      attempt.current = { content, token: crypto.randomUUID() };
    try {
      const { data, error } = await supabase.rpc("natal_pix_chat", {
        target: ride,
        ...attempt.current,
      });
      if (error) throw error;
      if (delivery.accept([data as Message])) refreshNow.current();
      attempt.current = null;
      setDraft("");
    } catch (e) {
      const err = e as { message?: string; code?: string };
      setError(
        err.code === "PT429"
          ? "Muitas mensagens. Aguarde um minuto."
          : err.message === "chat full"
            ? "Esta conversa atingiu o limite de 200 mensagens."
            : err.message === "chat closed"
              ? "A corrida terminou. O envio foi encerrado."
              : "Envio não confirmado. Confira a conversa e tente novamente.",
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const thread = (
    <div className="ride-thread">
      {notice && (
        <div role="status">
          {notice}{" "}
          {notice.startsWith("Não") && (
            <button type="button" className="secondary" onClick={() => setRetry((n) => n + 1)}>
              Tentar novamente
            </button>
          )}
        </div>
      )}
      {!notice && !messages.length && <p>Combine o embarque com o {peer}.</p>}
      <div
        className="ride-messages"
        role="log"
        aria-label="Mensagens da corrida"
        aria-relevant="additions"
        ref={list}
        tabIndex={0}
      >
        {messages.map((m) => (
          <div key={m.seq} className={m.sender === role ? "mine" : "theirs"}>
            <small>
              {m.sender === role ? "Você" : m.sender === "passenger" ? "Passageiro" : "Motorista"} ·{" "}
              <time dateTime={m.sent_at}>{time(m.sent_at)}</time>
            </small>
            <div dir="auto">{m.body}</div>
          </div>
        ))}
      </div>
      {!archive && (
        <>
          <small>
            {live ? "Atualização em tempo real" : "Consulta automática a cada 3 segundos"} · Horário
            de Natal
          </small>
          <div className="ride-shortcuts" aria-label="Mensagens rápidas" role="group">
            {shortcuts[role].map((text) => (
              <button
                type="button"
                key={text}
                disabled={busy}
                onClick={() => {
                  setDraft(text);
                  setError("");
                }}
              >
                {text}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <label>
              Mensagem para o {peer}
              <input
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setError("");
                }}
                maxLength={400}
                autoComplete="off"
                disabled={busy}
                placeholder="Escreva ou escolha uma frase acima"
                aria-describedby="chat-care"
              />
            </label>
            <small id="chat-care">
              Não envie o PIN, telefone ou dados pessoais.{" "}
              {role === "driver" ? "Responda somente com o veículo parado." : ""} {draft.length}/400
            </small>
            {(invalid || error) && (
              <p role="alert">
                {invalid ? "Por segurança, use menos de seis algarismos por mensagem." : error}
              </p>
            )}
            <button className="primary" disabled={!draft.trim() || invalid || busy}>
              {busy ? "Enviando…" : "Enviar mensagem"}
            </button>
          </form>
        </>
      )}
    </div>
  );
  return archive ? (
    thread
  ) : (
    <details className="ride-chat" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        Conversar com o {peer}{" "}
        <span role="status">
          {unread > 0 && !open ? ` · ${unread} não lida${unread === 1 ? "" : "s"}` : ""}
        </span>
      </summary>
      {thread}
    </details>
  );
}

function History() {
  const [rides, setRides] = useState<Archive[]>([]);
  const [selected, setSelected] = useState("");
  const [state, setState] = useState("Buscando conversas…");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    async function load() {
      if (!supabase) return;
      try {
        const { data, error } = await supabase.rpc("natal_pix_chat", {
          target: null,
          token: null,
          content: null,
        });
        if (error) throw error;
        if (alive) {
          setRides(data);
          setSelected(data[0]?.id ?? "");
          setState(data.length ? "" : "Nenhuma conversa encerrada.");
        }
      } catch {
        if (alive) setState("Falha ao buscar conversas.");
      }
    }
    void load();
    return () => {
      alive = false;
    };
  }, [retry]);
  const current = rides.find((r) => r.id === selected);
  return (
    <div className="ride-thread">
      {state && <p role="status">{state}</p>}
      {state.startsWith("Falha") && (
        <button className="secondary" onClick={() => setRetry((n) => n + 1)}>
          Tentar novamente
        </button>
      )}
      {current && (
        <>
          <label>
            Últimas 20 conversas · somente leitura
            <select value={selected} onChange={(e) => setSelected(e.target.value)}>
              {rides.map((r) => (
                <option key={r.id} value={r.id}>
                  {new Date(r.created_at).toLocaleDateString("pt-BR", {
                    timeZone: "America/Fortaleza",
                  })}{" "}
                  · {time(r.created_at)} · {r.origin.split(",")[0]} → {r.destination.split(",")[0]}
                </option>
              ))}
            </select>
          </label>
          <Conversation key={current.id} ride={current.id} role={current.role} archive />
        </>
      )}
    </div>
  );
}

export default function RideChat({ ride, role }: { ride?: string; role: Role }) {
  const [history, setHistory] = useState(false);
  return (
    <>
      {ride && <Conversation key={ride} ride={ride} role={role} />}
      <details className="ride-chat" onToggle={(e) => setHistory(e.currentTarget.open)}>
        <summary>Histórico de conversas</summary>
        {history && <History key={ride ?? "closed"} />}
      </details>
    </>
  );
}
