export type Point = { lat: number; lng: number; accuracy: number; sampled: string };
export type Pair = [number, number]; // Leaflet order: latitude, longitude
export type Stop = { label: string; at: Pair };
export type Leg = { origin: string; destination: string; phase: string };
// Fixed test stops snapped to the road, never a passenger's device location.
const stops: Record<string, Pair> = {
  "UFRN, Lagoa Nova": [-5.837857, -35.20404],
  "Midway Mall, Tirol": [-5.812073, -35.20491],
  "Praia dos Artistas, Natal": [-5.780058, -35.193465],
};
export function currentStop(leg?: Leg): Stop | undefined {
  if (!leg || !["accepted", "arrived", "underway"].includes(leg.phase)) return;
  const label = leg.phase === "underway" ? leg.destination : leg.origin;
  if (Object.prototype.hasOwnProperty.call(stops, label)) return { label, at: stops[label] };
}
export const meters = (a: Pair, b: Pair) =>
  Math.hypot((a[0] - b[0]) * 111200, (a[1] - b[1]) * 110600);
export function insideNatal([lat, lng]: Pair) {
  return lat >= -5.95 && lat <= -5.66 && lng >= -35.32 && lng <= -35.12;
}
export type Path = { line: Pair[]; distance: number; seconds: number; start: Pair };
export async function drivingPath(start: Pair, end: Pair, signal: AbortSignal): Promise<Path> {
  if (!insideNatal(start) || !insideNatal(end)) throw Error("outside");
  const from = start.map((n) => Number(n.toFixed(3))) as Pair;
  const url =
    "https://router.project-osrm.org/route/v1/driving/" +
    from[1] +
    "," +
    from[0] +
    ";" +
    end[1] +
    "," +
    end[0] +
    "?overview=full&geometries=geojson&steps=false";
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
  });
  if (!response.ok) throw Error("routing");
  const data = await response.json();
  const r = data.routes?.[0],
    points = r?.geometry?.coordinates;
  if (
    data.code !== "Ok" ||
    !Number.isFinite(r?.duration) ||
    r.duration <= 0 ||
    !Number.isFinite(r.distance) ||
    r.distance <= 0 ||
    !Array.isArray(points) ||
    points.length < 2 ||
    points.length > 30000
  )
    throw Error("route");
  const line = points.map(([lng, lat]: Pair): Pair => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !insideNatal([lat, lng]))
      throw Error("geometry");
    return [lat, lng];
  });
  if (meters(line[0], start) > 160 || meters(line[line.length - 1], end) > 120) throw Error("snap");
  return { line, distance: r.distance, seconds: r.duration, start };
}
// Project each new fix onto the road between router calls. Never extrapolate beyond the GPS.
export function progress(route: Path, fix: Pair) {
  let length = 0,
    used = 0,
    offset = Infinity,
    index = 1,
    closest = route.line[0];
  for (let i = 1; i < route.line.length; i++) {
    const a = route.line[i - 1],
      b = route.line[i],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      size = meters(a, b);
    if (!size) continue;
    const t = Math.min(
      1,
      Math.max(0, ((fix[0] - a[0]) * dx + (fix[1] - a[1]) * dy) / (dx * dx + dy * dy)),
    );
    const onRoad: Pair = [a[0] + dx * t, a[1] + dy * t],
      gap = meters(fix, onRoad);
    if (gap < offset) {
      index = i;
      closest = onRoad;
      offset = gap;
      used = length + size * t;
    }
    length += size;
  }
  if (
    !length ||
    offset > 160 ||
    (length - used < 10 && meters(fix, route.line[route.line.length - 1]) > 80)
  )
    return null;
  const remaining = Math.max(0, 1 - used / length);
  return {
    line: [closest, ...route.line.slice(index)],
    distance: remaining * route.distance,
    seconds: remaining * route.seconds,
  };
}
export function interpolate(a: Pair, b: Pair, fraction: number): Pair {
  const t = Math.min(1, Math.max(0, fraction));
  const ease = t * t * (3 - 2 * t);
  return [a[0] + (b[0] - a[0]) * ease, a[1] + (b[1] - a[1]) * ease];
}
