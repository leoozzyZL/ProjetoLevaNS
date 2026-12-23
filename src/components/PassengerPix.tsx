import { watchPixStatus } from "../lib/pixRefresh";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

type Phase =
  | "hidden"
  | "setup"
  | "ready"
  | "issuing"
  | "pending"
  | "received"
  | "cancelling"
  | "cancelled"
  | "refunding"
  | "refunded";
type Payment = { phase: Phase; image?: string; payload?: string };

type Trip = { ride: string; label: string; fare: number; fee: number; total: number; phase: Phase };
const money = (n: number) =>
  (n / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export default function PassengerPix({ onPassword }: { onPassword: () => void }) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let disposed = false;
    supabase?.functions
      .invoke("pix-sandbox", { body: { action: "list" } })
      .then(({ data, error }) => {
        if (disposed) return;
        if (error || !Array.isArray(data?.trips)) {
          setFailed(true);
          return;
        }
        setTrips(data.trips);
        setFailed(false);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
    };
  }, [retry]);
  if (failed)
    return (
      <section className="launch-info">
        <p role="alert">Não foi possível consultar os pagamentos.</p>
        <button className="secondary" onClick={() => setRetry((n) => n + 1)}>
          Tentar novamente
        </button>
      </section>
    );
  if (!trips.length) return null;
  return (
    <section className="launch-info" aria-labelledby="pix-title">
      <div className="launch-card passenger-pix">
        <strong>PASSAGEIRO · SANDBOX</strong>
        <h2 id="pix-title">Pagamento por Pix</h2>
        <p>Corridas fictícias em Natal. Não use seu aplicativo bancário.</p>
        {trips.map((t) => (
          <Checkout key={t.ride} trip={t} />
        ))}
        <button className="secondary" onClick={onPassword}>
          Definir senha da conta de teste
        </button>
      </div>
    </section>
  );
}

function Checkout({ trip }: { trip: Trip }) {
  const [confirm, setConfirm] = useState<"cancel" | "refund" | null>(null);
  const [sent, setSent] = useState(false);
  const [payment, setPayment] = useState<Payment>({ phase: trip.phase });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [copy, setCopy] = useState("");
  const sequence = useRef(0);
  const active = useRef<"idle" | "poll" | "manual">("idle");
  async function query(action: "qr" | "status" | "cancel" | "refund" | "simulate", auto = false) {
    if (!supabase || active.current === "manual" || (auto && active.current === "poll")) return;
    const ticket = ++sequence.current;
    active.current = auto ? "poll" : "manual";
    if (!auto) setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("pix-sandbox", {
        body: { action, ride: trip.ride },
      });
      if (ticket !== sequence.current) return;
      if (
        error ||
        !data ||
        ![
          "hidden",
          "setup",
          "ready",
          "issuing",
          "pending",
          "received",
          "cancelling",
          "cancelled",
          "refunding",
          "refunded",
        ].includes(data.phase)
      )
        throw Error();
      if (action === "simulate") setSent(true);
      setPayment((old) => (data.phase === "pending" && !data.image && old.image ? old : data));
      setError(false);
    } catch {
      if (ticket === sequence.current) setError(true);
    } finally {
      if (ticket === sequence.current) {
        active.current = "idle";
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    return () => {
      sequence.current++;
      active.current = "idle";
    };
  }, []);
  const { phase, image, payload } = payment;
  useEffect(() => {
    if (!["pending", "issuing", "cancelling", "refunding"].includes(phase)) return;
    return watchPixStatus(() => void query("status", true));
  }, [phase]);
  if (phase === "hidden") return null;
  return (
    <article aria-label={trip.label}>
      <h3>{trip.label}</h3>
      {trip.fee > 0 && (
        <p>
          Corrida {money(trip.fare)} + taxa {money(trip.fee)}
        </p>
      )}
      <strong>Total {money(trip.total)}</strong>
      <p role="status">
        {
          {
            ready: "Gere o código para testar o pagamento.",
            setup: "Configuração do Sandbox pendente. Nenhuma ação necessária no banco.",
            issuing:
              "Consultando a emissão. Se demorar, use Recuperar código para procurar a mesma cobrança.",
            pending: "Aguardando confirmação do Asaas. A consulta automática dura até 3 minutos.",
            received: "Pagamento de teste confirmado pelo Asaas.",
            cancelling: "Cancelamento em verificação. Não pague este Pix.",
            cancelled: "Pix cancelado. Nenhum valor recebido.",
            refunding:
              "Estorno solicitado. O Asaas pode exigir autorização do responsável no Sandbox. A devolução ainda não foi confirmada.",
            refunded: "Estorno integral confirmado pelo Asaas. Saldo desta corrida: R$ 0,00.",
          }[phase]
        }
      </p>
      {error && (
        <p role="alert">
          Não foi possível atualizar. Consulte o estado da cobrança antes de continuar.
        </p>
      )}
      {image && payload && (
        <>
          <img
            width="240"
            height="240"
            alt="QR Code Pix de teste"
            src={"data:image/png;base64," + image}
          />
          <button
            className="secondary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(payload);
                setCopy("Código de teste copiado.");
              } catch {
                setCopy("Abra o código abaixo e copie manualmente.");
              }
            }}
          >
            Copiar código de teste
          </button>
          <span role="status">{copy}</span>
          <details>
            <summary>Ver Pix Copia e Cola</summary>
            <textarea readOnly aria-label="Pix Copia e Cola" value={payload} />
          </details>
        </>
      )}
      {!image && ["ready", "issuing", "pending"].includes(phase) && (
        <button className="primary" disabled={busy} onClick={() => void query("qr")}>
          {busy ? "Consultando…" : phase === "ready" ? "Gerar Pix de teste" : "Recuperar código"}
        </button>
      )}
      {phase === "pending" && image && confirm !== "cancel" && (
        <button className="primary" disabled={busy || sent} onClick={() => void query("simulate")}>
          {sent ? "Simulação enviada. Aguardando webhook…" : "Simular pagamento no Asaas"}
        </button>
      )}
      {((phase === "pending" && !sent) || phase === "received") &&
        trip.label !== "Teste inicial · Natal" &&
        (confirm && confirm === (phase === "pending" ? "cancel" : "refund") ? (
          <div>
            <p>
              {confirm === "cancel"
                ? "Cancelar este Pix de teste?"
                : "Estornar integralmente " + money(trip.total) + " no Sandbox?"}
            </p>
            <button
              className="secondary"
              disabled={busy}
              onClick={() => {
                void query(confirm);
                setConfirm(null);
              }}
            >
              {confirm === "cancel" ? "Confirmar cancelamento" : "Confirmar estorno"}
            </button>
            <button className="secondary" onClick={() => setConfirm(null)}>
              Voltar
            </button>
          </div>
        ) : (
          <button
            className="secondary"
            disabled={busy}
            onClick={() => setConfirm(phase === "pending" ? "cancel" : "refund")}
          >
            {phase === "pending" ? "Cancelar Pix" : "Solicitar estorno"}
          </button>
        ))}
      {(!["received", "refunded", "cancelled"].includes(phase) || error) && (
        <button className="secondary" disabled={busy} onClick={() => void query("status")}>
          Atualizar situação
        </button>
      )}
    </article>
  );
}
