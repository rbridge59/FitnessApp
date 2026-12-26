// Real buildings for the Thames route, from public/models/london.bin (made by scripts/routes/thames_london.py,
// which describes the file). Walls are drawn with windows by the shader, so a building is only a few triangles.
import * as THREE from 'three';
import { patch, type Shared } from './glsl';

type P = [number, number]; // x east, y north
interface Solid { style: number; top: number; low: number; roof: number; rise: number; turn: number; wall: THREE.Color; cover: THREE.Color; rings: P[][] }
export interface City { solids: Solid[]; trees: { x: number; z: number }[]; greens: P[][] }

export function readCity(buf: ArrayBuffer): City {
  const s = new Int16Array(buf), u = new Uint16Array(buf); let i = 0;
  const ring = () => Array.from({ length: u[i++] }, (): P => [s[i++] / 4, s[i++] / 4]);
  const colour = () => { const v = u[i++]; return new THREE.Color().setRGB((v >> 11) / 31, ((v >> 5) & 63) / 63, (v & 31) / 31, THREE.SRGBColorSpace); };
  const solids = Array.from({ length: u[i++] }, (): Solid => ({ style: s[i++], top: s[i++] / 10, low: s[i++] / 10, roof: s[i++], rise: s[i++] / 10, turn: s[i++], wall: colour(), cover: colour(), rings: Array.from({ length: u[i++] }, ring) }));
  const trees = Array.from({ length: u[i++] }, () => ({ x: s[i++] / 4, z: -s[i++] / 4 }));
  return { solids, trees, greens: Array.from({ length: u[i++] }, ring) };
}

let loading: Promise<City> | null = null;
/** Fetches the city once and keeps it. */
export function loadCity(): Promise<City> {
  loading ??= fetch('/models/london.bin').then((r) => { if (!r.ok) throw new Error(`City model: ${r.status}`); return r.arrayBuffer(); }).then(readCity);
  loading.catch(() => { loading = null; });
  return loading;
}

const GLASS = 3, GOTHIC = 5; // the others: 0 stone, 1 brick, 2 concrete, 4 plain
const PYRAMID = 1, DOME = 2, GABLE = 3, ROUND = 4, HIP = 5, MANSARD = 6, SKILLION = 7;
const area = (r: P[]) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };

/** The part of a ring where f ≥ 0, for f linear across the ground. */
function clip(r: P[], f: (p: P) => number): P[] {
  const out: P[] = [];
  r.forEach((p, i) => { const q = r[(i + 1) % r.length], a = f(p), b = f(q); if (a >= 0) out.push(p); if (a * b < 0) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } });
  return out;
}

/** Collects triangles for one square of the city. */
class Block {
  pos: number[] = []; nor: number[] = []; col: number[] = []; win: number[] = []; idx: number[] = [];
  /** win: how many window bays along, how many floors up, wall style (-1 for a roof), and a number that tells buildings apart. */
  point(x: number, h: number, y: number, n: number[], c: THREE.Color, w: number[]) { this.pos.push(x, h, -y); this.nor.push(n[0], n[1], -n[2]); this.col.push(c.r, c.g, c.b); this.win.push(...w); return this.pos.length / 3 - 1; }
  tri(a: number[], b: number[], c: number[], col: THREE.Color, w: number[]) { // each corner is x, height, y
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n); if (l < 1e-6) return;
    const flip = n[1] < 0; n = n.map((k) => (flip ? -k : k) / l);
    const [i, j, k] = [a, b, c].map((p) => this.point(p[0], p[1], p[2], n, col, w)); this.face(i, j, k);
  }
  /** Adds a triangle, turned so its front is the side its normals point to. */
  face(i: number, j: number, k: number) {
    const p = (q: number) => [this.pos[q * 3], this.pos[q * 3 + 1], this.pos[q * 3 + 2]], a = p(i), b = p(j), c = p(k), u = b.map((v, q) => v - a[q]), v = c.map((w, q) => w - a[q]);
    const d = (u[1] * v[2] - u[2] * v[1]) * this.nor[i * 3] + (u[2] * v[0] - u[0] * v[2]) * this.nor[i * 3 + 1] + (u[0] * v[1] - u[1] * v[0]) * this.nor[i * 3 + 2];
    if (d >= 0) this.idx.push(i, j, k); else this.idx.push(i, k, j);
  }
  cap(rings: P[][], h: (p: P) => number, col: THREE.Color, w: number[]) {
    const v = (r: P[]) => r.map(([x, y]) => new THREE.Vector2(x, y)), flat = rings.flat(); if (rings[0].length < 3) return;
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v(rings[0]), rings.slice(1).map(v))) { const q = [flat[a], flat[b], flat[c]]; if (q.every(Boolean)) { const [d, e, f] = q.map((p) => [p[0], h(p), p[1]]); this.tri(d, e, f, col, w); } }
  }
  geometry() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3)); g.setAttribute('aWin', new THREE.Float32BufferAttribute(this.win, 4)); g.setIndex(this.idx); return g;
  }
}

