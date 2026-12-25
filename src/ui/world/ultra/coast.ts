// What stands along the British coast route: the harbour village, beach huts, pier, lighthouse, church, windmill,
// castle ruin, bridges and boats. All built here from simple shapes, joined by material so it stays quick to draw.
import * as THREE from 'three';
import { COAST, inland, RIVER, river, shoreZ, zoneAt } from '../../../sim/coast';
import { heightAt, nearest, rand, roadPlace, type Road } from '../terrain';
import { patch, type Shared } from './glsl';
import { stoneMaterial } from './road';

type Key = 'plaster' | 'trim' | 'glass' | 'roof' | 'stone' | 'timber' | 'metal' | 'lamp' | 'cloth';
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Gathers coloured shapes, grouped by material and by 250 m square so that out-of-sight ones are skipped. */
class Pile {
  private sets = new Map<string, { key: Key; pos: number[]; nor: number[]; col: number[]; uv: number[] }>();
  at = new THREE.Matrix4(); private c = new THREE.Color(); private v = V(0, 0, 0); private n3 = new THREE.Matrix3();
  /** Everything added next is placed relative to this spot, turned by `yaw`. */
  place(p: THREE.Vector3, yaw = 0, roll = 0) { this.at.makeRotationFromEuler(new THREE.Euler(0, yaw, roll)).setPosition(p); return this; }
  add(key: Key, g: THREE.BufferGeometry, colour: number, local?: THREE.Matrix4) {
    const m = local ? this.at.clone().multiply(local) : this.at, geo = g.index ? g.toNonIndexed() : g, p = geo.attributes.position as THREE.BufferAttribute, n = geo.attributes.normal as THREE.BufferAttribute, uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
    const id = `${key}:${Math.floor(this.at.elements[12] / 250)}:${Math.floor(this.at.elements[14] / 250)}`; let s = this.sets.get(id); if (!s) this.sets.set(id, (s = { key, pos: [], nor: [], col: [], uv: [] }));
    this.c.set(colour); this.n3.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) { this.v.fromBufferAttribute(p, i).applyMatrix4(m); s.pos.push(this.v.x, this.v.y, this.v.z); this.v.fromBufferAttribute(n, i).applyMatrix3(this.n3).normalize(); s.nor.push(this.v.x, this.v.y, this.v.z); s.col.push(this.c.r, this.c.g, this.c.b); s.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0); }
    return this;
  }
  box(key: Key, colour: number, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, rx = 0, rz = 0) { return this.add(key, new THREE.BoxGeometry(w, h, d), colour, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z)); }
  tube(key: Key, colour: number, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1 = r0, sides = 10) { const d = b.clone().sub(a), l = d.length(); return this.add(key, new THREE.CylinderGeometry(r1, r0, l, sides), colour, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(1, 1, 1))); }
  finish(scene: THREE.Scene, mats: Record<Key, THREE.Material>) {
    for (const s of this.sets.values()) {
      const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', s.pos, 3], ['normal', s.nor, 3], ['color', s.col, 3], ['uv', s.uv, 2]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
      const m = new THREE.Mesh(g, mats[s.key]); m.castShadow = s.key !== 'lamp'; m.receiveShadow = true; scene.add(m);
    }
  }
}

function materials(shared: Shared, dark: boolean): Record<Key, THREE.Material> {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o }), stone = stoneMaterial(shared); stone.vertexColors = true;
  const tint = (key: string, code: string, o: THREE.MeshStandardMaterialParameters) => patch(std(o), shared, { key, vertexHead: 'varying vec3 vNo;', vertex: { begin_vertex: '#include <begin_vertex>\nvNo = normal;' }, fragmentHead: 'varying vec3 vNo;', fragment: { color_fragment: `#include <color_fragment>\n{ ${code} }` } });
  return {
    // Painted walls with streaks and grime towards the ground.
    plaster: tint('plaster', 'float side = vW.x * 0.7 + vW.z * 0.7; float a = texture2D(uNoise, vec2(side / 5.0, vW.y / 9.0)).g, b = texture2D(uNoise, vec2(side / 1.1, vW.y / 1.3)).g, c = texture2D(uNoise, vec2(side / 1.6, vW.y / 24.0)).b; diffuseColor.rgb *= (0.74 + 0.22 * a + 0.12 * b) * vec3(1.05, 0.99, 0.88); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.58, 0.48), smoothstep(0.5, 0.75, c) * 0.4);', { roughness: 0.92 }),
    // Overlapping slates or tiles, in rows up the slope.
    roof: tint('roof', 'float row = vW.y * 5.2, r = floor(row), q = (abs(vNo.x) > abs(vNo.z) ? vW.z : vW.x) * 3.4 + mod(r, 2.0) * 0.5, h = fract(sin(dot(vec2(floor(q), r), vec2(12.9, 78.2))) * 43758.5), far = smoothstep(140.0, 40.0, length(vViewPosition)); float gap = smoothstep(0.0, 0.10, min(fract(q), 1.0 - fract(q))) * smoothstep(0.0, 0.16, fract(row)); diffuseColor.rgb *= mix(0.85, (0.68 + 0.5 * h) * (0.45 + 0.55 * gap), far); float moss = texture2D(uNoise, vW.xz / 4.0).b; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.17, 0.07), smoothstep(0.56, 0.75, moss) * 0.5);', { roughness: 0.75 }),
    timber: tint('timber', 'float n = texture2D(uNoise, vec2((vW.x + vW.z) / 3.0, vW.y / 0.7)).g; diffuseColor.rgb *= 0.62 + 0.7 * n;', { roughness: 0.85 }),
    stone, trim: std({ roughness: 0.55 }), metal: std({ roughness: 0.45, metalness: 0.5 }), cloth: std({ roughness: 0.8, side: THREE.DoubleSide }),
    glass: std({ roughness: 0.06, metalness: 0.4, emissive: 0xffb765, emissiveIntensity: dark ? 0.9 : 0 }),
    lamp: std({ roughness: 0.4, emissive: 0xffd9a0, emissiveIntensity: dark ? 5 : 0 }),
  };
}

