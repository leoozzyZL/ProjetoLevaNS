import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

type Phase = "hidden" | "setup" | "ready" | "issuing" | "pending" | "received";
type Payment = { phase: Phase; image?: string; payload?: string };

export default function PassengerPix({ onPassword }: { onPassword: () => void }) {
  const [payment, setPayment] = useState<Payment>({ phase: "hidden" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [copy, setCopy] = useState("");
  const sequence = useRef(0);
  const active = useRef(false);
  async function query(action: "qr" | "status", auto = false) {
    if (!supabase || active.current) return;
    const ticket = ++sequence.current;
    active.current = true;
    if (!auto) setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("pix-sandbox", { body: { action } });
      if (ticket !== sequence.current) return;
      if (
        error ||
        !data ||
        !["hidden", "setup", "ready", "issuing", "pending", "received"].includes(data.phase)
      )
        throw Error();
      setPayment((old) => (data.phase === "pending" && !data.image && old.image ? old : data));
      setError(false);
    } catch {
      if (ticket === sequence.current) setError(true);
    } finally {
      if (ticket === sequence.current) {
        active.current = false;
        setBusy(false);
      }
    }
  }
  useEffect(() => {
    void query("status");
    return () => {
      sequence.current++;
      active.current = false;
    };
  }, []);
  const { phase, image, payload } = payment;
  useEffect(() => {
    if (phase !== "pending" && phase !== "issuing") return;
    let attempts = 0;
    const timer = setInterval(() => {
      if (document.hidden) return;
      void query("status", true);
      if (++attempts >= 36) clearInterval(timer);
    }, 5000);
    return () => clearInterval(timer);
  }, [phase]);
  if (phase === "hidden") return null;
  return (
    <section className="launch-info" aria-labelledby="pix-title">
      <div className="launch-card passenger-pix">
        <strong>PASSAGEIRO · SANDBOX</strong>
        <h2 id="pix-title">Pagamento por Pix</h2>
        <p>
          Viagem de teste em Natal · <b>R$ 13,34</b>
        </p>
        <p>Sem movimentação de dinheiro. Não use seu aplicativo bancário.</p>
        <p role="status">
          {
            {
              ready: "Gere o código para testar o pagamento.",
              setup: "Configuração do Sandbox pendente. Nenhuma ação necessária no banco.",
              issuing:
                "Consultando a emissão. Se demorar, use Recuperar código para procurar a mesma cobrança.",
              pending: "Aguardando confirmação do Asaas. A consulta automática dura até 3 minutos.",
              received: "Pagamento de teste confirmado pelo Asaas. R$ 13,34 recebidos no Sandbox.",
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
        {!image && phase !== "received" && phase !== "setup" && (
          <button className="primary" disabled={busy} onClick={() => void query("qr")}>
            {busy ? "Consultando…" : phase === "ready" ? "Gerar Pix de teste" : "Recuperar código"}
          </button>
        )}
        {phase !== "received" && (
          <button className="secondary" disabled={busy} onClick={() => void query("status")}>
            Atualizar situação
          </button>
        )}
        <button className="secondary" onClick={onPassword}>
          Definir senha da conta de teste
        </button>
      </div>
    </section>
  );
}
