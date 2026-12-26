// The game world's ground: an original, stylised landscape built around the route's real shape and hills.
import * as THREE from 'three';
import { elevationAt, positionAt, type Route } from '../../sim/route';
import { fbm, rand } from '../../sim/noise';
import { landHeight, woodland } from '../../sim/coast';

export { fbm, rand };
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The road: points every 4 m in local metres (x east, z south, y up), smoothed. */
export interface Road { xs: Float32Array; zs: Float32Array; ys: Float32Array; step: number; n: number; grid: Map<number, number[]>; coarse: number[];
  /** The British coast has its own designed landscape instead of the generated hills. */
  coast: boolean;
  /** The Thames through London has real buildings and embankments, and flat water. */
  thames: boolean }

/** Smooth regional height: inverse-distance blend of road heights, so far-off ground has no steps. */
function regional(r: Road, x: number, z: number) {
  let sw = 0, sh = 0;
  for (const i of r.coarse) { const dx = r.xs[i] - x, dz = r.zs[i] - z, w = 1 / (dx * dx + dz * dz + 400); sw += w; sh += w * r.ys[i]; }
  return sh / sw;
}
const CELL = 50;
const cellKey = (x: number, z: number) => x * 65536 + z;

export function buildRoad(route: Route): Road {
  const step = 4, n = Math.max(2, Math.floor(route.lengthM / step) + 1);
  const p0 = positionAt(route, 0)!;
  const mLat = 111320, mLon = 111320 * Math.cos((p0.lat * Math.PI) / 180);
  const rx = new Float32Array(n), rz = new Float32Array(n), ry = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const d = Math.min(route.lengthM, i * step), p = positionAt(route, d)!;
    rx[i] = (p.lon - p0.lon) * mLon; rz[i] = -(p.lat - p0.lat) * mLat; ry[i] = elevationAt(route, d);
  }
  // Smooth GPS wobble (±12 m) and height (±24 m) so the road flows. The designed routes are loops, so there the ends run into each other.
  const loop = !!route.world, at = (i: number) => (loop ? (i + n) % n : Math.min(n - 1, Math.max(0, i)));
  const sm = (src: Float32Array, k: number) => { const out = new Float32Array(n); let acc = 0; const w = 2 * k + 1;
    for (let i = -k; i <= k; i++) acc += src[at(i)];
    for (let i = 0; i < n; i++) { out[i] = acc / w; acc += src[at(i + k + 1)] - src[at(i - k)]; } return out; };
  const xs = sm(rx, 3), zs = sm(rz, 3), ys = sm(ry, 6);
  if (loop) for (const a of [xs, zs, ys]) a[n - 1] = a[0];
  const grid = new Map<number, number[]>();
  for (let i = 0; i < n; i++) { const k = cellKey(Math.floor(xs[i] / CELL), Math.floor(zs[i] / CELL)); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(i); }
  const coarse: number[] = []; const cs = Math.max(25, Math.ceil(n / 500)); for (let i = 0; i < n; i += cs) coarse.push(i);
  return { xs, zs, ys, step, n, grid, coarse, coast: route.world === 'coast', thames: route.world === 'thames' };
}

export interface Nearest { dist: number; h: number; i: number }
// Height and woodland are usually asked for at the same spot, one after the other.
let lastRoad: Road | null = null, lastX = 0, lastZ = 0, last: Nearest = { dist: 0, h: 0, i: 0 };
/** Nearest road point to (x, z): distance and road height there. */
export function nearest(r: Road, x: number, z: number): Nearest {
  if (r !== lastRoad || x !== lastX || z !== lastZ) { last = search(r, x, z); lastRoad = r; lastX = x; lastZ = z; }
  return last;
}
function search(r: Road, x: number, z: number): Nearest {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best = Infinity, bi = 0;
  for (let ring = 0; ring <= 6; ring++) {
    for (let gx = cx - ring; gx <= cx + ring; gx++) for (let gz = cz - ring; gz <= cz + ring; gz++) {
      if (ring && Math.abs(gx - cx) !== ring && Math.abs(gz - cz) !== ring) continue;
      const a = r.grid.get(cellKey(gx, gz)); if (!a) continue;
      for (const i of a) { const dx = r.xs[i] - x, dz = r.zs[i] - z, d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } }
    }
    if (best < (ring * CELL) ** 2) break;
  }
  if (best === Infinity) for (const i of r.coarse) { const dx = r.xs[i] - x, dz = r.zs[i] - z, d = dx * dx + dz * dz; if (d < best) { best = d; bi = i; } }
  return { dist: Math.sqrt(best), h: r.ys[bi], i: bi };
}