const PAINT = [0xf6f3ea, 0xf3ead2, 0xf7f7f4, 0xd8e6ee, 0xf2d3c4, 0xe8e0c0, 0xd6e2d8, 0xf5f0e6, 0xcfdcef], DOOR = [0x174a7c, 0x7c1d22, 0x23523b, 0x20242b, 0xc79a1e, 0x5b8fa8], SLATE = [0x4b525c, 0x565b63, 0x434a52], TILE = [0x8d4a35, 0x9a5540, 0x7c4433];

/** A house with its front facing local +Z, standing on y = 0. */
function house(p: Pile, seed: number, w: number, d: number, floors: number, o: { stone?: boolean; shop?: boolean } = {}) {
  const r = (k: number) => rand(seed * 1.7 + 3, k + 0.5), H = floors * 2.65 + 0.35, rise = d * (0.40 + r(1) * 0.12), wall: Key = o.stone ? 'stone' : 'plaster', col = o.stone ? 0xffffff : PAINT[Math.floor(r(2) * PAINT.length)], roofC = r(3) < 0.62 ? SLATE[Math.floor(r(4) * 3)] : TILE[Math.floor(r(4) * 3)], door = DOOR[Math.floor(r(5) * DOOR.length)];
  p.box(wall, col, 0, H / 2 - 1, 0, w, H + 2, d); p.box('stone', 0xffffff, 0, -0.55, 0, w + 0.08, 1.7, d + 0.08);
  // Gable ends, then two roof slopes that overhang a little.
  const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rise)]), gable = new THREE.ExtrudeGeometry(tri, { depth: w, bevelEnabled: false });
  p.add(wall, gable, col, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(-w / 2, H, 0));
  const slope = Math.atan2(rise, d / 2), L = Math.hypot(rise, d / 2) + 0.38;
  for (const s of [1, -1]) p.box('roof', roofC, 0, H + rise / 2 - 0.10, s * (d / 4 + 0.12), w + 0.36, 0.14, L, 0, s * slope);
  p.box('roof', 0x3a3d42, 0, H + rise + 0.05, 0, w + 0.38, 0.14, 0.3);
  p.box('trim', 0xf4f4f0, 0, H - 0.06, d / 2 + 0.24, w + 0.2, 0.12, 0.1); p.tube('metal', 0x24272b, V(w / 2 - 0.12, 0, d / 2 + 0.08), V(w / 2 - 0.12, H, d / 2 + 0.08), 0.045);
  for (const s of r(6) < 0.5 ? [-1, 1] : [r(7) < 0.5 ? -1 : 1]) { p.box(o.stone ? 'stone' : 'plaster', o.stone ? 0xffffff : 0xb9937c, s * (w / 2 - 0.42), H + rise + 0.25, 0, 0.72, 1.7, 0.55); for (const q of [-0.18, 0.18]) p.tube('roof', 0xa9603f, V(s * (w / 2 - 0.42) + q, H + rise + 1.05, 0), V(s * (w / 2 - 0.42) + q, H + rise + 1.5, 0), 0.11, 0.09); }
  const window = (x: number, y: number, z: number, ww: number, hh: number, f: 1 | -1) => {
    p.box('trim', 0xfbfbf8, x, y, z + f * 0.02, ww + 0.16, hh + 0.16, 0.08); p.box('glass', 0x16202a, x, y, z + f * 0.045, ww, hh, 0.05);
    p.box('trim', 0xfbfbf8, x, y, z + f * 0.075, ww, 0.05, 0.03); p.box('trim', 0xfbfbf8, x, y, z + f * 0.075, 0.045, hh, 0.03); p.box('trim', 0xe9e7df, x, y - hh / 2 - 0.12, z + f * 0.08, ww + 0.3, 0.09, 0.2);
  };
  const cols = Math.max(2, Math.round(w / 2.3)), step = w / cols, doorAt = Math.floor(r(8) * cols);
  for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) {
    const x = -w / 2 + step * (c + 0.5), y = 1.5 + f * 2.65;
    if (f === 0 && o.shop) continue;
    if (f === 0 && c === doorAt) { p.box('trim', 0xfbfbf8, x, 1.07, d / 2 + 0.03, 1.16, 2.24, 0.1); p.box('timber', door, x, 1.02, d / 2 + 0.07, 0.94, 2.05, 0.08); p.box('stone', 0xffffff, x, 0.02, d / 2 + 0.4, 1.4, 0.18, 0.7); if (r(9) < 0.5) p.box('roof', roofC, x, 2.42, d / 2 + 0.4, 1.6, 0.09, 0.85, 0, 0.28); }
    else { window(x, y, d / 2, 0.98, f ? 1.2 : 1.32, 1); if (f === 0 && r(20 + c) < 0.45) { p.box('timber', 0x5d4632, x, 0.72, d / 2 + 0.2, 1.05, 0.2, 0.24); for (let k = 0; k < 6; k++) p.add('cloth', new THREE.IcosahedronGeometry(0.11, 1), [0xd8334a, 0xf0c22e, 0xd86fb0, 0x4d8a36][(k + c + seed) % 4], new THREE.Matrix4().makeTranslation(x - 0.42 + k * 0.17, 0.9, d / 2 + 0.22)); } }
    window(x, y, -d / 2, 0.9, 1.15, -1);
  }
  if (o.shop) { const c = DOOR[Math.floor(r(11) * DOOR.length)]; p.box('timber', c, 0, 1.35, d / 2 + 0.05, w - 0.5, 2.75, 0.16); p.box('glass', 0x18222c, -w * 0.17, 1.42, d / 2 + 0.12, w * 0.5, 1.7, 0.1); p.box('glass', 0x18222c, w * 0.29, 1.2, d / 2 + 0.12, 0.85, 1.95, 0.1); p.box('trim', 0xf5efdd, 0, 2.5, d / 2 + 0.17, w - 0.9, 0.36, 0.06); for (let k = 0; k < 9; k++) p.box('cloth', k % 2 ? 0xf7f4ea : c, -w * 0.17 + ((k - 4) * w * 0.52) / 9, 2.12, d / 2 + 0.62, (w * 0.52) / 9, 0.03, 1.1, 0, 0.42); }
}

