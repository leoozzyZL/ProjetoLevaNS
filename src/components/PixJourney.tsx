import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import LiveTracking from "./LiveTracking";
import DriverPix from "./DriverPix";
import PassengerPix from "./PassengerPix";

const stages = {
  requested: "Aguardando motorista",
  accepted: "Corrida aceita",
  arrived: "Motorista no embarque",
  underway: "Em viagem",
  completed: "Corrida concluída",
  cancelled: "Corrida cancelada",
  declined: "Pedido recusado",
  expired: "Pedido expirado",
};
const payments = {
  ready: "Pix disponível para emissão",
  issuing: "Preparando Pix",
  pending: "Aguardando pagamento",
  received: "Pix confirmado",
  cancelling: "Cancelamento solicitado",
  cancelled: "Pix cancelado",
  refunding: "Estorno solicitado",
  refunded: "Pix estornado",
};
type Route = {
  origin: string;
  destination: string;
  meters: number;
  minutes: number;
  fare: number;
  fee: number;
};
type Journey = {
  zone: string | null;
  until: string | null;
  role: "passenger" | "driver";
  routes: (Route & { code: string })[] | null;
  payment: keyof typeof payments | null;
  outcome: string | null;
  trip:
    | (Route & {
        id: string;
        phase: keyof typeof stages;
        commission: number | null;
        pin: string | null;
        locked: boolean;
      })
    | null;
};
const brl = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export default function PixJourney({ onPassword }: { onPassword: () => void }) {
  const [data, setData] = useState<Journey | null>(null);
  const [route, setRoute] = useState("");
  const [zone, setZone] = useState("campus");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const writing = useRef(false);
  const serial = useRef(0);
  const sync = useCallback(
    async (cmd = "status", target?: string, route_code?: string, boarding?: string) => {
      if (!supabase || writing.current) return;
      const write = cmd !== "status";
      if (write) {
        writing.current = true;
        setBusy(true);
        setError("");
      }
      const seq = ++serial.current;
      try {
        const { data: next, error: err } = await supabase.rpc("natal_pix_journey", {
          cmd,
          target,
          route_code,
          boarding,
        });
        if (seq !== serial.current) return;
        if (err) throw err;
        setData(next);
        setOffline(false);
        if (write) {
          setPin("");
          if (next?.outcome === "invalid_pin")
            setError("Código incorreto. Confira os seis números com o passageiro.");
        }
      } catch (e) {
        if (seq !== serial.current) return;
        if (!write) setOffline(true);
        else {
          const message = (e as { message?: string })?.message;
          setError(
            message === "no driver"
              ? "Nenhum motorista disponível. Na conta de motorista, escolha a região e toque em “Ficar disponível”."
              : message === "checkout pending"
                ? "Finalize o Pix anterior antes de pedir outra corrida."
                : message?.includes("limit")
                  ? "Muitos pedidos. Aguarde um minuto."
                  : "Não foi possível confirmar a ação. Confira a situação atual antes de tentar novamente.",
          );
        }
      } finally {
        if (write) {
          writing.current = false;
          setBusy(false);
        }
      }
    },
    [],
  );
  const enabled = !!data || offline;
  useEffect(() => {
    void sync();
    if (!enabled) return;
    const refresh = () => {
      if (!document.hidden) void sync();
    };
    const timer = window.setInterval(() => void sync(), 5000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      serial.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [enabled, sync]);
  const trip = data?.trip;
  useEffect(() => {
    setPin("");
    setError("");
  }, [trip?.id, trip?.phase]);
  if (!data)
    return offline ? (
      <section className="launch-info">
        <p role="alert">Não foi possível consultar a corrida.</p>
        <button className="secondary" onClick={() => void sync()}>
          Consultar novamente
        </button>
      </section>
    ) : null;
  const rider = data.role === "passenger";
  const phase = trip?.phase;
  const active = phase && ["requested", "accepted", "arrived", "underway"].includes(phase);
  const pending =
    data.payment && ["ready", "issuing", "pending", "cancelling"].includes(data.payment);
  const choose = rider && !active && !pending;
  const selected = data.routes?.find((r) => r.code === route) ?? data.routes?.[0];
  const info = choose ? selected : trip;
  const action = (command: string, label: string, secondary = false) => (
    <button
      className={secondary ? "secondary" : "primary"}
      disabled={busy || offline || (command === "start" && !/^\d{6}$/.test(pin))}
      onClick={() =>
        void sync(
          command,
          command === "request" ? crypto.randomUUID() : trip?.id,
          command === "request" ? selected?.code : command === "online" ? zone : undefined,
          command === "start" ? pin : undefined,
        )
      }
    >
      {label}
    </button>
  );
  return (
    <>
      <section className="launch-info sandbox-trip" aria-labelledby="journey-title">
        <div className="launch-card passenger-pix">
          <strong>{rider ? "PASSAGEIRO" : "MOTORISTA"} · SANDBOX</strong>
          <h2 id="journey-title">{rider ? "Minha viagem" : "Pedidos de corrida"}</h2>
          <p>Teste entre contas em Natal. Sem deslocamento ou dinheiro real.</p>
          <div className="trip-stage" role="status">
            {!rider && data.until
              ? "Aguardando pedido de teste"
              : phase
                ? stages[phase]
                : rider
                  ? "Escolha um trajeto"
                  : "Fora de operação"}
            {data.payment && !data.until && <> · {payments[data.payment]}</>}
          </div>
          {!rider &&
            !active &&
            (data.until ? (
              <>
                <p>
                  Disponível em {data.zone === "campus" ? "Lagoa Nova" : "Tirol"} até{" "}
                  {new Date(data.until).toLocaleTimeString("pt-BR", {
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "America/Fortaleza",
                  })}{" "}
                  (Natal).
                </p>
                {action("offline", "Ficar indisponível", true)}
              </>
            ) : (
              <>
                <label>
                  Região de partida para o teste
                  <select disabled={busy} value={zone} onChange={(e) => setZone(e.target.value)}>
                    <option value="campus">Lagoa Nova · UFRN</option>
                    <option value="praia">Tirol · Midway Mall</option>
                  </select>
                </label>
                <p>
                  Receba um pedido nos próximos 15 minutos. Priorizamos a região escolhida. O GPS
                  fica desligado.
                </p>
                {action("online", "Ficar disponível")}
              </>
            ))}
          {choose && (
            <label>
              Trajeto de teste
              <select
                disabled={busy}
                value={selected?.code}
                onChange={(e) => setRoute(e.target.value)}
              >
                {data.routes?.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.origin.split(",")[0]} → {r.destination.split(",")[0]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {info && !data.until && (rider || active || phase === "completed") && (
            <div className="trip-summary">
              <p>
                Partida
                <br />
                <b>{info.origin}</b>
              </p>
              <p>
                Destino
                <br />
                <b>{info.destination}</b>
              </p>
              <p>
                {(info.meters / 1000).toLocaleString("pt-BR")} km · {info.minutes} min estimados
              </p>
              <p>
                Tarifa {brl(info.fare)} + taxa {brl(info.fee)}
              </p>
              {rider ? (
                <strong>Total {brl(info.fare + info.fee)}</strong>
              ) : (
                <>
                  <p>Comissão {brl(trip?.commission ?? 0)}</p>
                  <strong>Ganho previsto {brl(info.fare - (trip?.commission ?? 0))}</strong>
                </>
              )}
            </div>
          )}
          {choose && action("request", "Solicitar corrida de teste")}
          {phase === "requested" &&
            (rider ? (
              <p>O pedido expira em dez minutos se ninguém aceitar.</p>
            ) : (
              <>
                {action("accept", "Aceitar corrida")}
                {action("decline", "Recusar pedido", true)}
              </>
            ))}
          {phase === "accepted" &&
            (rider ? (
              <p>Aguarde o motorista chegar à partida.</p>
            ) : (
              action("arrive", "Cheguei ao embarque")
            ))}
          {phase === "arrived" &&
            (trip?.locked ? (
              <p role="alert">Código bloqueado após cinco erros. Cancele e solicite novamente.</p>
            ) : rider ? (
              <p>
                Informe ao motorista apenas no embarque.{" "}
                <strong>Código de teste {trip?.pin}</strong>
              </p>
            ) : (
              <>
                <label>
                  Código do passageiro
                  <input
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={6}
                    placeholder="6 números"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                  />
                </label>
                {action("start", "Iniciar corrida")}
              </>
            ))}
          {active &&
            phase !== "underway" &&
            (phase !== "requested" || rider) &&
            action("cancel", "Cancelar corrida", true)}
          {phase === "underway" &&
            (rider ? (
              <p>O Pix ficará disponível após a conclusão da corrida.</p>
            ) : (
              action("finish", "Concluir corrida")
            ))}
          {trip && active && phase !== "requested" && (
            <LiveTracking key={trip.id} sandboxRide={trip.id} leg={trip} />
          )}
          {phase === "completed" && (
            <a href={rider ? "#pix-title" : "#wallet-title"}>
              {rider ? "Ver pagamento por Pix" : "Ver ganhos e repasses"}
            </a>
          )}
          {phase === "declined" && rider && (
            <p>O motorista de teste recusou. Você pode solicitar outra corrida.</p>
          )}
          {busy && <p role="status">Confirmando…</p>}
          {(error || offline) && (
            <p role="alert">{offline ? "Conexão interrompida. Tentando atualizar…" : error}</p>
          )}
        </div>
      </section>
      {rider ? (
        <PassengerPix key={phase === "completed" ? trip?.id : "history"} onPassword={onPassword} />
      ) : (
        <DriverPix onPassword={onPassword} payment={data.payment} />
      )}
    </>
  );
}