/** One building: walls all round, then whichever roof it has. */
function raise(b: Block, s: Solid, seed: number) {
  const rings = s.rings.filter((r) => r.length > 2).map((r, i) => (area(r) > 0 === (i === 0) ? r : [...r].reverse())); if (!rings.length || s.top - s.low < 0.05) return;
  const outer = rings[0], eaves = s.top - s.rise, n = outer.length, cx = outer.reduce((a, p) => a + p[0], 0) / n, cy = outer.reduce((a, p) => a + p[1], 0) / n;
  const roof = [0, 0, -1, seed], bayW = s.style === GLASS ? 1.6 : s.style === GOTHIC ? 1.5 : 3.1, floorH = s.style === GOTHIC ? 5.2 : s.style === GLASS ? 3.8 : 3.5;
  // Which way the slopes run: along the longest side, unless the map says.
  let ax = 1, ay = 0, best = 0; for (let i = 0; i < n; i++) { const p = outer[i], q = outer[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best) { best = l; ax = (q[0] - p[0]) / l; ay = (q[1] - p[1]) / l; } }
  if (s.turn === 1000) [ax, ay] = [-ay, ax]; else if (s.turn >= 0) { const a = (s.turn * Math.PI) / 180; if (s.roof === SKILLION) { ax = -Math.cos(a); ay = Math.sin(a); } else { ax = Math.cos(a); ay = -Math.sin(a); } }
  const across = (p: P) => -p[0] * ay + p[1] * ax, ds = outer.map(across), d0 = Math.min(...ds), d1 = Math.max(...ds), mid = (d0 + d1) / 2, half = Math.max(0.01, (d1 - d0) / 2);

  // The height of the roof above a spot, for roofs that the walls run up to.
  let height: ((p: P) => number) | null = null, cuts: number[] = [];
  if (s.rise > 0) {
    if (s.roof === GABLE) { height = (p) => eaves + s.rise * (1 - Math.abs(across(p) - mid) / half); cuts = [mid]; }
    if (s.roof === ROUND) { cuts = [-0.9, -0.6, -0.2, 0.2, 0.6, 0.9].map((k) => mid + k * half); const all = [d0, ...cuts, d1], arc = (d: number) => s.rise * Math.sqrt(Math.max(0, 1 - ((d - mid) / half) ** 2)); height = (p) => { const d = across(p); let i = 0; while (i < all.length - 2 && d > all[i + 1]) i++; const t = (d - all[i]) / Math.max(1e-6, all[i + 1] - all[i]); return eaves + arc(all[i]) * (1 - t) + arc(all[i + 1]) * t; }; }
    // With no direction given, a lean-to slopes along its own axis; a full turn below makes the mapped side the low one.
    if (s.roof === SKILLION) height = (p) => eaves + (s.rise * (s.turn >= 0 && s.turn < 1000 ? 1 - (skew(p) - k0) / (k1 - k0) : (across(p) - d0) / (2 * half)));
  }
  const a = (s.turn * Math.PI) / 180, skew = (p: P) => p[0] * Math.sin(a) + p[1] * Math.cos(a), ks = outer.map(skew), k0 = Math.min(...ks), k1 = Math.max(k0 + 0.01, ...ks);

  const wallTop = height ?? (() => (s.rise > 0 && s.roof && !(rings.length > 1 && s.roof >= HIP) ? eaves : s.top)), floors = Math.max(1, Math.round((s.top - s.low) / floorH)), perM = floors / (s.top - s.low);
  for (const r of rings) {
    let run = 0;
    r.forEach((p, i) => {
      const q = r[(i + 1) % r.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 0.02) return;
      const nx = (q[1] - p[1]) / l, ny = -(q[0] - p[0]) / l, bays = l > 2.3 ? Math.max(1, Math.round(l / bayW)) : l / bayW, u0 = l > 2.3 ? 0 : run; run = l > 2.3 ? 0 : run + bays;
      // Split the wall where the roof above it changes slope.
      const ts = [0, ...cuts.map((c) => (c - across(p)) / (across(q) - across(p))).filter((t) => t > 0.001 && t < 0.999).sort((x, y) => x - y), 1];
      let last: number[] | null = null;
      for (const t of ts) {
        const x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, h = Math.max(s.low, wallTop([x, y])), w = (v: number) => [u0 + bays * t, (v - s.low) * perM, s.style, seed];
        const now = [b.point(x, s.low, y, [nx, 0, ny], s.wall, w(s.low)), b.point(x, h, y, [nx, 0, ny], s.wall, w(h))];
        if (last) { b.face(last[0], now[0], now[1]); b.face(last[0], now[1], last[1]); } last = now;
      }
    });
  }
  if (s.low > 5) b.cap(rings, () => s.low, s.wall, roof); // underside of anything raised up

  if (height) { const edges = [-Infinity, ...cuts, Infinity]; for (let i = 0; i < edges.length - 1; i++) { let r = outer; if (edges[i] > -Infinity) r = clip(r, (p) => across(p) - edges[i]); if (edges[i + 1] < Infinity) r = clip(r, (p) => edges[i + 1] - across(p)); if (r.length > 2) b.cap([r, ...(cuts.length ? [] : rings.slice(1))], height, s.cover, roof); } return; }
  // Buildings round a courtyard keep it, under a flat roof.
  if (!s.rise || !s.roof || (rings.length > 1 && s.roof >= HIP)) { b.cap(rings, () => s.top, s.cover, roof); return; }
  // Roofs that draw in towards the middle, as rings of shrinking size.
  const step = (k0: number, h0: number, k1: number, h1: number) => outer.forEach((p, i) => { const q = outer[(i + 1) % n], at = (r: P, k: number, h: number) => [cx + (r[0] - cx) * k, h, cy + (r[1] - cy) * k]; b.tri(at(p, k0, h0), at(q, k0, h0), at(q, k1, h1), s.cover, roof); if (k1 > 0.001) b.tri(at(p, k0, h0), at(q, k1, h1), at(p, k1, h1), s.cover, roof); });
  if (s.roof === DOME) { const N = 7; for (let i = 0; i < N; i++) { const t0 = (i / N) * Math.PI / 2, t1 = ((i + 1) / N) * Math.PI / 2; step(Math.cos(t0), eaves + s.rise * Math.sin(t0), i === N - 1 ? 0 : Math.cos(t1), eaves + s.rise * Math.sin(t1)); } return; }
  if (s.roof === HIP && n === 4) {
    const i = Math.hypot(outer[1][0] - outer[0][0], outer[1][1] - outer[0][1]) > Math.hypot(outer[2][0] - outer[1][0], outer[2][1] - outer[1][1]) ? 1 : 0, c = [0, 1, 2, 3].map((k) => outer[(k + i) % 4]); // c0-c1 and c2-c3 are the short ends
    const m = (p: P, q: P): P => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], e0 = m(c[0], c[1]), e1 = m(c[2], c[3]), l = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]), k = Math.min(0.45, Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / 2 / l), at = (t: number) => [e0[0] + (e1[0] - e0[0]) * t, s.top, e0[1] + (e1[1] - e0[1]) * t], g = (p: P) => [p[0], eaves, p[1]], r0 = at(k), r1 = at(1 - k);
    b.tri(g(c[0]), g(c[1]), r0, s.cover, roof); b.tri(g(c[2]), g(c[3]), r1, s.cover, roof); b.tri(g(c[1]), g(c[2]), r1, s.cover, roof); b.tri(g(c[1]), r1, r0, s.cover, roof); b.tri(g(c[3]), g(c[0]), r0, s.cover, roof); b.tri(g(c[3]), r0, r1, s.cover, roof); return;
  }
  if (s.roof === MANSARD || s.roof === HIP) { step(1, eaves, 0.8, s.top); b.cap([outer.map(([x, y]): P => [cx + (x - cx) * 0.8, cy + (y - cy) * 0.8])], () => s.top, s.cover, roof); return; }
  if (s.roof === PYRAMID) step(1, eaves, 0, s.top); else b.cap(rings, () => s.top, s.cover, roof);
}

