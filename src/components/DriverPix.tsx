import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { watchPixStatus } from "../lib/pixRefresh";

const brl = (n: number) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
type Entry = {
  kind: "credit" | "reversal" | "payout";
  cents: number;
  at: string;
  fare: number;
  commission: number;
  fee: number;
};
type Wallet = {
  available: number;
  paid: number;
  held: number;
  adjustment: number;
  history: Entry[];
  outcome: "posted" | "changed" | "replayed" | "status";
};
type Request = { request_id: string; expected: number };
const titles = {
  credit: "Corrida paga",
  reversal: "Estorno da corrida",
  payout: "Repasse simulado",
};

export default function DriverPix({
  onPassword,
  payment,
}: {
  onPassword: () => void;
  payment: string | null;
}) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [pending, setPending] = useState<Request | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const ticket = useRef(0);
  const posting = useRef(false);
  const sync = useCallback(async (request?: Request) => {
    if (!supabase || posting.current) return;
    const id = ++ticket.current;
    if (request) {
      posting.current = true;
      setBusy(true);
      setNotice("");
    }
    try {
      const { data, error } = await supabase.rpc("natal_pix_wallet", request ?? {});
      if (ticket.current !== id) return;
      if (error) throw error;
      const next: Wallet | null = data;
      setWallet(next);
      setError("");
      if (request && next) {
        setPending(null);
        setNotice(
          next.outcome === "posted"
            ? "Repasse simulado de " + brl(request.expected) + " registrado."
            : next.outcome === "replayed"
              ? "Repasse já registrado. O saldo não foi debitado novamente."
              : "O saldo mudou. Confira o valor antes de confirmar novamente.",
        );
      } else if (!next) setPending(null);
    } catch {
      if (ticket.current === id)
        setError(
          request
            ? "Resposta indisponível. Tente confirmar o mesmo pedido novamente para conferir o resultado."
            : "Saldo temporariamente indisponível.",
        );
    } finally {
      if (ticket.current === id && request) {
        posting.current = false;
        setBusy(false);
      }
    }
  }, []);
  useEffect(() => {
    void sync();
  }, [sync, payment]);
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  const visible = !!wallet;
  useEffect(() => {
    if (visible && !pending) return watchPixStatus(() => void sync());
  }, [visible, pending, sync]);
  if (!wallet) return null;
  return (
    <section className="launch-info" aria-labelledby="wallet-title">
      <div className="launch-card passenger-pix">
        <strong>MOTORISTA · SANDBOX</strong>
        <h2 id="wallet-title">Ganhos e repasses</h2>
        <p>Simulação interna. Nenhum dinheiro será enviado.</p>
        <div>
          <span>Disponível para repasse</span>
          <strong style={{ display: "block", fontSize: "2rem" }}>{brl(wallet.available)}</strong>
        </div>
        <p>
          Repasses simulados até agora <b>{brl(wallet.paid)}</b>
        </p>
        {wallet.held > 0 && (
          <p>{brl(wallet.held)} em análise de estorno. Este valor está bloqueado.</p>
        )}
        {wallet.adjustment > 0 && (
          <p>
            Ajuste de {brl(wallet.adjustment)} por estorno após repasse. Os próximos ganhos
            compensam esse valor.
          </p>
        )}
        {pending ? (
          <div role="group" aria-label="Confirmar repasse">
            <p>Registrar um repasse fictício de {brl(pending.expected)}?</p>
            <button className="primary full" disabled={busy} onClick={() => void sync(pending)}>
              {busy ? "Conferindo…" : "Confirmar repasse simulado"}
            </button>
            <button
              className="secondary full"
              disabled={busy}
              onClick={() => {
                setPending(null);
                void sync();
              }}
            >
              Voltar ao saldo
            </button>
          </div>
        ) : (
          <>
            <button
              className="primary"
              disabled={!wallet.available || busy || !!error}
              onClick={() => {
                setNotice("");
                setPending({ request_id: crypto.randomUUID(), expected: wallet.available });
              }}
            >
              Simular repasse do saldo
            </button>
            <button
              className="secondary"
              onClick={() => {
                setNotice("Consultando saldo…");
                void sync().then(() => setNotice("Consulta concluída."));
              }}
            >
              Atualizar saldo
            </button>
          </>
        )}
        <span role="status">{notice}</span>
        {error && <p role="alert">{error}</p>}
        <h3>Extrato de teste</h3>
        {!wallet.history.length && (
          <p>Os ganhos aparecem após a confirmação do Pix do passageiro.</p>
        )}
        {wallet.history.map((e, i) => (
          <article key={e.at + i}>
            <strong>
              {titles[e.kind]} · {brl(e.cents)}
            </strong>
            <time dateTime={e.at}>
              {new Date(e.at).toLocaleString("pt-BR", { timeZone: "America/Fortaleza" })} · Natal
            </time>
            {e.kind === "credit" && (
              <p>
                Tarifa {brl(e.fare)} menos comissão de {brl(e.commission)}. A taxa de serviço de{" "}
                {brl(e.fee)} fica com a plataforma.
              </p>
            )}
          </article>
        ))}
        <button className="secondary" onClick={onPassword}>
          Definir senha da conta de teste
        </button>
      </div>
    </section>
  );
}
