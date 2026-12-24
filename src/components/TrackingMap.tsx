import { useEffect, useRef, useState, useMemo } from "react";
import type { Map as LeafMap, CircleMarker, Polyline } from "leaflet";
import {
  drivingPath,
  insideNatal,
  meters,
  progress,
  interpolate,
  type Point,
  type Pair,
  type Path,
  type Stop,
} from "../lib/liveRoute";
import "leaflet/dist/leaflet.css";

const distanceText = (n: number) =>
  n < 1000
    ? Math.round(n) + " m"
    : (n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " km";

export default function TrackingMap({
  point,
  stop,
  phase,
}: {
  point: Point;
  stop?: Stop;
  phase?: string;
}) {
  const fix = useMemo<Pair>(() => [point.lat, point.lng], [point.lat, point.lng]);
  const target = stop?.at;
  const gap = target ? meters(fix, target) : Infinity;
  const arrived = phase === "arrived";
  const near = gap < 80;
  const eligible = !!target && !arrived && !near && insideNatal(fix) && point.accuracy <= 100;
  const [path, setPath] = useState<Path | null>(null);
  const [problem, setProblem] = useState(false);
  const [failure, setFailure] = useState(false);
  const [ready, setReady] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<LeafMap | null>(null);
  const car = useRef<CircleMarker | null>(null);
  const road = useRef<Polyline | null>(null);
  const latest = useRef(fix);
  const framed = useRef(false);
  const [follow, setFollow] = useState(true);

  useEffect(() => {
    latest.current = fix;
  }, [fix]);
  useEffect(() => {
    if (!eligible || !target) {
      setPath(null);
      setProblem(false);
      return;
    }
    const abort = new AbortController();
    let timer: number;
    let previous: Pair | undefined;
    async function refresh() {
      if (!target || abort.signal.aborted) return;
      const start = latest.current;
      if (previous && meters(previous, start) < 40) {
        timer = window.setTimeout(refresh, 5000);
        return;
      }

      try {
        const next = await drivingPath(
          start,
          target,
          AbortSignal.any([abort.signal, AbortSignal.timeout(9500)]),
        );
        if (abort.signal.aborted) return;
        previous = start;
        setPath(next);
        setProblem(false);
      } catch {
        if (abort.signal.aborted) return;
        previous = undefined;
        setProblem(true);
        setPath(null);
      }
      if (!abort.signal.aborted) timer = window.setTimeout(refresh, 30000);
    }
    void refresh();
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [eligible, target]);
  const remaining = useMemo(
    () => (path && eligible ? progress(path, fix) : null),
    [path, eligible, fix],
  );
  useEffect(() => {
    let disposed = false;
    void import("leaflet")
      .then((L) => {
        if (disposed || !host.current) return;
        const view = L.map(host.current).setView(latest.current, 16);
        map.current = view;
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        }).addTo(view);
        road.current = L.polyline([], {
          color: "#075cba",
          weight: 5,
          opacity: 0.86,
          interactive: false,
        }).addTo(view);
        if (target)
          L.circleMarker(target, {
            radius: 10,
            color: "#fff",
            fillColor: "#087456",
            fillOpacity: 1,
          })
            .addTo(view)
            .bindTooltip(phase === "underway" ? "Destino" : "Embarque");
        car.current = L.circleMarker(latest.current, {
          radius: 9,
          color: "#fff",
          fillColor: "#0666b8",
          fillOpacity: 1,
        })
          .addTo(view)
          .bindTooltip("Motorista");
        view.on("dragstart", () => setFollow(false));
        setReady(true);
      })
      .catch(() => {
        if (!disposed) setFailure(true);
      });
    return () => {
      disposed = true;
      map.current?.remove();
      map.current = null;
      car.current = null;
      road.current = null;
    };
  }, [target, phase]);
  useEffect(() => {
    const view = map.current;
    if (!view || !ready) return;
    road.current?.setLatLngs(remaining?.line ?? []);
    if (!follow) return;
    if (target && eligible && remaining && !framed.current) {
      view.fitBounds([...remaining.line, fix, target], {
        padding: [24, 24],
        maxZoom: 16,
        animate: false,
      });
      framed.current = true;
    } else if (!view.getBounds().pad(-0.1).contains(fix)) view.panTo(fix, { animate: false });
  }, [ready, fix, remaining, target, eligible, follow]);
  useEffect(() => {
    const marker = car.current;
    if (!marker) return;
    const { lat, lng } = marker.getLatLng(),
      start: Pair = [lat, lng];
    if (
      document.documentElement.dataset.reducedMotion === "true" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      meters(start, fix) > 300 ||
      meters(start, fix) < 1
    ) {
      marker.setLatLng(fix);
      return;
    }
    let frame: number;
    const begin = performance.now();
    const animate = (now: number) => {
      const fraction = (now - begin) / 1400;
      marker.setLatLng(interpolate(start, fix, fraction));
      if (fraction < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [fix, ready]);
  const minutes = remaining ? Math.max(1, Math.ceil(remaining.seconds / 60)) : 0;
  const eta = new Date(
    Date.parse(point.sampled) + (remaining?.seconds ?? 0) * 1000,
  ).toLocaleTimeString("pt-BR", {
    timeZone: "America/Fortaleza",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <>
      {stop && (
        <div className="trip-summary">
          <p>
            {phase === "underway" ? "Destino" : "Embarque"}
            <br />
            <b>{stop.label}</b>
          </p>
          {arrived ? (
            <strong>Motorista no embarque</strong>
          ) : point.accuracy > 100 ? (
            <p>GPS impreciso. Aguardando uma leitura melhor.</p>
          ) : near ? (
            <p>Próximo ao ponto · {distanceText(gap)} em linha reta. Confira a precisão do GPS.</p>
          ) : !eligible ? (
            <p>Fora da área de rotas de Natal.</p>
          ) : remaining ? (
            <>
              <strong>
                {distanceText(remaining.distance)} restantes · {minutes} min
              </strong>
              <p>Chegada prevista às {eta} (Natal). Estimativa sem trânsito ao vivo.</p>
            </>
          ) : (
            <p>
              {problem
                ? "Rota indisponível. Tentando novamente…"
                : path
                  ? "Recalculando rota…"
                  : "Calculando rota…"}
            </p>
          )}
        </div>
      )}
      {failure ? (
        <p>Mapa indisponível.</p>
      ) : (
        <>
          <div
            ref={host}
            aria-label="Posição do motorista"
            style={{ height: 285, borderRadius: 14 }}
          />
          {stop && (
            <small>
              Azul · motorista e rota. Verde · {phase === "underway" ? "destino" : "embarque"}.
            </small>
          )}
          <button
            className="secondary"
            onClick={() => {
              framed.current = false;
              setFollow(true);
              if (map.current) {
                if (eligible && remaining)
                  map.current.fitBounds([...remaining.line, fix, target!], {
                    padding: [24, 24],
                    maxZoom: 16,
                    animate: false,
                  });
                else map.current.setView(fix, 16, { animate: false });
              }
            }}
          >
            Centralizar mapa
          </button>
        </>
      )}
    </>
  );
}