/** Walls with windows, worked out from the bay and floor each spot is in. */
function wallMaterial(shared: Shared, dark: boolean) {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), shared, {
    key: 'city', uniforms: { uDark: { value: dark ? 1 : 0 } },
    vertexHead: 'attribute vec4 aWin; varying vec4 vWin;', vertex: { begin_vertex: '#include <begin_vertex>\nvWin = aWin;' },
    fragmentHead: `varying vec4 vWin; uniform float uDark; float pane = 0.0; float shine = 0.0; vec3 lit = vec3(0.0);
      float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float band(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }`,
    fragment: {
      color_fragment: `#include <color_fragment>
      { float n = texture2D(uNoise, vec2((vW.x + vW.z) / 9.0, vW.y / 13.0)).g, fine = texture2D(uNoise, vec2((vW.x - vW.z) / 1.7, vW.y / 1.3)).g, streak = texture2D(uNoise, vec2((vW.x + vW.z) / 2.3, vW.y / 60.0)).b;
        float st = floor(vWin.z + 0.5); vec2 id = floor(vWin.xy), f = fract(vWin.xy), w = fwidth(vWin.xy) * 0.75; float away = max(w.x, w.y), near = 1.0 - smoothstep(0.25, 0.7, away);
        if (st < -0.5) { // roofs
          diffuseColor.rgb *= 0.72 + 0.35 * texture2D(uNoise, vW.xz / 14.0).g + 0.2 * texture2D(uNoise, vW.xz / 1.9).g;
        } else {
          vec4 q = vec4(0.27, 0.73, 0.2, 0.78); vec3 frame = diffuseColor.rgb * 1.12; vec3 glassy = vec3(0.045, 0.06, 0.075); float has = 1.0;
          if (st > 0.5 && st < 1.5) { // brick
            q = vec4(0.3, 0.7, 0.24, 0.74); vec2 b = vec2(vW.x + vW.z, vW.y) * vec2(4.4, 13.3); b.x += mod(floor(b.y), 2.0) * 0.5; vec2 g = fract(b); float close = smoothstep(26.0, 7.0, length(vViewPosition));
            diffuseColor.rgb *= mix(1.0, (0.78 + 0.4 * hash2(floor(b))) * (0.62 + 0.38 * step(0.07, g.x) * step(0.13, g.y)), close); frame = vec3(0.62, 0.6, 0.55);
          } else if (st > 1.5 && st < 2.5) q = vec4(0.05, 0.95, 0.30, 0.80);
          else if (st > 2.5 && st < 3.5) { q = vec4(0.05, 0.95, 0.05, 0.95); glassy = mix(diffuseColor.rgb * 0.32, diffuseColor.rgb * 0.55, hash2(id + vWin.w)); }
          else if (st > 3.5 && st < 4.5) has = 0.0;
          else if (st > 4.5) { q = vec4(0.30, 0.70, 0.12, 0.80); float rib = band(f.x, 0.42, 0.58, w.x + 0.03); frame = diffuseColor.rgb * 0.75; diffuseColor.rgb *= mix(1.0, 0.72 + 0.5 * smoothstep(0.0, 0.16, abs(f.x - 0.02)) * smoothstep(0.0, 0.05, f.y) , near); diffuseColor.rgb *= 1.0 - 0.15 * rib * near; }
          
          float win = band(f.x, q.x, q.y, w.x + 0.01) * band(f.y, q.z, q.w, w.y + 0.01) * has, rim = band(f.x, q.x - 0.05, q.y + 0.05, w.x + 0.01) * band(f.y, q.z - 0.05, q.w + 0.05, w.y + 0.01) * has;
          float cover = (q.y - q.x) * (q.w - q.z) * has; // what share of the wall is window, for when they are too small to see
          float bars = st < 1.5 ? max(band(f.x, 0.485, 0.515, w.x), band(f.y, 0.475, 0.505, w.y)) : st < 2.5 ? band(fract(f.x * 2.0), 0.96, 1.0, w.x) : 0.0;
          diffuseColor.rgb *= (0.76 + 0.24 * n + 0.18 * fine) * (1.0 - 0.28 * smoothstep(0.45, 0.8, streak));
          if (st < 2.5 && has > 0.5) diffuseColor.rgb *= 1.0 - 0.22 * near * band(f.y, 0.0, 0.05, w.y + 0.01); // a ledge at each floor
          diffuseColor.rgb = mix(diffuseColor.rgb, frame, (rim - win) * near); win = mix(cover, win * (1.0 - 0.75 * bars), near); pane = win; shine = st > 2.5 && st < 3.5 ? 1.0 : 0.55;
          diffuseColor.rgb = mix(diffuseColor.rgb, glassy, win);
          float on = step(0.55, hash2(id + vWin.w * 7.1)); lit = uDark * win * mix(0.45, on, near) * mix(vec3(1.0, 0.62, 0.28), vec3(0.9, 0.9, 0.8), step(0.7, hash2(id.yx + vWin.w))) * 0.75;
        }
        // The city's landmarks are floodlit after dark.
        if (uDark > 0.5 && st > 3.5) lit += diffuseColor.rgb * vec3(1.0, 0.72, 0.42) * 0.55 * smoothstep(90.0, 5.0, vW.y);
        diffuseColor.rgb *= 1.0 - 0.25 * uWet; }`,
      roughnessmap_fragment: 'float roughnessFactor = mix(roughness, 0.06, pane);',
      metalnessmap_fragment: 'float metalnessFactor = pane * shine * 0.75;',
      emissivemap_fragment: '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lit;',
    },
  });
}

export function createCity(scene: THREE.Scene, city: City, shared: Shared, dark: boolean) {
  const SIZE = 420, blocks = new Map<string, Block>(), mat = wallMaterial(shared, dark);
  city.solids.forEach((s, i) => { const p = s.rings[0]?.[0]; if (!p) return; const k = `${Math.floor(p[0] / SIZE)},${Math.floor(p[1] / SIZE)}`; let b = blocks.get(k); if (!b) blocks.set(k, (b = new Block())); raise(b, s, i % 997); });
  for (const b of blocks.values()) { const m = new THREE.Mesh(b.geometry(), mat); m.castShadow = m.receiveShadow = true; scene.add(m); }
  return { dispose() { mat.dispose(); } };
}