/** Ground height: flat at the road, rolling hills and valleys further out. */
export function heightAt(r: Road, x: number, z: number) {
  const n = nearest(r, x, z);
  if (r.coast) {
    const h = landHeight(x, z, { dist: n.dist, h: n.h, around: n.dist > 40 ? regional(r, x, z) : n.h });
    return { h, dist: n.dist, road: h };
  }
  const w = smooth(7, 50, n.dist);
  const base = n.dist < 40 ? n.h : n.h + (regional(r, x, z) - n.h) * smooth(40, 220, n.dist);
  const amp = Math.min(110, 6 + n.dist * 0.3);
  const hills = (fbm(x / 700, z / 700) - 0.45) * amp + (fbm(x / 90, z / 90, 2) - 0.5) * 6 * w;
  return { h: base - 0.3 + w * hills, dist: n.dist, road: base };
}

/** How wooded a spot is, 0 to 1. */
export function woodAt(r: Road, x: number, z: number) {
  if (!r.coast) return fbm(x / 260 + 3, z / 260 - 5, 3);
  const n = nearest(r, x, z);
  return woodland(x, z, n.i * r.step, n.dist);
}

/** Turns a distance along the route into a spot on the road and the direction of travel. */
export function roadPlace(road: Road, d: number) {
  const f = Math.max(0, Math.min(road.n - 1.001, d / road.step)), i = Math.floor(f), t = f - i;
  const pos = new THREE.Vector3(road.xs[i] + (road.xs[i + 1] - road.xs[i]) * t, road.ys[i] + (road.ys[i + 1] - road.ys[i]) * t + 0.06, road.zs[i] + (road.zs[i + 1] - road.zs[i]) * t);
  const a = Math.max(0, i - 2), b = Math.min(road.n - 1, i + 3);
  return { pos, fwd: new THREE.Vector3(road.xs[b] - road.xs[a], 0, road.zs[b] - road.zs[a]).normalize() };
}

const C = (h: number) => new THREE.Color(h);
const GRASS_A = C(0x76c25a), GRASS_B = C(0xa5d46a), DRY = C(0xc9d57a), ROCK = C(0x9a948c), SNOW = C(0xf4f7fb), VERGE = C(0xcdbb8a), SAND = C(0xe7d6a2);

/** A square patch of ground centred on (cx, cz). */
export function buildPatch(r: Road, cx: number, cz: number, size: number, res: number, drop = 0) {
  const seg = Math.round(size / res);
  const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx, z = pos.getZ(i) + cz;
    const t = heightAt(r, x, z);
    pos.setXYZ(i, x, t.h - drop, z);
    const rel = t.h - t.road, n = fbm(x / 140, z / 140, 3);
    c.copy(GRASS_A).lerp(GRASS_B, n).lerp(DRY, Math.max(0, fbm(x / 400 + 9, z / 400, 2) - 0.6) * 1.5);
    if (r.coast && t.h < 3) c.copy(SAND);
    if (t.dist < 7.5 && t.dist > 3.8) c.copy(VERGE);
    if (rel < -18) c.lerp(SAND, Math.min(1, (-rel - 18) / 10));
    if (rel > 55) c.lerp(ROCK, Math.min(1, (rel - 55) / 25));
    if (rel > 95) c.lerp(SNOW, Math.min(1, (rel - 95) / 15));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // Steep ground shows rock.
  const nor = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < nor.count; i++) { const s = 1 - nor.getY(i); if (s > 0.25) { c.fromArray(col, i * 3).lerp(ROCK, Math.min(1, (s - 0.25) * 3)); col.set([c.r, c.g, c.b], i * 3); } }
  return g;
}

/** The road surface as one ribbon along the whole route. */
export function buildRoadMesh(r: Road, width = 7) {
  const verts: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (let i = 0; i < r.n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(r.n - 1, i + 1);
    let dx = r.xs[b] - r.xs[a], dz = r.zs[b] - r.zs[a]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const nx = -dz * width / 2, nz = dx * width / 2, y = r.ys[i] + 0.05;
    verts.push(r.xs[i] + nx, y, r.zs[i] + nz, r.xs[i] - nx, y, r.zs[i] - nz);
    const v = (i * r.step) / 14; uvs.push(0, v, 1, v);
    if (i < r.n - 1) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export function roadTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const x = c.getContext('2d')!;
  x.fillStyle = '#4b4f57'; x.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 1800; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.08})`; x.fillRect(Math.random() * 128, Math.random() * 256, 2, 2); }
  x.fillStyle = '#f4f4f0'; x.fillRect(5, 0, 4, 256); x.fillRect(119, 0, 4, 256);
  x.fillStyle = '#ffd24a'; x.fillRect(62, 0, 4, 140);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
