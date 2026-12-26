export interface RoutePoint { d: number; ele: number; lat?: number; lon?: number }
export interface Route {
  name: string; points: RoutePoint[]; lengthM: number; ascentM: number;
  /** Set for routes that only exist in the game world, which has its own scenery for them. */
  world?: 'coast' | 'thames';
}

const R_EARTH = 6371000;
function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(h));
}

/** Build a route from raw points; resamples every `stepM` metres and smooths elevation to avoid GPS spikes. */
export function buildRoute(name: string, raw: RoutePoint[], stepM = 10, smoothM = 60): Route {
  if (raw.length < 2) throw new Error('A route needs at least two points');
  const total = raw[raw.length - 1].d;
  const resampled: RoutePoint[] = [];
  let j = 0;
  for (let d = 0; d <= total; d += stepM) {
    while (j < raw.length - 2 && raw[j + 1].d < d) j++;
    const a = raw[j], b = raw[j + 1];
    const t = b.d === a.d ? 0 : (d - a.d) / (b.d - a.d);
    resampled.push({
      d, ele: a.ele + (b.ele - a.ele) * t,
      lat: a.lat !== undefined && b.lat !== undefined ? a.lat + (b.lat - a.lat) * t : undefined,
      lon: a.lon !== undefined && b.lon !== undefined ? a.lon + (b.lon - a.lon) * t : undefined,
    });
  }
  const lastRaw = raw[raw.length - 1];
  if (resampled[resampled.length - 1].d < total) resampled.push({ ...lastRaw });
  const half = Math.max(0, Math.round(smoothM / stepM / 2));
  const points = resampled.map((p, i) => {
    // Symmetric window that shrinks near the ends so start/finish elevations are kept.
    const h = Math.min(half, i, resampled.length - 1 - i);
    let sum = 0, n = 0;
    for (let k = i - h; k <= i + h; k++) { sum += resampled[k].ele; n++; }
    return { ...p, ele: sum / n };
  });
  let ascentM = 0;
  for (let i = 1; i < points.length; i++) ascentM += Math.max(0, points[i].ele - points[i - 1].ele);
  return { name, points, lengthM: points[points.length - 1].d, ascentM };
}

function indexAt(route: Route, d: number) {
  const pts = route.points;
  const step = pts[1].d - pts[0].d;
  let i = Math.min(pts.length - 2, Math.max(0, Math.floor(d / step)));
  while (i < pts.length - 2 && pts[i + 1].d < d) i++; // last segment may be shorter
  return i;
}

export function elevationAt(route: Route, d: number): number {
  const i = indexAt(route, d);
  const a = route.points[i], b = route.points[i + 1];
  const t = Math.min(1, Math.max(0, (d - a.d) / (b.d - a.d)));
  return a.ele + (b.ele - a.ele) * t;
}

export function positionAt(route: Route, d: number): { lat: number; lon: number } | undefined {
  const i = indexAt(route, d);
  const a = route.points[i], b = route.points[i + 1];
  if (a.lat === undefined || b.lat === undefined || a.lon === undefined || b.lon === undefined) return undefined;
  const t = Math.min(1, Math.max(0, (d - a.d) / (b.d - a.d)));
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}

/** Gradient in % at distance d, measured over a short look-ahead window. */
export function gradeAt(route: Route, d: number, windowM = 20): number {
  const d0 = Math.max(0, Math.min(d, route.lengthM - windowM));
  return ((elevationAt(route, d0 + windowM) - elevationAt(route, d0)) / windowM) * 100;
}

/** Build a route from GPS points with elevation (e.g. from a GPX file or the route server). */
export function routeFromLatLon(name: string, pts: { lat: number; lon: number; ele: number | null }[]): Route {
  const raw: RoutePoint[] = [];
  let d = 0;
  let prev: { lat: number; lon: number } | undefined;
  for (const p of pts) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const ele = p.ele ?? (raw.length ? raw[raw.length - 1].ele : 0);
    if (prev) d += haversine(prev, p);
    if (raw.length && d === raw[raw.length - 1].d) continue;
    raw.push({ d, ele, lat: p.lat, lon: p.lon });
    prev = p;
  }
  if (raw.length < 2) throw new Error('No track points with positions found');
  return buildRoute(name, raw);
}

/** Parse GPX text (from Strava, Garmin Connect, Komoot...) into a route. */
export function parseGpx(name: string, xml: string): Route {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const pts = Array.from(doc.querySelectorAll('trkpt, rtept')).map((n) => {
    const eleText = n.querySelector('ele')?.textContent;
    return { lat: parseFloat(n.getAttribute('lat') ?? ''), lon: parseFloat(n.getAttribute('lon') ?? ''), ele: eleText ? parseFloat(eleText) : null };
  });
  return routeFromLatLon(name, pts);
}

/** Built-in original practice routes, generated from simple elevation shapes. */
function synthetic(name: string, lengthM: number, ele: (d: number) => number): Route {
  const raw: RoutePoint[] = [];
  for (let d = 0; d <= lengthM; d += 50) raw.push({ d, ele: ele(d) });
  return buildRoute(name, raw);
}

export const BUILT_IN_ROUTES: Route[] = [
  synthetic('Valley Loop (flat, 15 km)', 15000, (d) => 20 + 3 * Math.sin(d / 900)),
  synthetic('Rolling Downs (20 km)', 20000, (d) => 60 + 25 * Math.sin(d / 1400) + 10 * Math.sin(d / 430)),
  synthetic('Beacon Hill Climb (6 km, ~6%)', 6000, (d) => 100 + Math.min(d, 5500) * 0.06 + 8 * Math.sin(d / 300)),
  synthetic('Ridge Intervals (12 km)', 12000, (d) => 50 + 40 * Math.max(0, Math.sin(d / 800)) ** 2),
];

/** A route from a Garmin (or any) .FIT activity file: GPS positions and altitude from its records. */
export async function parseFit(name: string, bytes: Uint8Array): Promise<Route> {
  const { Decoder, Stream } = await import('@garmin/fitsdk');
  const dec = new Decoder(Stream.fromByteArray(bytes));
  if (!dec.isFIT()) throw new Error("That isn't a .FIT file");
  const { messages } = dec.read();
  const semi = 180 / 2 ** 31;
  const recs = (messages.recordMesgs ?? []) as { positionLat?: number; positionLong?: number; enhancedAltitude?: number; altitude?: number }[];
  const pts = recs.filter((r) => r.positionLat !== undefined && r.positionLong !== undefined)
    .map((r) => ({ lat: r.positionLat! * semi, lon: r.positionLong! * semi, ele: r.enhancedAltitude ?? r.altitude ?? null }));
  if (pts.length < 2) throw new Error('This .FIT file has no GPS track (indoor activities have none).');
  return routeFromLatLon(name, pts);
}
