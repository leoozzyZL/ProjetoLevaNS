import { locationProblem, positionProblem } from "../lib/locationFeedback";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import type { Map as MapInstance, CircleMarker } from "leaflet";
import "leaflet/dist/leaflet.css";

type Point = { lat: number; lng: number; accuracy: number; sampled: string };
type Trip = { ride: string; driver: boolean; enabled: boolean; point: Point | null };
type Share = { ride: string; id: string; rpc: "natal_tracking" | "natal_pix_tracking" };

function PositionMap({ point }: { point: Point }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<MapInstance | null>(null);
  const marker = useRef<CircleMarker | null>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(point);
  useEffect(() => {
    let disposed = false;
    void import("leaflet")
      .then((L) => {
        if (disposed || !host.current) return;
        const { lat, lng } = latest.current;
        const view = L.map(host.current).setView([lat, lng], 16);
        map.current = view;
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        }).addTo(view);
        marker.current = L.circleMarker([lat, lng], {
          radius: 9,
          color: "white",
          fillColor: "#0666b8",
          fillOpacity: 1,
        }).addTo(view);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);
  useEffect(() => {
    latest.current = point;
    marker.current?.setLatLng([point.lat, point.lng]);
    map.current?.panTo([point.lat, point.lng], { animate: false });
  }, [point]);
  return failed ? (
    <p>Mapa indisponível.</p>
  ) : (
    <div ref={host} aria-label="Posição do motorista" style={{ height: 285, borderRadius: 14 }} />
  );
}

async function send(command: string, share: Share, fix?: GeolocationPosition) {
  if (!supabase) throw Error();
  const { error } = await supabase.rpc(share.rpc, {
    command,
    trip_id: share.ride,
    share_id: share.id,
    ...(fix && {
      latitude: fix.coords.latitude,
      longitude: fix.coords.longitude,
      accuracy: fix.coords.accuracy,
      sampled: new Date(fix.timestamp).toISOString(),
    }),
  });
  if (error) throw error;
}

function DriverShare({ ride, rpc }: { ride: string; rpc: Share["rpc"] }) {
  const [sharing, setSharing] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!sharing || !supabase) return;
    const client = supabase;
    let disposed = false;
    let active: Share | undefined;
    let timer: number | undefined;
    const stop = () => {
      if (disposed) return;
      disposed = true;
      window.clearTimeout(timer);
      if (active) void send("stop", active).catch(() => {});
    };
    const pause = () => {
      if (document.hidden) {
        stop();
        setSharing(false);
        setMessage("Compartilhamento interrompido ao sair da tela.");
      }
    };
    document.addEventListener("visibilitychange", pause);
    async function update() {
      if (disposed || !active) return;
      const share = active;
      let problem = "";
      try {
        if (!navigator.geolocation) {
          problem =
            "Localização indisponível neste navegador. Use um navegador com suporte a GPS em HTTPS ou localhost.";
          throw Error();
        }
        const fix = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 0,
          }),
        );
        if (disposed) return;
        problem = positionProblem(fix, Date.now());
        if (problem) throw Error();
        problem =
          "A posição foi obtida, mas o servidor não confirmou o envio. Verifique a conexão e tente novamente.";
        await send("publish", share, fix);
        if (disposed) return;
        setMessage("Posição enviada às " + new Date().toLocaleTimeString("pt-BR"));
        timer = window.setTimeout(update, 5000);
      } catch (err) {
        if (!disposed) {
          stop();
          setSharing(false);
          setMessage(problem || locationProblem(err));
        }
      }
    }
    void (async () => {
      try {
        const { data, error } = await client.rpc(rpc, {
          command: "start",
          trip_id: ride,
        });
        if (error || !data?.sharing) throw Error();
        active = { ride, id: data.sharing, rpc };
        if (disposed) {
          await send("stop", active);
          return;
        }
        await update();
      } catch {
        if (!disposed) {
          setSharing(false);
          setMessage("Não foi possível iniciar a localização.");
        }
      }
    })();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", pause);
    };
  }, [ride, sharing, rpc]);
  return (
    <>
      <p>
        {rpc === "natal_pix_tracking" && <b>Mesmo no teste, o GPS usa sua localização real. </b>}
        Compartilhe sua posição com o passageiro desta corrida enquanto a janela estiver visível.
        Ocultar a aba interrompe o envio. A última posição fica visível por até 30 segundos se a
        conexão cair.
      </p>
      <button
        className="primary"
        onClick={() => {
          setMessage(sharing ? "Envio interrompido neste dispositivo." : "Obtendo posição…");
          setSharing(!sharing);
        }}
      >
        {sharing ? "Parar de compartilhar" : "Compartilhar localização"}
      </button>
      <p role="status">{message}</p>
    </>
  );
}

export default function LiveTracking({ sandboxRide }: { sandboxRide?: string }) {
  const rpc = sandboxRide ? "natal_pix_tracking" : "natal_tracking";
  const [trip, setTrip] = useState<Trip | null>(null);
  const [mapRide, setMapRide] = useState("");
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let disposed = false,
      known = false;
    let timer: number | undefined, expiry: number | undefined;
    let request: AbortController | undefined;
    async function poll() {
      if (disposed || document.hidden) return;
      const controller = new AbortController();
      request = controller;
      try {
        const { data, error } = await client
          .rpc(rpc, { command: "status", trip_id: sandboxRide })
          .abortSignal(controller.signal);
        if (disposed || controller.signal.aborted) return;
        if (error) throw error;
        known = Boolean(data);
        setOffline(false);
        window.clearTimeout(expiry);
        const point: Point | null = data?.point;
        const remaining = point ? Date.parse(point.sampled) + 30000 - Date.now() : 0;
        setTrip(data ? { ...data, point: remaining > 0 ? point : null } : null);
        if (!data) setMapRide("");
        if (remaining > 0)
          expiry = window.setTimeout(
            () => setTrip((old) => (old ? { ...old, point: null } : null)),
            Math.min(30000, remaining),
          );
      } catch {
        if (disposed || controller.signal.aborted) return;
        setTrip(null);
        setOffline(known);
      }
      if (!disposed) timer = window.setTimeout(poll, known ? 5000 : 30000);
    }
    function visibility() {
      request?.abort();
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
      setTrip(null);
      setMapRide("");
      if (!document.hidden) void poll();
    }
    document.addEventListener("visibilitychange", visibility);
    void poll();
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", visibility);
      request?.abort();
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
    };
  }, [rpc, sandboxRide]);
  if (!trip)
    return offline ? (
      <p className="launch-info" role="alert">
        Localização indisponível. Tentando reconectar…
      </p>
    ) : null;
  return (
    <section className={sandboxRide ? "sandbox-location" : "launch-info review-panel"}>
      <h2>Localização da viagem</h2>
      {!trip.enabled ? (
        <p>Compartilhamento indisponível. Verificação do motorista pendente.</p>
      ) : trip.driver ? (
        <DriverShare key={trip.ride} ride={trip.ride} rpc={rpc} />
      ) : !trip.point ? (
        <p role="status">Sem posição recente do motorista.</p>
      ) : (
        <>
          <p>
            Atualizada às {new Date(trip.point.sampled).toLocaleTimeString("pt-BR")} · precisão de{" "}
            {Math.ceil(trip.point.accuracy)} m
          </p>
          {mapRide === trip.ride ? (
            <PositionMap point={trip.point} />
          ) : (
            <>
              <p>Ao abrir o mapa, o OpenStreetMap recebe a região consultada e seu endereço IP.</p>
              <button className="primary" onClick={() => setMapRide(trip.ride)}>
                Ver motorista no mapa
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
