import { useEffect, useRef, useState, useId } from "react";
import type { Map as LeafletMap, Marker as LeafletMarker, LayerGroup, LatLngBounds } from "leaflet";
import { getMapRoute } from "../lib/tripRouting";
import "leaflet/dist/leaflet.css";
import "./RouteMap.css";
import { demandAreas } from "./demoDemand";

type Props = { origin: string; destination: string; coordinates?: [number, number][]; vehicleProgress?: number; showDemand?: boolean; compact?: boolean };

export default function RouteMap({ origin, destination, coordinates, vehicleProgress, showDemand = false, compact = false }: Props) {
  const mapId = useId();
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const demandRef = useRef<LayerGroup | null>(null);
  const routeBounds = useRef<LatLngBounds | null>(null);
  const demandBounds = useRef<LatLngBounds | null>(null);
  const [demandVisible, setDemandVisible] = useState(true);
  const [regionalView, setRegionalView] = useState(false);
  const viewRef = useRef({ showDemand, demandVisible, regionalView });
  viewRef.current = { showDemand, demandVisible, regionalView };
  function fitVisibleBounds(map: LeafletMap) {
    if (!routeBounds.current) return;
    const view = viewRef.current;
    const bounds = view.regionalView && view.showDemand && view.demandVisible && demandBounds.current ? demandBounds.current.pad(0).extend(routeBounds.current) : routeBounds.current;
    map.fitBounds(bounds, { paddingTopLeft: [28, 60], paddingBottomRight: [28, 40], maxZoom: 15, animate: false });
  }
  const carRef = useRef<LeafletMarker | null>(null);
  const [connected, setConnected] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setConnected(navigator.onLine);
    window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  const [roadPoints, setRoadPoints] = useState<[number, number][]>([]);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [tilesUnavailable, setTilesUnavailable] = useState(false);
  const [roadSummary, setRoadSummary] = useState("");

  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | undefined;
    setStatus("loading");
    setTilesUnavailable(false);
    setRoadSummary("");
    setRoadPoints([]);
    if (!connected) { setStatus("error"); return; }
    async function draw() {
      try {
        const [L, route] = await Promise.all([
          import("leaflet"),
          coordinates ? Promise.resolve({ coordinates, distanceKm: null, durationMinutes: null }) : getMapRoute(origin, destination),
        ]);
        if (disposed || !container.current) return;
        const points = route.coordinates;
        if (points.length < 2 || points.some(point => point.length !== 2 || !point.every(Number.isFinite))) throw new Error("Rota indisponível");
        const latLngs = points.map(([lon, lat]) => L.latLng(lat, lon));
        const map = L.map(container.current, { scrollWheelZoom: false, attributionControl: true, zoomControl: false });
        mapRef.current = map;
        L.control.zoom({ position: "topright", zoomInTitle: "Aproximar mapa", zoomOutTitle: "Afastar mapa" }).addTo(map);
        const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
        }).addTo(map);
        tiles.on("tileerror", () => { if (!disposed) setTilesUnavailable(true); });
        map.createPane("demand-areas").style.zIndex = "350";
        map.createPane("demand-labels").style.zIndex = "360";
        const areas = demandAreas.map(area => {
          const circle = L.circle(area.center, { radius: area.radius, pane: "demand-areas", color: area.color, fillColor: area.fill, fillOpacity: .34, weight: 2, dashArray: area.dash, interactive: false });
          const label = document.createElement("div");
          const name = document.createElement("strong"); name.textContent = area.name;
          const level = document.createElement("span"); level.textContent = area.level;
          label.append(name, level);
          circle.bindTooltip(label, { permanent: true, direction: area.direction, offset: area.direction === "top" ? [0, -12] : [0, 0], className: `route-demand-label demand-${area.tone}`, pane: "demand-labels", opacity: 1 });
          return circle;
        });
        demandRef.current = L.layerGroup(areas);
        demandBounds.current = demandAreas.reduce((bounds, area) => bounds.extend(L.latLng(area.center).toBounds(area.radius * 2)), L.latLngBounds([]));
        const line = L.polyline(latLngs, { color: "#0879ce", weight: 5, opacity: .9 }).addTo(map);
        [[latLngs[0], "A", "Partida", origin], [latLngs[latLngs.length - 1], "B", "Chegada", destination]].forEach(([point, letter, label, address]) => {
          const text = document.createElement("span");
          text.textContent = `${label}: ${address}`;
          const marker = L.marker(point as L.LatLng, {
            title: `${label}: ${address}`,
            alt: `${label}: ${address}`,
            icon: L.divIcon({ className: `route-map-pin pin-${letter}`, html: String(letter), iconSize: [30, 30], iconAnchor: [15, 15] }),
          });
          marker.on("add", () => marker.getElement()?.setAttribute("aria-label", `${label}: ${address}`));
          marker.bindPopup(text).addTo(map);
        });
        setRoadPoints(points);
        routeBounds.current = line.getBounds();
        fitVisibleBounds(map);
        observer = new ResizeObserver(() => { if (!disposed) { map.invalidateSize({ pan: false }); fitVisibleBounds(map); } });
        observer.observe(container.current);
        if (route.distanceKm !== null) setRoadSummary(`${route.distanceKm.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km · ${route.durationMinutes} min estimados na rota do mapa`);
        setStatus("ready");
      } catch {
        if (!disposed) { mapRef.current?.remove(); mapRef.current = null; setStatus("error"); }
      }
    }
    void draw();
    return () => { disposed = true; observer?.disconnect(); mapRef.current?.remove(); mapRef.current = null; carRef.current = null; demandRef.current = null; routeBounds.current = null; demandBounds.current = null; };
  }, [origin, destination, coordinates, attempt, connected]);

  useEffect(() => {
    const map = mapRef.current, areas = demandRef.current;
    if (!map || !areas || !roadPoints.length) return;
    if (showDemand && demandVisible) areas.addTo(map); else areas.removeFrom(map);
    fitVisibleBounds(map);
  }, [showDemand, demandVisible, regionalView, roadPoints]);

  useEffect(() => {
    if (!mapRef.current || !roadPoints.length) return;
    if (vehicleProgress === undefined) { carRef.current?.remove(); carRef.current = null; return; }
    let disposed = false;
    void import("leaflet").then(L => {
      if (disposed || !mapRef.current) return;
      const fraction = Math.max(0, Math.min(100, vehicleProgress)) / 100;
      const segments = roadPoints.slice(1).map((point, i) => L.latLng(roadPoints[i][1], roadPoints[i][0]).distanceTo(L.latLng(point[1], point[0])));
      let remaining = segments.reduce((sum, value) => sum + value, 0) * fraction;
      let index = 0;
      while (index < segments.length - 1 && remaining > segments[index]) { remaining -= segments[index]; index++; }
      const ratio = segments[index] ? remaining / segments[index] : 0;
      const from = roadPoints[index], to = roadPoints[index + 1] || from;
      const position = L.latLng(from[1] + (to[1] - from[1]) * ratio, from[0] + (to[0] - from[0]) * ratio);
      if (carRef.current) carRef.current.setLatLng(position);
      else carRef.current = L.marker(position, { title: "Veículo fictício · posição simulada", alt: "Veículo fictício · posição simulada", zIndexOffset: 1000, icon: L.divIcon({ className: "route-map-vehicle", html: "V", iconSize: [32, 32], iconAnchor: [16, 16] }) }).addTo(mapRef.current);
      carRef.current?.getElement()?.setAttribute("aria-label", "Veículo fictício: posição simulada na rota");
    });
    return () => { disposed = true; };
  }, [vehicleProgress, roadPoints]);

  return <figure className={`route-map${compact ? " route-map-compact" : ""}`} aria-label={`Mapa do trajeto de ${origin} para ${destination}`}>
    <div className="route-map-heading"><strong>Trajeto no mapa</strong><span>A · Partida &nbsp; B · Chegada</span></div>
    <a className="route-map-skip" href={`#${mapId}-summary`}>Pular mapa e ler o resumo</a>
    <p className={compact ? "sr-only" : "route-map-instructions"} id={`${mapId}-instructions`}>No mapa, use as setas para mover e + ou − para aproximar ou afastar. Use Tab para sair.</p>
    <div className={`route-map-stage ${status === "error" ? "is-unavailable" : ""}`}>
      <div ref={container} className="route-map-canvas" role="region" aria-label="Mapa interativo com a rota por ruas" aria-describedby={`${mapId}-instructions`} />
      {status === "loading" && <p className="route-map-overlay" role="status">Carregando o trajeto… O resumo e os controles da viagem continuam disponíveis.</p>}
      {status === "error" && <div className="route-map-overlay" role="status"><strong>{connected ? "Mapa temporariamente indisponível" : "Você está sem conexão"}</strong><p>{connected ? "O serviço de mapas não respondeu. Você pode continuar a demonstração usando o resumo da viagem." : "A demonstração continua com os dados fictícios já disponíveis. O mapa será recarregado quando a conexão voltar."}</p><dl className="route-map-fallback"><div><dt>Partida</dt><dd>{origin}</dd></div><div><dt>Chegada</dt><dd>{destination}</dd></div></dl><button type="button" disabled={!connected} onClick={() => setAttempt(value => value + 1)}>Tentar carregar o mapa novamente</button></div>}
    </div>
    {showDemand && <details className="route-demand-disclosure" open={compact ? undefined : true}><summary hidden={!compact}>Demanda ilustrativa · ver legenda e opções</summary><div className="route-demand-controls">
      <div><strong>Demanda ilustrativa</strong><p>Cores de um cenário fictício, sem dados ao vivo.</p></div>
      <div className="route-demand-actions"><button type="button" aria-pressed={demandVisible} disabled={status !== "ready"} onClick={() => { setDemandVisible(value => !value); setRegionalView(false); }}>{demandVisible ? "Ocultar áreas" : "Mostrar áreas"}</button><button type="button" disabled={status !== "ready" || !demandVisible} aria-pressed={regionalView} onClick={() => setRegionalView(value => !value)}>{regionalView ? "Focar no trajeto" : "Ver todas as áreas"}</button></div>
      <ul className="route-demand-legend" aria-label="Legenda da demanda fictícia">{demandAreas.map(area => <li key={area.name} className={`demand-${area.tone}`}><strong>{area.name}</strong><span>{area.level}</span></li>)}</ul>
      <p>Áreas aproximadas ao redor de pontos de referência, sem representar limites oficiais dos bairros. As cores não alteram o preço da simulação.</p>
    </div></details>}
    {tilesUnavailable && status === "ready" && <p className="route-map-notice" role="status">O mapa de fundo está indisponível. A linha do trajeto continua visível. <button type="button" onClick={() => setAttempt(value => value + 1)}>Recarregar mapa</button></p>}
    <figcaption id={`${mapId}-summary`} tabIndex={-1}>{compact ? <><span>{roadSummary || 'Rota ilustrativa'} · sem GPS ao vivo.</span><details className="route-caption-details"><summary>Como interpretar o mapa</summary><p>No mapa, use as setas para mover e + ou − para aproximar ou afastar. Use Tab para sair. {vehicleProgress !== undefined && 'V é a posição fictícia do veículo, atualizada pelos controles da apresentação. '}Rota de carro por OSRM. Nos exemplos, a rota real do mapa pode diferir dos valores fictícios do cenário.</p></details></> : <>{roadSummary && <span>{roadSummary}. </span>}{vehicleProgress !== undefined && <span>V · posição fictícia do veículo, atualizada pelos controles da apresentação. </span>}Rota de carro por OSRM. Mapa ilustrativo da viagem simulada, sem rastreamento ao vivo. Nos exemplos, a rota real do mapa pode diferir dos valores fictícios do cenário.</>}</figcaption>
  </figure>;
}
