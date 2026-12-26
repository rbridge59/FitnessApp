// The British coast showcase ride. The road, shoreline, river and landmarks come from
// shared/routes/british-coast.json, which the game engine version reads too. This file turns that into
// a route to ride and the shape of the land around it. Units are metres: x east, z south, y up, sea level 0,
// with the start line at the origin (the file has y pointing north, so z = -y).
import data from '../../shared/routes/british-coast.json';
import { fbm } from './noise';
import { buildRoute, type Route } from './route';

export const COAST_ID = 'british-coast';
export type Zone = 'beach' | 'cliffs' | 'downs' | 'woods' | 'river' | 'farmland' | 'village';
export const COAST = {
  lengthM: data.lengthM, bridges: data.bridges, riverWidth: data.river.widthM,
  landmarks: Object.fromEntries(data.landmarks.map((l) => [l.type, { x: l.x, z: -l.y }])) as Record<'lighthouse' | 'harbour' | 'pier' | 'church' | 'windmill' | 'castle_ruin', { x: number; z: number }>,
  zones: data.zones as { type: Zone; from: number; to: number }[],
};

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Which kind of scenery the road passes at a distance along it. */
export function zoneAt(d: number): Zone {
  const p = ((d % COAST.lengthM) + COAST.lengthM) % COAST.lengthM;
  return (COAST.zones.find((z) => (z.from <= z.to ? p >= z.from && p < z.to : p >= z.from || p < z.to)) ?? COAST.zones[0]).type;
}

// The shoreline runs steadily west to east, so it can be looked up by x.
const shore = data.coastline.map(([x, y]) => [x, -y]);
/** The z of the shoreline at x (land is at smaller z), with a little natural wobble. */
export function shoreZ(x: number) {
  let a = 0, b = shore.length - 1;
  if (x <= shore[0][0]) return shore[0][1]; if (x >= shore[b][0]) return shore[b][1];
  while (b - a > 1) { const m = (a + b) >> 1; if (shore[m][0] <= x) a = m; else b = m; }
  const wobble = 9 * Math.sin(x / 47) + 5 * Math.sin(x / 19 + 2);
  return mix(shore[a][1], shore[b][1], (x - shore[a][0]) / (shore[b][0] - shore[a][0])) + wobble * smooth(1150, 1500, x);
}
/** Distance inland from the shore (negative out at sea). */
export function inland(x: number, z: number) {
  const slope = (shoreZ(x + 8) - shoreZ(x - 8)) / 16;
  return (shoreZ(x) - z) / Math.sqrt(1 + slope * slope);
}

/** The river, from the hills to the sea, with the height of its surface. */
export const RIVER = data.river.path.map(([x, y]) => ({ x, z: -y, level: 0.15 + 4.6 * smooth(0, 1060, y) + 12 * smooth(1060, 3600, y) }));
/** Distance to the middle of the river, and the water level there. */
export function river(x: number, z: number) {
  let best = 1e12, level = 0;
  if (x < 700 || x > 2900) return { dist: 1e6, level };
  for (let i = 1; i < RIVER.length; i++) {
    const a = RIVER[i - 1], b = RIVER[i];
    if (Math.abs(a.z - z) > 420) continue;
    const dx = b.x - a.x, dz = b.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz))), px = a.x + dx * t - x, pz = a.z + dz * t - z, d = px * px + pz * pz;
    if (d < best) { best = d; level = mix(a.level, b.level, t); }
  }
  return { dist: Math.sqrt(best), level };
}

/** What `landHeight` needs to know about the road: how far off it is, its height there, and the typical road height nearby. */
export interface NearRoad { dist: number; h: number; around: number }
/** Height of the ground: the road's own height beside it, chalk cliffs or beach at the shore, hills inland. */
export function landHeight(x: number, z: number, road: NearRoad) {
  const s = inland(x, z), off = road.dist;
  let h = mix(road.h, road.around, smooth(40, 260, off));
  h += (fbm(x / 640 + 7, z / 640 + 2, 4) - 0.46) * 105 * smooth(60, 900, off) + (fbm(x / 95, z / 95, 2) - 0.5) * 7 * smooth(9, 90, off);
  h += 34 * smooth(900, 2600, off) * smooth(200, 1500, s);
  h = Math.max(h, 2.6 + 3 * smooth(30, 200, s));
  // High land ends in a sheer cliff, low land slopes down to a beach.
  const high = smooth(9, 22, h), rough = fbm(x / 21, z / 21, 3) - 0.5;
  const face = smooth(0, 9 + 9 * rough, s - 5 - 7 * rough), beach = smooth(0, 64, s);
  h = s <= 0 ? 0 : mix(h * beach, 1.1 * smooth(0, 5, s) + (h - 1.1) * face, high);
  // The road bed is level; the ground meets it at the edges.
  h = mix(road.h - 0.3, h, smooth(6.2, 34, off));
  if (s < 0) h = Math.min(h, -13 * smooth(0, 150, -s) - 0.5 * smooth(0, 5, -s));
  const r = river(x, z), half = COAST.riverWidth / 2;
  if (r.dist < 130) {
    const bank = r.level + 1.3 + 1.2 * rough;
    h = Math.min(h, mix(bank, Math.max(bank, h), smooth(half + 5, 75, r.dist)));
    h = Math.min(h, mix(r.level - 1.6, 1e3, smooth(half - 1, half + 5.5, r.dist) ** 6)); // the channel
  }
  return h;
}

/** Places kept clear of trees: [x, z, radius]. */
const CLEARINGS: [number, number, number][] = [[-120, -190, 330], [250, 0, 300], [COAST.landmarks.church.x, COAST.landmarks.church.z, 150], [COAST.landmarks.windmill.x, COAST.landmarks.windmill.z, 70], [COAST.landmarks.castle_ruin.x, COAST.landmarks.castle_ruin.z, 90]];
const WOODY: Record<Zone, number> = { beach: -0.15, cliffs: -0.4, downs: -0.17, woods: 0.3, river: 0.02, farmland: -0.04, village: -0.1 };
/** How wooded a spot is (above about 0.5 is a wood). `d` is the distance along the road of its nearest point. */
export function woodland(x: number, z: number, d: number, off: number) {
  const near = (WOODY[zoneAt(d - 45)] + WOODY[zoneAt(d)] + WOODY[zoneAt(d + 45)]) / 3;
  let f = fbm(x / 260 + 3, z / 260 - 5, 3) + near * (1 - smooth(180, 520, off));
  f *= smooth(70, 330, inland(x, z)) * smooth(9, 26, river(x, z).dist);
  for (const [cx, cz, r] of CLEARINGS) f *= smooth(r * 0.75, r * 1.2, Math.hypot(x - cx, z - cz));
  return f;
}

let route: Route | null = null;
export function coastRoute(): Route {
  route ??= { ...buildRoute('British coast', data.points.map((p) => ({ d: p.d, ele: p.z, lat: p.lat, lon: p.lon })), 10, 0), world: 'coast' };
  return route;
}