/** A small fishing boat, bow towards local +Z, floating at y = 0. */
function boat(p: Pile, seed: number, big: boolean) {
  const L = big ? 9 : 4.4, W = big ? 1.55 : 0.85, D = big ? 1.5 : 0.7, col = [0x1c5c93, 0xb3262b, 0xf2f2ee, 0x1f6b52, 0xe0a526, 0x22303f][seed % 6];
  const shape = (inside: number) => { const g = new THREE.PlaneGeometry(1, 1, 10, 18), a = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < a.count; i++) { const u = a.getX(i) * 2, t = a.getY(i) + 0.5, beam = W * inside * (t < 0.45 ? 0.84 + t * 0.36 : Math.sqrt(Math.max(0, 1 - ((t - 0.45) / 0.55) ** 2.1))), b = Math.abs(u); a.setXYZ(i, Math.sign(u) * beam * Math.pow(b, 0.62), -D * 0.45 + D * Math.pow(b, 2.3) * inside + (b > 0.99 ? 0 : 0) + t * t * D * 0.4 * b, (t - 0.42) * L * inside); } g.computeVertexNormals(); return g; };
  p.add('cloth', shape(1), col); p.add('cloth', shape(0.93), 0xd9cfb8); p.box('timber', 0x9b7a52, 0, D * 0.12, -L * 0.1, W * 1.7, 0.05, L * 0.66);
  if (big) { p.box('trim', 0xf6f6f2, 0, D * 0.45 + 0.95, L * 0.08, W * 1.15, 1.9, 1.9); p.box('glass', 0x15202a, 0, D * 0.45 + 1.35, L * 0.08, W * 1.19, 0.6, 1.65); p.box('glass', 0x15202a, 0, D * 0.45 + 1.35, L * 0.08, W * 0.95, 0.6, 1.95); p.box('trim', col, 0, D * 0.45 + 1.95, L * 0.08, W * 1.35, 0.12, 2.2); p.tube('metal', 0xe6e6e2, V(0, 1.5, -0.6), V(0, 5.6, -0.6), 0.06, 0.03); p.tube('metal', 0xe6e6e2, V(0, 4.6, -0.6), V(0, 2.6, -L * 0.42), 0.035); for (let i = 0; i < 3; i++) p.box('timber', 0xc2571f, -0.5 + i * 0.5, D * 0.2 + 0.2, -L * 0.33, 0.42, 0.36, 0.5); }
  else for (const z of [-0.8, 0.5]) p.box('timber', 0xb08d62, 0, 0.18, z, W * 1.7, 0.05, 0.25);
}

function lamppost(p: Pile) { p.tube('metal', 0x1d2a2a, V(0, 0, 0), V(0, 0.9, 0), 0.1, 0.075); p.tube('metal', 0x1d2a2a, V(0, 0.9, 0), V(0, 3.9, 0), 0.05, 0.04); p.tube('lamp', 0xfff3da, V(0, 3.92, 0), V(0, 4.32, 0), 0.1, 0.17, 6); p.tube('metal', 0x1d2a2a, V(0, 4.32, 0), V(0, 4.55, 0), 0.21, 0.03, 6); }
function bench(p: Pile) { for (let i = 0; i < 4; i++) p.box('timber', 0x8a6a48, 0, 0.45, -0.18 + i * 0.12, 1.7, 0.035, 0.095); for (let i = 0; i < 3; i++) p.box('timber', 0x8a6a48, 0, 0.62 + i * 0.14, -0.27 - i * 0.03, 1.7, 0.1, 0.03); for (const x of [-0.7, 0.7]) { p.box('metal', 0x1f2426, x, 0.22, 0, 0.06, 0.45, 0.45); p.box('metal', 0x1f2426, x, 0.68, -0.29, 0.05, 0.5, 0.05); } }

/** The river as a flat ribbon, for the simpler graphics settings. */
export function riverRibbon() {
  const pos: number[] = [], W = 12.5;
  for (let i = 1; i < RIVER.length; i++) {
    const side = (k: number, s: number) => { const p = RIVER[k], a = RIVER[Math.max(0, k - 1)], b = RIVER[Math.min(RIVER.length - 1, k + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [p.x - ((b.z - a.z) / l) * W * s, p.level, p.z + ((b.x - a.x) / l) * W * s]; };
    pos.push(...side(i - 1, 1), ...side(i - 1, -1), ...side(i, 1), ...side(i - 1, -1), ...side(i, -1), ...side(i, 1));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); return g;
}

export function createCoast(scene: THREE.Scene, road: Road, shared: Shared, dark: boolean) {
  const p = new Pile(), mats = materials(shared, dark), LM = COAST.landmarks, G = (x: number, z: number) => heightAt(road, x, z).h, len = COAST.lengthM;
  /** A spot beside the road: `off` metres to the right (negative is left), and the yaw that faces the road from there. */
  const beside = (d: number, off: number) => { const q = roadPlace(road, ((d % len) + len) % len), x = q.pos.x - q.fwd.z * off, z = q.pos.z + q.fwd.x * off; return { pos: V(x, G(x, z), z), yaw: Math.atan2(q.pos.x - x, q.pos.z - z), along: Math.atan2(q.fwd.x, q.fwd.z), road: q.pos }; };
  const taken: [number, number, number][] = [];
  const free = (x: number, z: number, r: number) => taken.every(([a, b, c]) => Math.hypot(a - x, b - z) > c + r) && nearest(road, x, z).dist > r * 0.75 + 4.5;

  // ---------- The village: cottages in rows along the road, more on the slope behind ----------
  let seed = 1;
  const row = (from: number, to: number, side: 1 | -1, setback: number, shops = 0) => {
    for (let d = from; d < to;) {
      seed++; const w = 5.6 + rand(seed, 1) * 3.4, depth = 6.4 + rand(seed, 2) * 1.6, s = beside(d + w / 2, side * (setback + depth / 2)), tight = rand(seed, 4) < 0.66;
      if (free(s.pos.x, s.pos.z, w * 0.42) && s.pos.y > 2.8 && inland(s.pos.x, s.pos.z) > 14) { const yaw = s.yaw, f = V(Math.sin(yaw), 0, Math.cos(yaw)), base = Math.max(G(s.pos.x + f.x * depth * 0.5, s.pos.z + f.z * depth * 0.5), s.pos.y - 0.3); p.place(V(s.pos.x, base + 0.05, s.pos.z), yaw); house(p, seed, w, depth, rand(seed, 5) < 0.75 ? 2 : 3, { stone: rand(seed, 6) < 0.3, shop: rand(seed, 7) < shops }); taken.push([s.pos.x, s.pos.z, w * 0.45]); }
      d += w + (tight ? 0.05 : 3 + rand(seed, 8) * 6);
    }
  };
  row(len - 1010, len - 60, 1, 8.5, 0.1); row(len - 980, len - 40, -1, 8.5, 0.22); row(-30, 330, -1, 9, 0.45); row(len - 700, len + 260, -1, 34); row(len - 640, len - 120, 1, 36); row(len - 420, len + 160, -1, 62);
  for (let i = 0; i < 9; i++) { const s = beside(5400 + i * 210 + rand(i, 3) * 90, (i % 2 ? 1 : -1) * (38 + rand(i, 5) * 60)); if (!free(s.pos.x, s.pos.z, 9) || river(s.pos.x, s.pos.z).dist < 60) continue; p.place(s.pos, s.yaw + rand(i, 8) * 0.8); house(p, 300 + i, 12, 7, 2, { stone: i % 3 !== 0 }); p.place(V(s.pos.x, s.pos.y, s.pos.z), s.yaw + 1.6); taken.push([s.pos.x, s.pos.z, 9]); }

  // ---------- Pavements, lamps and benches along the front ----------
  for (let d = len - 1000; d < len + 1190; d += 34) { const s = beside(d, 5.3 * (d > len + 300 || Math.round(d / 34) % 2 ? 1 : -1)); if (river(s.pos.x, s.pos.z).dist < 26) continue; p.place(s.pos, s.yaw); lamppost(p); }
  // Kerbed pavements, laid as strips that follow the bends.
  const paving: number[] = [], kerbs: number[] = [];
  const pave = (from: number, to: number, side: 1 | -1) => {
    const edge = [[3.55, -0.1], [3.55, 0.16], [3.72, 0.17], [5.55, 0.19], [5.6, -0.5]], line = (d: number) => { const q = roadPlace(road, ((d % len) + len) % len); return edge.map(([o, y]) => V(q.pos.x - q.fwd.z * o * side, q.pos.y - 0.06 + y, q.pos.z + q.fwd.x * o * side)); };
    for (let d = from; d < to; d += 4) { const a = line(d), b = line(d + 4); if (river(a[3].x, a[3].z).dist < 26) continue; for (let k = 0; k < 4; k++) { const out = k === 2 ? paving : kerbs, quad = side > 0 ? [a[k], a[k + 1], b[k], a[k + 1], b[k + 1], b[k]] : [a[k], b[k], a[k + 1], a[k + 1], b[k], b[k + 1]]; for (const v of quad) out.push(v.x, v.y, v.z); } }
  };
  pave(len - 1010, len + 330, -1); pave(len - 1010, len + 1190, 1);
  const slab = (key: string, code: string) => patch(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), shared, { key, fragment: { color_fragment: `{ ${code} diffuseColor.rgb *= 1.0 - 0.4 * uWet; }` } });
  const strips = ([[paving, slab('paving', 'vec2 q = mat2(0.92, 0.39, -0.39, 0.92) * vW.xz / vec2(0.62, 0.62); q.x += mod(floor(q.y), 2.0) * 0.5; vec2 f = fract(q); float away = smoothstep(60.0, 12.0, length(vViewPosition)), gap = smoothstep(0.0, 0.035, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y))), h = fract(sin(dot(floor(q), vec2(12.9, 78.2))) * 43758.5); diffuseColor.rgb = mix(vec3(0.30, 0.285, 0.25), vec3(0.38, 0.36, 0.32), mix(0.5, h, away)) * (0.7 + 0.35 * texture2D(uNoise, vW.xz / 3.1).g + 0.2 * texture2D(uNoise, vW.xz / 23.0).g) * mix(1.0, 0.5 + 0.5 * gap, away);')], [kerbs, slab('kerb', 'diffuseColor.rgb = vec3(0.33, 0.32, 0.30) * (0.65 + 0.6 * texture2D(uNoise, vW.xz / 1.9).g);')]] as const).map(([v, m]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v as number[], 3)); g.computeVertexNormals(); const x = new THREE.Mesh(g, m); x.receiveShadow = true; scene.add(x); return m; });
  for (let d = 30; d < 1190; d += 57) { const s = beside(d, 6.9); if (river(s.pos.x, s.pos.z).dist < 26) continue; p.place(V(s.pos.x, s.road.y - 0.05, s.pos.z), s.yaw + Math.PI); bench(p); }
  // Sea wall with railings, and beach huts below it.
  for (let d = 0; d < 1010; d += 4) { const a = beside(d, 8.2); if (inland(a.pos.x, a.pos.z) < 8 || river(a.pos.x, a.pos.z).dist < 26) continue; p.place(V(a.pos.x, a.road.y, a.pos.z), a.along); p.box('stone', 0xf2e9d8, 0, -0.9, 0, 0.5, 2.0, 4.1); for (const y of [0.55, 0.98]) p.box('metal', 0xdfe7e8, 0, y, 0, 0.045, 0.045, 4.1); p.box('metal', 0xdfe7e8, 0, 0.58, 0, 0.06, 0.9, 0.06); }
  for (let i = 0; i < 40; i++) { const d = 350 + i * 3.1 + (i >= 20 ? 250 : 0), s = beside(d, 13.4); if (inland(s.pos.x, s.pos.z) < 22) continue; const c = [0xe2574c, 0x3b8ec2, 0xf2c14e, 0x57a773, 0xef8fb0, 0x5aa7b0][i % 6]; p.place(V(s.pos.x, s.pos.y + 0.35, s.pos.z), s.yaw + Math.PI); p.box('timber', c, 0, 1.0, 0, 2.2, 2.3, 2.4); p.box('trim', 0xfafaf6, 0, 0.95, 1.22, 1.1, 1.9, 0.05); p.box('timber', 0xf2f2ee, 0, 2.22, 0, 2.3, 0.08, 2.5); for (const q of [1, -1]) p.box('timber', 0xf6f6f2, q * 0.6, 2.52, 0, 1.45, 0.08, 2.75, 0, 0, -q * 0.52); const t = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-1.1, 0), new THREE.Vector2(1.1, 0), new THREE.Vector2(0, 0.64)]), { depth: 2.36, bevelEnabled: false }); p.add('timber', t, c, new THREE.Matrix4().makeTranslation(0, 2.15, -1.18)); for (const x of [-0.9, 0.9]) p.box('timber', 0x8c7a60, x, -0.5, 0, 0.14, 1.1, 2.2); }
  // Parasols and windbreaks on the sand.
  for (let i = 0; i < 46; i++) { const x = 330 + rand(i, 1) * 640, z = shoreZ(x) - 14 - rand(i, 2) * 17, y = G(x, z), c = [0xe2574c, 0xf2c14e, 0x3b8ec2, 0xffffff, 0x57a773][i % 5]; if (y < 0.7 || y > 3.4) continue; p.place(V(x, y, z), rand(i, 5) * 6, 0.12); p.tube('metal', 0xf0f0ec, V(0, -0.2, 0), V(0, 2.1, 0), 0.025); p.add('cloth', new THREE.ConeGeometry(1.15, 0.45, 8, 1, true), c, new THREE.Matrix4().makeTranslation(0, 2.0, 0)); p.box('cloth', c === 0xffffff ? 0x3b8ec2 : 0xf5f0e0, 0.9, 0.03, 0.3, 0.8, 0.03, 1.8); }

  // ---------- Harbour ----------
  {
    const hx = LM.harbour.x, hz = shoreZ(hx);
    const wall = (pts: [number, number][], w: number, top: number) => { for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], l = Math.hypot(bx - ax, bz - az); p.place(V((ax + bx) / 2, 0, (az + bz) / 2), Math.atan2(bx - ax, bz - az)); p.box('stone', 0xffffff, 0, top / 2 - 3, 0, w, top + 6, l + w * 0.5); p.box('trim', 0x9d988c, 0, top + 0.06, 0, w - 0.3, 0.14, l + w * 0.5); for (let k = -l / 2 + 4; k < l / 2; k += 11) p.tube('metal', 0x1c1f22, V(w * 0.38, top, k), V(w * 0.38, top + 0.6, k), 0.16, 0.2); } };
    wall([[hx - 95, hz - 16], [hx - 100, hz + 55], [hx - 60, hz + 108], [hx - 8, hz + 122]], 7, 3.1); wall([[hx + 92, hz - 14], [hx + 98, hz + 48], [hx + 62, hz + 92]], 6, 2.9); wall([[hx - 95, hz - 7], [hx + 92, hz - 7]], 5, 3.0);
    p.place(V(hx - 8, 3.1, hz + 122)); p.tube('plaster', 0xf6f6f2, V(0, 0, 0), V(0, 6, 0), 1.5, 1.1, 20); p.tube('plaster', 0xc0282c, V(0, 2.2, 0), V(0, 3.9, 0), 1.38, 1.25, 20); p.tube('lamp', 0xd7ffe8, V(0, 6.1, 0), V(0, 7.2, 0), 0.7, 0.7, 12); p.tube('metal', 0x1f5c46, V(0, 7.2, 0), V(0, 8, 0), 0.95, 0.1, 12); p.tube('metal', 0x23272b, V(0, 5.95, 0), V(0, 6.1, 0), 1.5, 1.5, 20);
    for (let i = 0; i < 22; i++) { const x = hx - 78 + (i % 7) * 25 + rand(i, 1) * 7, z = hz + 10 + Math.floor(i / 7) * 25 + rand(i, 2) * 7; p.place(V(x, 0.12, z), rand(i, 3) * 0.7 - 0.35 + (i % 3 ? 0 : Math.PI), (rand(i, 4) - 0.5) * 0.06); boat(p, i, i % 3 !== 1); }
    for (let i = 0; i < 26; i++) { p.place(V(hx - 85 + rand(i, 6) * 165, 3.15, hz - 8 + rand(i, 7) * 3), rand(i, 8) * 3); if (i % 3) { p.box('timber', [0x2c6fa3, 0xd0562a, 0x7d6a4c][i % 3], 0, 0.25, 0, 0.8, 0.5, 0.55); p.box('timber', 0x7d6a4c, 0.1, 0.72, 0, 0.75, 0.4, 0.5, 0.3); } else p.add('timber', new THREE.CylinderGeometry(0.42, 0.42, 0.5, 14), 0x53724f, new THREE.Matrix4().makeTranslation(0, 0.25, 0)); }
  }
  for (let i = 0; i < 7; i++) { const x = 250 + i * 190 + rand(i, 1) * 80, z = shoreZ(x) + 210 + rand(i, 2) * 420; p.place(V(x, 0.05, z), rand(i, 3) * 6, 0.10); p.add('cloth', new THREE.SphereGeometry(1, 20, 10), 0xf7f7f4, new THREE.Matrix4().makeScale(1.15, 0.7, 4.2)); p.tube('metal', 0xe8e8e4, V(0, 0.5, 0.5), V(0, 11, 0.5), 0.07); const sail = (pts: [number, number][]) => { const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)))); p.add('cloth', g, 0xfdfdf8, new THREE.Matrix4().makeRotationY(-Math.PI / 2 + 0.12)); }; sail([[0.3, 1.6], [-3.6, 1.7], [0.3, 10.7]]); sail([[0.8, 1.2], [3.9, 1.0], [0.7, 9.4]]); }

  // ---------- Pier ----------
  {
    const x = LM.pier.x, z0 = shoreZ(x) - 26, L = 165; for (let z = 0; z < L; z += 5) { p.place(V(x, 0, z0 + z)); p.box('timber', 0x9a8262, 0, 4.4, 0, 7, 0.18, 5.02); for (const s of [-1, 1]) { p.tube('metal', 0x35414a, V(s * 2.8, -7, 0), V(s * 2.8, 4.3, 0), 0.17); p.tube('metal', 0x35414a, V(s * 2.8, 0.4, 0), V(-s * 2.8, 4.1, 0), 0.05); p.box('metal', 0xf0f3f2, s * 3.4, 5.45, 0, 0.06, 0.06, 5); p.box('metal', 0xf0f3f2, s * 3.4, 5.0, 0, 0.04, 0.04, 5); p.box('metal', 0xf0f3f2, s * 3.4, 4.95, 0, 0.07, 1.0, 0.07); if (z % 20 === 0) p.tube('lamp', 0xfff3da, V(s * 3.4, 7.2, 0), V(s * 3.4, 7.55, 0), 0.17, 0.17); if (z % 20 === 0) p.tube('metal', 0x1d2a2a, V(s * 3.4, 5, 0), V(s * 3.4, 7.2, 0), 0.05); } }
    p.place(V(x, 4.45, z0 + L - 2)); p.box('timber', 0x9a8262, 0, -0.05, 0, 22, 0.2, 22); for (const [a, b] of [[-9, -9], [9, -9], [-9, 9], [9, 9], [0, 9], [0, -9]]) p.tube('metal', 0x35414a, V(a, -12, b), V(a, -0.1, b), 0.22);
    p.tube('timber', 0xf4f1e6, V(0, 0, 0), V(0, 4.2, 0), 6.6, 6.6, 12); for (let i = 0; i < 12; i++) { const a = ((i + 0.5) / 12) * Math.PI * 2; p.box('glass', 0x1a2733, Math.sin(a) * 6.45, 2.1, Math.cos(a) * 6.45, 1.9, 2.4, 0.12, a); } p.tube('metal', 0x2f7f86, V(0, 4.2, 0), V(0, 7.6, 0), 7.4, 0.9, 12); p.tube('trim', 0xf4f1e6, V(0, 7.6, 0), V(0, 8.7, 0), 0.8, 0.8, 12); p.add('metal', new THREE.SphereGeometry(1.0, 16, 10), 0x2f7f86, new THREE.Matrix4().makeTranslation(0, 8.9, 0)); p.tube('metal', 0xe8e8e4, V(0, 9.7, 0), V(0, 13, 0), 0.05);
  }

  // ---------- Lighthouse on the cliff top ----------
  let beam: THREE.Mesh | null = null;
  {
    const { x, z } = LM.lighthouse, y = G(x, z) - 0.3; p.place(V(x, y, z));
    for (let i = 0; i < 6; i++) { const r = (k: number) => 3.7 - k * 0.27; p.tube('plaster', i % 2 ? 0xc4262b : 0xf8f8f5, V(0, i * 3.6, 0), V(0, (i + 1) * 3.6, 0), r(i), r(i + 1), 40); }
    p.tube('metal', 0x20262b, V(0, 21.6, 0), V(0, 21.9, 0), 3.0, 3.0, 32); for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; p.tube('metal', 0xf2f2ee, V(Math.sin(a) * 2.85, 21.9, Math.cos(a) * 2.85), V(Math.sin(a) * 2.85, 22.9, Math.cos(a) * 2.85), 0.035, 0.035, 5); } p.add('metal', new THREE.TorusGeometry(2.85, 0.04, 6, 40), 0xf2f2ee, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 22.9, 0));
    p.tube('glass', 0x2a3a44, V(0, 21.9, 0), V(0, 24.4, 0), 1.65, 1.65, 16); p.tube('lamp', 0xfff6dc, V(0, 22.4, 0), V(0, 23.8, 0), 1.68, 1.68, 16); p.tube('metal', 0xb3262b, V(0, 24.4, 0), V(0, 26, 0), 1.95, 0.25, 24); p.tube('metal', 0x20262b, V(0, 26, 0), V(0, 27.4, 0), 0.06);
    for (const h of [5, 11, 17]) p.box('glass', 0x18222c, 0, h, -(3.7 - (h / 3.6) * 0.27) + 0.05, 0.6, 1.1, 0.25); p.box('timber', 0x174a7c, 0, 1.25, -3.62, 1.1, 2.4, 0.25);
    p.place(V(x + 11, G(x + 11, z - 3), z - 3), Math.PI); house(p, 77, 10, 6, 1); p.place(V(x - 12, G(x - 12, z - 2), z - 2), Math.PI); house(p, 81, 8, 6, 1);
    taken.push([x, z, 18]);
    if (dark) { const g = new THREE.ConeGeometry(15, 420, 24, 12, true); g.translate(0, -210, 0); g.rotateX(-Math.PI / 2);
      const p2 = g.attributes.position as THREE.BufferAttribute, fade = new Float32Array(p2.count * 3); for (let i = 0; i < p2.count; i++) fade.fill((1 - Math.abs(p2.getZ(i)) / 420) ** 1.5, i * 3, i * 3 + 3); g.setAttribute('color', new THREE.BufferAttribute(fade, 3)); beam = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.02, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); beam.position.set(x, y + 23.1, z); scene.add(beam); }
  }

  // ---------- Church, windmill, castle ruin ----------
  {
    const { x, z } = LM.church; const y = G(x, z); p.place(V(x, y, z), 0.5); const S = 0xffffff;
    p.box('stone', S, 0, 3, 0, 9, 8, 21); p.add('stone', new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-4.5, 0), new THREE.Vector2(4.5, 0), new THREE.Vector2(0, 5.4)]), { depth: 21, bevelEnabled: false }), S, new THREE.Matrix4().makeTranslation(0, 7, -10.5)); for (const s of [1, -1]) p.box('roof', 0x4f555d, s * 2.4, 9.7, 0, 7.3, 0.18, 21.5, 0, 0, -s * Math.atan2(5.4, 4.5));
    p.box('stone', S, 0, 7.5, 13, 6.4, 18, 6.4); for (const a of [-1, 1]) for (const b of [-1, 1]) { p.box('stone', S, a * 2.95, 17.4, 13 + b * 2.95, 0.8, 2.4, 0.8); p.box('stone', S, a * 3.3, 5, 13 + b * 3.3, 0.9, 12, 0.9); } for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) { p.box('stone', S, i * 1.2, 16.9, 13 + s * 3.0, 0.6, 0.9, 0.4); p.box('stone', S, s * 3.0, 16.9, 13 + i * 1.2, 0.4, 0.9, 0.6); }
    p.add('roof', new THREE.ConeGeometry(3.4, 9, 8), 0x565c63, new THREE.Matrix4().makeTranslation(0, 20.8, 13)); const arch = (px: number, py: number, pz: number, w: number, h: number, ry: number) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h * 0.6); s.quadraticCurveTo(w / 2, h * 0.88, 0, h); s.quadraticCurveTo(-w / 2, h * 0.88, -w / 2, h * 0.6); p.add('glass', new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false }), 0x24303f, new THREE.Matrix4().makeRotationY(ry).setPosition(px, py, pz)); };
    for (let i = 0; i < 4; i++) { arch(4.48, 2, -8 + i * 5, 1.3, 3.8, Math.PI / 2); arch(-4.6, 2, -8 + i * 5, 1.3, 3.8, Math.PI / 2); } for (const [px, pz, ry] of [[0, 16.15, 0], [0, 9.7, 0], [3.15, 13, Math.PI / 2], [-3.25, 13, Math.PI / 2]]) arch(px, 11.8, pz, 1.5, 3.2, ry); arch(0, 0.2, 16.15, 1.8, 3.6, 0);
    for (let i = 0; i < 34; i++) { const gx = x + (rand(i, 1) - 0.5) * 46, gz = z + (rand(i, 2) - 0.5) * 46; if (Math.abs(gx - x) < 12 && Math.abs(gz - z) < 19) continue; p.place(V(gx, G(gx, gz), gz), 0.5, (rand(i, 3) - 0.5) * 0.15); p.box('stone', 0xd8d8d0, 0, 0.4, 0, 0.65, 1.1, 0.14); }
  }
  let sails: THREE.Group | null = null;
  {
    const { x, z } = LM.windmill, y = G(x, z), q = nearest(road, x, z), yaw = Math.atan2(road.xs[q.i] - x, road.zs[q.i] - z); p.place(V(x, y, z), yaw);
    p.tube('stone', 0xffffff, V(0, -1, 0), V(0, 2.4, 0), 4.3, 4.2, 8); p.tube('timber', 0xf4f2ea, V(0, 2.4, 0), V(0, 12.5, 0), 4.0, 2.4, 8); p.tube('timber', 0x7d6a4c, V(0, 2.3, 0), V(0, 2.5, 0), 5.4, 5.4, 8); p.add('metal', new THREE.SphereGeometry(2.6, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0x343b42, new THREE.Matrix4().makeScale(1, 0.95, 1.15).setPosition(0, 12.4, 0)); p.box('timber', 0x23523b, 0, 1.2, 4.0, 1.2, 2.3, 0.3); for (const h of [4.8, 8.2]) p.box('glass', 0x18222c, 0, h, 3.72 - (h - 2.4) * 0.145, 0.8, 1.1, 0.2); p.tube('timber', 0x4d3f30, V(0, 13, 1), V(0, 13, 4), 0.28);
    sails = new THREE.Group(); const arms = new Pile(); arms.place(V(0, 0, 0)); for (let i = 0; i < 4; i++) { arms.at.makeRotationZ((i * Math.PI) / 2); arms.box('timber', 0xf2efe6, 0, 4.6, 0, 0.2, 9.2, 0.16); for (let k = 0; k < 11; k++) arms.box('timber', 0xf2efe6, 0.72, 2 + k * 0.68, 0.02, 1.4, 0.07, 0.05); for (const o of [0.72, 1.4]) arms.box('timber', 0xf2efe6, o, 5.4, 0.02, 0.06, 6.9, 0.05); arms.box('cloth', 0xf7f3e6, 0.72, 5.4, 0.06, 1.35, 6.7, 0.01); }
    const holder = new THREE.Scene(); arms.finish(holder, mats); sails.add(...holder.children); const o = new THREE.Group(); o.position.set(x, y + 13, z); o.rotation.y = yaw; sails.position.z = 4.1; o.add(sails); scene.add(o);
  }
  {
    const { x, z } = LM.castle_ruin; const tower = (dx: number, dz: number, r: number, h: number) => { const cx = x + dx, cz = z + dz, y = G(cx, cz); p.place(V(cx, y, cz)); const g = new THREE.CylinderGeometry(r * 0.96, r * 1.06, h + 2, 26, 8, true), a = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < a.count; i++) if (a.getY(i) > h * 0.2) { const an = Math.atan2(a.getX(i), a.getZ(i)); a.setY(i, a.getY(i) * (1 - 0.42 * Math.max(0, rand(Math.round(an * 4), dx) - 0.45))); } g.computeVertexNormals(); p.add('stone', g, 0xffffff, new THREE.Matrix4().makeTranslation(0, h / 2 - 1, 0)); const inn = g.clone().scale(0.8, 1, 0.8); const ix = inn.index!; for (let i = 0; i < ix.count; i += 3) { const t = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, t); } inn.computeVertexNormals(); p.add('stone', inn, 0xb8b4aa, new THREE.Matrix4().makeTranslation(0, h / 2 - 1.05, 0)); };
    tower(-17, -12, 4.6, 14); tower(17, -13, 4.2, 9); tower(16, 14, 4.8, 17); tower(-18, 13, 4, 6);
    const run = (ax: number, az: number, bx: number, bz: number) => { const n = 14; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, cx = x + ax + (bx - ax) * t, cz = z + az + (bz - az) * t, h = 3 + 5 * rand(i, ax) * (0.4 + Math.abs(t - 0.5)); p.place(V(cx, G(cx, cz), cz), Math.atan2(bx - ax, bz - az)); p.box('stone', 0xffffff, 0, h / 2 - 1, 0, 1.5, h + 2, Math.hypot(bx - ax, bz - az) / n + 0.02); } };
    run(-14, -12, 13, -13); run(17, -9, 16, 9); run(12, 14, -14, 13); taken.push([x, z, 30]);
  }

  // ---------- Stone bridges ----------
  for (const b of COAST.bridges) {
    const n = Math.round((b.lengthM + 12) / 2), i0 = b.d - n; const mid = river(roadPlace(road, b.d).pos.x, roadPlace(road, b.d).pos.z).level;
    for (let k = 0; k < n; k++) { const q = roadPlace(road, i0 + k * 2 + 1), yaw = Math.atan2(q.fwd.x, q.fwd.z), t = ((k + 0.5) / n - 0.5) * 2 * (n * 2) / 2; p.place(q.pos, yaw); for (const s of [-1, 1]) { p.box('stone', 0xffffff, s * 4.35, 0.25, 0, 0.55, 1.6, 2.06); p.box('trim', 0xc9c2b2, s * 4.35, 1.1, 0, 0.72, 0.13, 2.06); } p.box('stone', 0xffffff, 0, -0.42, 0, 9.0, 0.7, 2.06);
      // Three arches: the stonework reaches down between them.
      const span = 12.5, ph = Math.abs((((t + span * 1.5) % span) + span) % span - span / 2) / (span / 2), drop = (q.pos.y - mid) * (1 - Math.sqrt(Math.max(0, 1 - (ph * 1.0) ** 2)) * 0.82) + (ph > 0.9 ? 3.4 : 0); if (drop > 0.7) p.box('stone', 0xffffff, 0, -0.7 - drop / 2, 0, 8.6, drop, 2.02); }
  }

  // ---------- Start and finish banner ----------
  { const s = roadPlace(road, 12), yaw = Math.atan2(s.fwd.x, s.fwd.z) + Math.PI; p.place(s.pos, yaw); for (const x of [-4.6, 4.6]) { p.box('metal', 0x15181d, x, 2.7, 0, 0.42, 5.6, 0.42); p.box('metal', 0x15181d, x, 0.1, 0, 1.1, 0.25, 1.5); } p.box('metal', 0xe8571a, 0, 5.4, 0, 9.6, 1.25, 0.5); }
  const banner = document.createElement('canvas'); banner.width = 1024; banner.height = 128; const bc = banner.getContext('2d')!; bc.fillStyle = '#e8571a'; bc.fillRect(0, 0, 1024, 128); bc.fillStyle = '#fff'; bc.font = '800 74px system-ui, sans-serif'; bc.textAlign = 'center'; bc.fillText('BRITISH COAST', 512, 90); for (let i = 0; i < 24; i++) { bc.fillStyle = (i + (i >> 3)) % 2 ? '#fff' : '#15181d'; const bx = (i % 8) * 16, by = Math.floor(i / 8) * 43; bc.fillRect(bx, by, 16, 43); bc.fillRect(1008 - bx, by, 16, 43); }
  const tex = new THREE.CanvasTexture(banner); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  { const s = roadPlace(road, 12); for (const f of [0, Math.PI]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 1.15), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })), yaw = Math.atan2(s.fwd.x, s.fwd.z) + f; m.position.copy(s.pos).add(V(Math.sin(yaw) * 0.27, 5.4, Math.cos(yaw) * 0.27)); m.rotation.y = yaw; scene.add(m); } }

  p.finish(scene, mats);

  // ---------- Seagulls ----------
  const wing = new THREE.BufferGeometry(); wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.16, 0, 0, 0.14, 0.62, 0.12, -0.02, 0.62, 0.12, -0.02, 0, 0, 0.14, 0.62, 0.12, 0.1, 0.62, 0.12, -0.02, 0.62, 0.12, 0.1, 1.15, 0.0, 0.16], 3)); wing.computeVertexNormals();
  const gullM = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.8, side: THREE.DoubleSide }), body = new THREE.SphereGeometry(1, 10, 8).scale(0.09, 0.09, 0.32);
  const gulls = Array.from({ length: 22 }, (_, i) => { const g = new THREE.Group(), l = new THREE.Mesh(wing, gullM), r = new THREE.Mesh(wing, gullM); l.scale.x = -1; g.add(new THREE.Mesh(body, gullM), l, r); scene.add(g); return { g, l, r, i }; });

  return {
    update(cam: THREE.Vector3, time: number) {
      if (sails) sails.rotation.z = time * 0.55; if (beam) beam.rotation.y = time * 0.5;
      const near = zoneAt(nearest(road, cam.x, cam.z).i * road.step), show = near === 'beach' || near === 'village' || near === 'cliffs';
      for (const { g, l, r, i } of gulls) {
        g.visible = show; if (!show) continue;
        // Each circles its own patch of the shore, in whichever stretch you are riding through.
        const cx = Math.round(cam.x / 260) * 260 + (rand(i, 1) - 0.5) * 420, cz = shoreZ(cx) + (rand(i, 2) - 0.6) * 90, R = 14 + rand(i, 3) * 34, a = time * (0.16 + rand(i, 4) * 0.12) * (i % 2 ? 1 : -1) + i, h = Math.max(7, cam.y + 2) + rand(i, 5) * 16;
        g.position.set(cx + Math.cos(a) * R, h + Math.sin(time * 0.4 + i) * 2, cz + Math.sin(a) * R); g.rotation.set(0, -a + (i % 2 ? Math.PI : 0), i % 2 ? 0.3 : -0.3); const flap = Math.sin(time * 7 + i * 2) * 0.45 * Math.max(0, Math.sin(time * 0.5 + i)); l.rotation.z = -flap; r.rotation.z = flap;
      }
    },
    dispose() { for (const m of [...Object.values(mats), ...strips]) m.dispose(); gullM.dispose(); tex.dispose(); },
  };
}
