// Central London along the Thames: riverbanks, bridges, the London Eye, river boats and buses, around the real
// buildings in city.ts. Used at every graphics quality.
import * as THREE from 'three';
import { THAMES, type Bridge, type Spot } from '../../../sim/thames';
import { rand } from '../terrain';
import { createCity, type City } from './city';
import { patch, type Shared } from './glsl';
import { boat, materials, Pile, V, type Key } from './props';

const LAND = THAMES.land, len = (a: Spot, b: Spot) => Math.hypot(b.x - a.x, b.z - a.z);

/** The banks: streets, parks, and granite river walls with lamps along them. */
function banks(scene: THREE.Scene, city: City, shared: Shared, dark: boolean) {
  const ring = THAMES.banks, flat = (pts: Spot[]) => pts.map((p) => new THREE.Vector2(p.x, -p.z)), clean: (THREE.Material | THREE.BufferGeometry)[] = [];
  const put = (g: THREE.BufferGeometry, m: THREE.Material) => { const x = new THREE.Mesh(g, m); x.receiveShadow = true; scene.add(x); clean.push(g, m); return x; };
  const all = new THREE.Shape([[-5000, -6000], [8500, -6000], [8500, 6500], [-5000, 6500]].map(([x, y]) => new THREE.Vector2(x, y))); all.holes.push(new THREE.Path(flat(ring)));
  const street = patch(new THREE.MeshStandardMaterial({ roughness: 0.92 }), shared, { key: 'street', fragment: { color_fragment: 'diffuseColor.rgb = mix(vec3(0.17, 0.165, 0.155), vec3(0.30, 0.285, 0.26), texture2D(uNoise, vW.xz / 41.0).g) * (0.7 + 0.5 * texture2D(uNoise, vW.xz / 3.3).g) * (1.0 - 0.35 * uWet);' } });
  put(new THREE.ShapeGeometry(all).rotateX(-Math.PI / 2).translate(0, LAND, 0), street);
  const lawn = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), shared, { key: 'lawn', fragment: { color_fragment: 'diffuseColor.rgb = mix(vec3(0.085, 0.17, 0.03), vec3(0.15, 0.24, 0.05), texture2D(uNoise, vW.xz / 27.0).g) * (0.65 + 0.6 * texture2D(uNoise, vW.xz / 2.7).g);' } });
  const lawns = city.greens.filter((g) => g.length > 2).map((g) => new THREE.Shape(g.map(([x, y]) => new THREE.Vector2(x, y)))); if (lawns.length) put(new THREE.ShapeGeometry(lawns).rotateX(-Math.PI / 2).translate(0, LAND + 0.07, 0), lawn);

  // River walls: big granite blocks, green with weed as high as the tide comes, with a parapet along the top.
  const turn = ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p.x * q.z - q.x * p.z; }, 0) > 0 ? 1 : -1, pos: number[] = [], nor: number[] = [], lamps: { x: number; z: number; yaw: number }[] = [], T = LAND + 1.05, W = 0.55; let since = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], l = len(a, b); if (l < 0.05) return;
    const nx = (-(b.z - a.z) / l) * turn, nz = ((b.x - a.x) / l) * turn; // towards the water
    const quad = (o0: number, y0: number, o1: number, y1: number, n: [number, number, number]) => { const p = (s: Spot, o: number, y: number) => [s.x - nx * o, y, s.z - nz * o], [c, d, e, f] = [p(a, o0, y0), p(b, o0, y0), p(b, o1, y1), p(a, o1, y1)]; pos.push(...c, ...d, ...e, ...c, ...e, ...f); for (let k = 0; k < 6; k++) nor.push(...n); };
    quad(0, -3, 0, T - 0.3, [nx, 0, nz]); quad(-0.12, T - 0.3, -0.12, T, [nx, 0, nz]); quad(0, T - 0.3, -0.12, T - 0.3, [0, -1, 0]); quad(-0.12, T, W, T, [0, 1, 0]); quad(W, LAND, W, T, [-nx, 0, -nz]);
    for (let d = 27 - since; d < l; d += 27) lamps.push({ x: a.x + ((b.x - a.x) * d) / l - nx * W * 0.4, z: a.z + ((b.z - a.z) * d) / l - nz * W * 0.4, yaw: Math.atan2(nx, nz) });
    since = (since + l) % 27;
  });
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); wg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const granite = patch(new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), shared, { key: 'granite', vertexHead: 'varying vec3 vNo;', vertex: { begin_vertex: '#include <begin_vertex>\nvNo = normal;' }, fragmentHead: 'varying vec3 vNo;', fragment: { color_fragment: `{
    vec2 p = vec2(dot(vW.xz, normalize(vec2(-vNo.z, vNo.x) + 1e-4)), vW.y) / vec2(1.25, 0.58); if (abs(vNo.y) > 0.5) p = vW.xz / 1.25; p.x += mod(floor(p.y), 2.0) * 0.5; vec2 f = fract(p), id = floor(p); float away = smoothstep(120.0, 25.0, length(vViewPosition));
    float gap = smoothstep(0.0, 0.035, min(f.x, 1.0 - f.x)) * smoothstep(0.0, 0.06, min(f.y, 1.0 - f.y)), h = fract(sin(dot(id, vec2(12.9, 78.2))) * 43758.5), n = texture2D(uNoise, p / 3.0).g, tide = vW.y + (texture2D(uNoise, vW.xz / 7.0).g - 0.5) * 0.9;
    vec3 c = mix(vec3(0.34, 0.325, 0.30), vec3(0.47, 0.45, 0.41), mix(0.5, h, away)) * (0.7 + 0.55 * n) * mix(1.0, 0.5 + 0.5 * gap, away);
    c = mix(vec3(0.045, 0.06, 0.02) * (0.6 + 0.9 * n), c, smoothstep(0.5, 1.5, tide)); c *= mix(0.62, 1.0, smoothstep(1.4, 2.6, tide)); diffuseColor.rgb = c * (1.0 - 0.25 * uWet); }` } });
  put(wg, granite).castShadow = true;

  // The Embankment's lamps, many copies of one.
  const p = new Pile(), M = 0x20242a; p.place(V(0, 0, 0)); p.box('stone', 0xffffff, 0, 0.3, 0, 0.75, 0.6, 0.75); p.tube('metal', M, V(0, 0.6, 0), V(0, 1.15, 0), 0.24, 0.1); p.tube('metal', M, V(0, 1.1, 0), V(0, 3.3, 0), 0.075, 0.05); p.add('lamp', new THREE.SphereGeometry(0.27, 14, 10), 0xfff1d8, new THREE.Matrix4().makeTranslation(0, 3.6, 0)); p.tube('metal', M, V(0, 3.86, 0), V(0, 4.1, 0), 0.12, 0.02, 8);
  const holder = new THREE.Scene(), mats = materials(shared, dark); p.finish(holder, mats);
  const m = new THREE.Matrix4(), made = holder.children.map((c) => { const s = c as THREE.Mesh, im = new THREE.InstancedMesh(s.geometry, s.material as THREE.Material, lamps.length); lamps.forEach((l, i) => im.setMatrixAt(i, m.makeRotationY(l.yaw).setPosition(l.x, T, l.z))); im.computeBoundingSphere(); scene.add(im); return im; });
  return { dispose() { for (const c of clean) c.dispose(); for (const x of made) x.dispose(); for (const x of Object.values(mats)) x.dispose(); } };
}

/** What each arched bridge looks like: fascia, parapet and pier colours, and how high its arches spring. */
const ARCHES: Partial<Record<Bridge['key'], { side: number; rail: number; pier: number; spring: number; crown: number; metal: boolean; piers: number }>> = {
  lambeth: { side: 0xa8322c, rail: 0x3a3d40, pier: 0xd8d2c4, spring: 3.0, crown: 1.5, metal: true, piers: 3.6 },
  westminster: { side: 0x5f8f6d, rail: 0x79a884, pier: 0xc8c2b2, spring: 2.6, crown: 1.3, metal: true, piers: 3.2 },
  waterloo: { side: 0xe4e1d8, rail: 0xd6d3ca, pier: 0xd9d6cd, spring: 4.2, crown: 1.7, metal: false, piers: 4.4 },
  blackfriars: { side: 0xb23a30, rail: 0xf0ede4, pier: 0xc4b8a4, spring: 2.8, crown: 1.4, metal: true, piers: 4.2 },
  blackfriars_rail: { side: 0xcfd4d6, rail: 0xb23a30, pier: 0xbdb7a8, spring: 2.8, crown: 1.6, metal: true, piers: 4.2 },
  southwark: { side: 0x2f7a5b, rail: 0xd9b43c, pier: 0xc9c3b4, spring: 2.8, crown: 1.4, metal: true, piers: 4.0 },
  london: { side: 0xc9c6bd, rail: 0xb9b6ad, pier: 0xc2bfb6, spring: 3.4, crown: 1.9, metal: false, piers: 6.5 },
};

/** Builds a bridge lying along local +Z from the left bank to the right, with the water at y = 0. */
function bridge(p: Pile, b: Bridge, dark: boolean) {
  const L = len(b.left, b.right), W = b.width, D = b.deck, yaw = Math.atan2(b.right.x - b.left.x, b.right.z - b.left.z), ux = (b.right.x - b.left.x) / L, uz = (b.right.z - b.left.z) / L;
  const piers = b.piers.map((q) => (q.x - b.left.x) * ux + (q.z - b.left.z) * uz), ends = [0, ...piers, L];
  // The kit skips what is out of sight by where each piece was placed, so place at the middle.
  p.place(V((b.left.x + b.right.x) / 2, 0, (b.left.z + b.right.z) / 2), yaw); const o = -L / 2, Z = (z: number) => z + o;
  const lampAt = (x: number, z: number, y = D, c = 0x23282c) => { p.tube('metal', c, V(x, y, Z(z)), V(x, y + 4.6, Z(z)), 0.11, 0.07, 8); p.add('lamp', new THREE.SphereGeometry(0.3, 10, 8), 0xfff1d8, new THREE.Matrix4().makeTranslation(x, y + 4.8, Z(z))); };
  const profile = (key: Key, col: number, pts: [number, number][], w: number, x = 0) => p.add(key, new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), { depth: w, bevelEnabled: false, curveSegments: 4 }), col, new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(x + w / 2, 0, o));
  // The way down to street level at each end.
  const ramp = b.key === 'millennium' ? 30 : 62; for (const [z, s] of [[0, -1], [L, 1]] as const) profile('concrete', 0xb9b2a2, [[z - s * 2, D], [z + s * 1, D], [z + s * ramp, LAND], [z + s * ramp, LAND - 1], [z - s * 2, -3]], W);
  const road = (thick = 0.7) => { p.box('concrete', 0x55575a, 0, D - thick / 2, 0, W, thick, L); };
  const parapet = (col: number, key: Key = 'metal', solid = true) => { for (const s of [-1, 1]) { if (solid) p.box(key, col, s * (W / 2 - 0.15), D + 0.55, 0, 0.3, 1.1, L + 4); else { p.box(key, col, s * (W / 2 - 0.1), D + 1.05, 0, 0.1, 0.1, L); p.box(key, col, s * (W / 2 - 0.1), D + 0.55, 0, 0.06, 0.06, L); for (let z = 0; z <= L; z += 3) p.box(key, col, s * (W / 2 - 0.1), D + 0.5, Z(z), 0.09, 1.05, 0.09); } } };

  const A = ARCHES[b.key];
  if (A) {
    road();
    for (let i = 0; i < ends.length - 1; i++) {
      const z0 = ends[i] + (i ? A.piers / 2 : 0), z1 = ends[i + 1] - (i < ends.length - 2 ? A.piers / 2 : 0), top = D - A.crown, N = 26, arch = (lift: number) => Array.from({ length: N + 1 }, (_, k): [number, number] => { const t = (k / N) * 2 - 1; return [z0 + ((z1 - z0) * k) / N, A.spring + (top - A.spring) * (1 - t * t) + lift]; });
      // Side faces above the arch, then ribs (metal bridges) or a solid vault (stone and concrete) between them.
      const skin: [number, number][] = [[z0, D], ...arch(0), [z1, D]];
      if (A.metal) { for (const s of [-1, 1]) { profile('paint', A.side, skin, 0.35, s * (W / 2 - 0.3)); profile('paint', A.rail, [...arch(0), ...arch(0.55).reverse()], 0.3, s * (W / 2 - 0.02)); for (let z = z0 + 2.4; z < z1; z += 2.4) { const t = ((z - z0) / (z1 - z0)) * 2 - 1, y = A.spring + (top - A.spring) * (1 - t * t) + 0.5; if (D - 0.8 - y > 0.5) p.box('paint', A.rail, s * (W / 2 - 0.06), (y + D - 0.8) / 2, Z(z), 0.16, D - 0.8 - y, 0.16); } } for (let k = 1; k < 6; k++) profile('paint', new THREE.Color(A.side).multiplyScalar(0.7).getHex(), [...arch(0), ...arch(0.9).reverse()], 0.4, -W / 2 + (W * k) / 6); }
      else profile('concrete', A.side, skin, W - 0.4);
      p.box(A.metal ? 'paint' : 'concrete', A.rail, 0, D - 0.15, Z((z0 + z1) / 2), W + 0.5, 0.45, z1 - z0 + A.piers);
    }
    for (const z of piers) { p.box('concrete', A.pier, 0, (A.spring + 0.6) / 2 - 2.5, Z(z), W + 1, A.spring + 5.6, A.piers); for (const s of [-1, 1]) { p.add('concrete', new THREE.CylinderGeometry(A.piers / 2, A.piers / 2 + 0.2, A.spring + 5, 18), A.pier, new THREE.Matrix4().makeTranslation(s * (W / 2 + 0.5), A.spring / 2 - 2.4, Z(z))); p.box('concrete', A.pier, s * (W / 2 - 0.1), (A.spring + D + 1.3) / 2, Z(z), 1.5, D + 1.3 - A.spring, A.piers * 0.72); p.box('concrete', A.pier, s * (W / 2 - 0.1), D + 1.35, Z(z), 1.9, 0.35, A.piers * 0.9); } }
    parapet(A.rail, A.metal ? 'paint' : 'concrete');
    for (let i = 0; i <= 12; i++) for (const s of [-1, 1]) lampAt(s * (W / 2 - 0.3), (L * i) / 12, D + 1.05, b.key === 'westminster' ? 0x5f8f6d : 0x23282c);
  }
  if (b.key === 'blackfriars') for (const z of piers) for (const s of [-1, 1]) { p.tube('paint', 0x8c4038, V(s * (W / 2 + 0.9), A!.spring + 0.4, Z(z)), V(s * (W / 2 + 0.9), D - 1.2, Z(z)), 1.25, 1.15, 20); p.tube('concrete', 0xe6e0d2, V(s * (W / 2 + 0.9), D - 1.2, Z(z)), V(s * (W / 2 + 0.9), D + 0.2, Z(z)), 1.3, 1.9, 20); }
  if (b.key === 'blackfriars_rail') {
    // The station on the bridge, under a roof of solar panels, and the red columns left from the old bridge beside it.
    for (const s of [-1, 1]) p.box('glass', 0x4c6470, s * (W / 2 - 0.4), D + 3.4, 0, 0.25, 4.4, L * 0.97); p.box('paint', 0xe4e7e8, 0, D + 6.0, 0, W + 1.5, 0.5, L * 0.99);
    for (let k = 0; k < 17; k++) { const z = Z(L * ((k + 0.5) / 17)); p.box('glass', 0x16233c, 0, D + 7.2, z, W - 1, 0.18, L / 17 - 1.6, 0, -0.24); }
    for (const z of piers) for (const x of [-W / 2 - 6, -W / 2 - 11, -W / 2 - 16]) { p.box('concrete', 0x9a9384, x, 0.2, Z(z), 4, 3.4, 4); p.tube('paint', 0xb3362c, V(x, 1.8, Z(z)), V(x, D - 0.6, Z(z)), 1.35, 1.25, 22); p.tube('paint', 0xb3362c, V(x, D - 0.6, Z(z)), V(x, D + 0.5, Z(z)), 1.3, 1.95, 22); }
  }
  if (b.key === 'southwark') for (const z of piers) for (const s of [-1, 1]) p.box('concrete', 0xcfc9ba, s * (W / 2 + 0.1), D + 2.4, Z(z), 2.2, 2.4, 2.6);
  if (b.key === 'lambeth') for (const z of [0, L]) for (const s of [-1, 1]) { p.tube('concrete', 0xd8d2c4, V(s * (W / 2 + 0.6), LAND, Z(z)), V(s * (W / 2 + 0.6), D + 9, Z(z)), 1.0, 0.5, 4); p.add('concrete', new THREE.SphereGeometry(0.75, 14, 10), 0xd8d2c4, new THREE.Matrix4().makeTranslation(s * (W / 2 + 0.6), D + 9.6, Z(z))); }

  if (b.key === 'hungerford') {
    // Lattice girders for the trains, and a white cable-stayed footbridge on each side.
    p.box('metal', 0x4d5558, 0, D - 0.4, 0, W, 0.8, L); const H = 4.4;
    for (const s of [-1, 1]) { for (const y of [D - 0.6, D + H]) p.box('metal', 0x59646a, s * (W / 2), y, 0, 0.6, 0.6, L); const n = Math.round(L / 4.4); for (let i = 0; i < n; i++) { const z = Z((L * i) / n), e = Z((L * (i + 1)) / n); p.tube('metal', 0x59646a, V(s * (W / 2), D - 0.5, z), V(s * (W / 2), D + H, e), 0.17, 0.17, 5); p.tube('metal', 0x59646a, V(s * (W / 2), D + H, z), V(s * (W / 2), D - 0.5, e), 0.17, 0.17, 5); } }
    for (const z of piers) { for (const x of [-W * 0.4, W * 0.4]) p.tube('concrete', 0x8b8375, V(x, -3, Z(z)), V(x, D - 0.8, Z(z)), 2.3, 2.1, 22);
      for (const s of [-1, 1]) { const x = s * (W / 2 + 6), foot = V(s * (W / 2 + 3.2), 1, Z(z)), tip = V(s * (W / 2 + 10.5), D + 21, Z(z)); p.tube('concrete', 0xc9c6bd, V(foot.x, -3, foot.z), V(foot.x, 1.6, foot.z), 1.4, 1.2, 16); p.tube('paint', 0xf3f4f2, foot, tip, 0.42, 0.22, 12); for (let k = -4; k <= 4; k++) if (k) { const e = V(x + (k % 2 ? 2 : -2), D + 0.1, Z(z + k * 5.4)); p.tube('metal', 0xe4e6e5, tip, e, 0.045, 0.045, 4); } p.tube('metal', 0xe4e6e5, tip, V(s * (W / 2), D + 3, Z(z)), 0.07, 0.07, 5); } }
    for (const s of [-1, 1]) { const x = s * (W / 2 + 6); p.box('concrete', 0xd9d9d4, x, D - 0.1, 0, 4.4, 0.32, L + 10); for (const e of [-2.1, 2.1]) { p.box('paint', 0xeff1f0, x + e, D + 1.1, 0, 0.07, 0.08, L + 10); p.box('metal', 0xcfd3d3, x + e, D + 0.55, 0, 0.03, 0.05, L + 10); } }
  }
  if (b.key === 'cannon_street') {
    p.box('metal', 0x5f7466, 0, D - 1.1, 0, W, 2.2, L); for (const s of [-1, 1]) { p.box('metal', 0x7b9183, s * (W / 2 + 0.1), D + 0.2, 0, 0.3, 0.35, L); p.box('metal', 0x7b9183, s * (W / 2 + 0.1), D - 2.1, 0, 0.35, 0.3, L); for (let z = 0; z < L; z += 2.6) p.box('metal', 0x6d8475, s * (W / 2 + 0.08), D - 1, Z(z), 0.16, 2, 0.2); }
    for (const z of piers) for (let k = 0; k < 6; k++) { const x = -W / 2 + 2 + ((W - 4) * k) / 5; p.tube('concrete', 0xb5afa2, V(x, -3, Z(z)), V(x, D - 3.2, Z(z)), 1.35, 1.25, 16); p.tube('concrete', 0xb5afa2, V(x, D - 3.2, Z(z)), V(x, D - 2.2, Z(z)), 1.3, 1.9, 16); }
    parapet(0x7b9183, 'metal', false);
  }
  if (b.key === 'millennium') {
    p.box('paint', 0xc9ced2, 0, D - 0.15, 0, W, 0.3, L + 8); for (const s of [-1, 1]) { p.box('metal', 0xd7dcdf, s * (W / 2), D + 1.05, 0, 0.07, 0.07, L); for (let z = 0; z < L; z += 4) p.box('metal', 0xd7dcdf, s * (W / 2), D + 0.5, Z(z), 0.05, 1.1, 0.05); }
    for (const z of piers) { p.add('concrete', new THREE.CylinderGeometry(2.2, 2.6, 5, 20), 0xc5c1b6, new THREE.Matrix4().makeScale(1.8, 1, 1).setPosition(0, -0.6, Z(z))); p.tube('metal', 0xb9bfc3, V(0, 1.8, Z(z)), V(0, D - 3.4, Z(z)), 1.1, 0.8, 16); for (const s of [-1, 1]) p.tube('metal', 0xb9bfc3, V(0, D - 3.6, Z(z)), V(s * 8, D + 1.3, Z(z)), 0.55, 0.3, 12); }
    // Four cables a side that dip only slightly between the piers.
    const pts = [[-6, D - 0.5], [piers[0], D + 1.3], [(piers[0] + piers[1]) / 2, D - 1.0], [piers[1], D + 1.3], [L + 6, D - 0.5]]; for (const s of [-1, 1]) for (let c = 0; c < 4; c++) { const x = (z: number) => s * (3.4 + 4.2 * Math.max(0, 1 - Math.min(...piers.map((q) => Math.abs(q - z))) / 70) + c * 0.32); const curve = new THREE.CatmullRomCurve3(pts.map(([z, y]) => V(x(z), y, Z(z)))); p.add('metal', new THREE.TubeGeometry(curve, 50, 0.07, 5), 0xd2d7da); }
    for (let z = 4; z < L; z += 8) { const near = Math.max(0, 1 - Math.min(...piers.map((q) => Math.abs(q - z))) / 70); p.box('metal', 0xc2c8cb, 0, D - 0.4, Z(z), 7 + near * 8.6, 0.16, 0.3); }
  }
  if (b.key === 'tower') {
    // The two towers themselves are in the building data; this adds the roadway, walkways, chains and end towers.
    const blue = 0x5fa3c7, white = 0xeef1f2, [a, c] = piers, T = 10.5; road(1.1); parapet(blue, 'paint');
    for (const z of [a, c]) { p.box('concrete', 0xbdb6a6, 0, 3, Z(z), 30, 12, 20); for (const s of [-1, 1]) p.add('concrete', new THREE.CylinderGeometry(10, 10.4, 12, 24, 1, false), 0xbdb6a6, new THREE.Matrix4().makeScale(0.75, 1, 1).setPosition(s * 15, 3, Z(z))); }
    // Lifting halves of the roadway: arched girders in blue and white.
    for (const s of [-1, 1]) { const m = (a + c) / 2, half = (c - a) / 2 - T * 0.8, arc = Array.from({ length: 17 }, (_, k): [number, number] => { const t = (k / 16) * 2 - 1; return [m + half * t, D - 1.0 - 3.4 * t * t]; }); profile('paint', blue, [[m - half, D - 0.2], ...arc, [m + half, D - 0.2]], 0.5, s * (W / 2 - 0.2)); profile('paint', white, [...arc, ...arc.map(([z, y]): [number, number] => [z, y + 0.45]).reverse()], 0.3, s * (W / 2 + 0.15)); }
    for (const x of [-4.6, 4.6]) { for (const y of [38.2, 41.6]) p.box('paint', y > 40 ? white : blue, x, y, Z((a + c) / 2), 3.2, 0.5, c - a - T); for (const e of [-1.5, 1.5]) for (let i = 0; i < 12; i++) { const z = (k: number) => Z(a + T / 2 + ((c - a - T) * k) / 12); p.tube('paint', blue, V(x + e, 38.4, z(i)), V(x + e, 41.5, z(i + 1)), 0.11, 0.11, 5); p.tube('paint', blue, V(x + e, 41.5, z(i)), V(x + e, 38.4, z(i + 1)), 0.11, 0.11, 5); } p.box('glass', 0x4a6472, x, 39.9, Z((a + c) / 2), 2.9, 2.6, c - a - T); }
    for (const [z0, z1] of [[a - T / 2, 4], [c + T / 2, L - 4]]) {
      const N = 18, y = (t: number) => 40 - 36 * t + (t * t * 4 - 0) + (D + 17 - 8) * 0 + 24 * t * t * 0.62, at = (t: number) => z0 + (z1 - z0) * t;
      for (const s of [-1, 1]) for (let i = 0; i < N; i++) { const x = s * (W / 2 + 0.4), t0 = i / N, t1 = (i + 1) / N, deep = (t: number) => 0.5 + 3.4 * Math.sin(Math.PI * Math.min(1, t * 1.05)); p.tube('paint', blue, V(x, y(t0), Z(at(t0))), V(x, y(t1), Z(at(t1))), 0.32, 0.32, 8); p.tube('paint', blue, V(x, Math.max(D, y(t0) - deep(t0)), Z(at(t0))), V(x, Math.max(D, y(t1) - deep(t1)), Z(at(t1))), 0.26, 0.26, 8); p.tube('paint', white, V(x, y(t0), Z(at(t0))), V(x, Math.max(D, y(t1) - deep(t1)), Z(at(t1))), 0.11, 0.11, 5); p.tube('paint', white, V(x, Math.max(D, y(t0) - deep(t0)), Z(at(t0))), V(x, D, Z(at(t0))), 0.1, 0.1, 5); }
      const e = z1; for (const s of [-1, 1]) { p.box('gothic', 0xcfc5ae, s * (W / 2 + 1), (D + 14) / 2, Z(e), 5, D + 14, 6); p.add('roofing', new THREE.ConeGeometry(4.3, 6, 4), 0x5d666e, new THREE.Matrix4().makeRotationY(Math.PI / 4).setPosition(s * (W / 2 + 1), D + 17, Z(e))); } p.box('gothic', 0xcfc5ae, 0, D + 11, Z(e), W - 2, 5, 4.5);
    }
    if (dark) for (const z of [a, c]) for (const s of [-1, 1]) p.add('lamp', new THREE.SphereGeometry(0.4, 10, 8), 0xfff1d8, new THREE.Matrix4().makeTranslation(s * 9, D + 1.6, Z(z + 10)));
  }
}

/** The London Eye, leaning its legs back over the bank and turning slowly. */
function eye(scene: THREE.Scene, mats: Record<Key, THREE.Material>) {
  const { a, b, diameter, top } = THAMES.eye, R = diameter / 2, hub = V((a.x + b.x) / 2, top - R, (a.z + b.z) / 2), yaw = Math.atan2(b.x - a.x, b.z - a.z), W = 0xeef1f3;
  const group = new THREE.Group(), wheel = new THREE.Group(), take = (p: Pile, to: THREE.Object3D) => { const s = new THREE.Scene(); p.finish(s, mats); to.add(...s.children); }; group.position.copy(hub); group.rotation.y = yaw; group.add(wheel); scene.add(group);
  const p = new Pile(), at = (t: number, r: number, x: number) => V(x, Math.cos(t) * r, Math.sin(t) * r), N = 64; p.place(V(0, 0, 0)); // the wheel stands in local Y and Z
  for (let i = 0; i < N; i++) { const t = (i / N) * Math.PI * 2, u = ((i + 1) / N) * Math.PI * 2, m = (t + u) / 2; for (const x of [-3.2, 3.2]) p.tube('paint', W, at(t, R - 1.5, x), at(u, R - 1.5, x), 0.32, 0.32, 7); p.tube('paint', W, at(t, R - 6, 0), at(u, R - 6, 0), 0.32, 0.32, 7); p.tube('paint', W, at(t, R - 1.5, -3.2), at(t, R - 1.5, 3.2), 0.17, 0.17, 5); for (const x of [-3.2, 3.2]) { p.tube('paint', W, at(t, R - 1.5, x), at(m, R - 6, 0), 0.15, 0.15, 5); p.tube('paint', W, at(u, R - 1.5, x), at(m, R - 6, 0), 0.15, 0.15, 5); } p.tube('metal', 0xd5dadd, at(t, 1.6, i % 2 ? 3.4 : -3.4), at(t, R - 6, 0), 0.055, 0.055, 4); }
  take(p, wheel);
  const pod = new Pile(); pod.place(V(0, 0, 0)); pod.add('glass', new THREE.SphereGeometry(1, 18, 12), 0x9fb9c6, new THREE.Matrix4().makeScale(3.9, 2.0, 2.0)); pod.box('paint', W, 0, -1.2, 0, 5.4, 0.35, 2.6); for (const x of [-1.7, 1.7]) pod.add('paint', new THREE.TorusGeometry(2.0, 0.12, 6, 24).rotateY(Math.PI / 2), W, new THREE.Matrix4().makeTranslation(x, 0, 0));
  const pods = Array.from({ length: 32 }, () => { const g = new THREE.Group(); take(pod, g); group.add(g); return g; });
  // The hub, held out over the river by two legs and a pair of cables. The land is on the side the city is.
  const still = new Pile(), side = Math.sin(yaw + Math.PI / 2) > 0 ? 1 : -1, foot = -hub.y + LAND; still.place(V(0, 0, 0)); still.tube('paint', W, V(-7, 0, 0), V(7, 0, 0), 1.9, 1.9, 20);
  for (const s of [-1, 1]) { still.tube('paint', W, V(side * 7, 0, 0), V(side * 24, foot, s * 27), 1.25, 1.6, 16); still.tube('metal', 0xd5dadd, V(side * 7, 0, 0), V(side * 62, foot, s * 9), 0.16, 0.16, 6); } still.box('concrete', 0xc6c2b8, 0, foot - 1, 0, 18, 1.6, 46); take(still, group);
  return (time: number) => { const t = time * 0.02; wheel.rotation.x = t; pods.forEach((g, i) => { const a2 = (i / 32) * Math.PI * 2 + t; g.position.set(0, Math.cos(a2) * (R + 0.9), Math.sin(a2) * (R + 0.9)); }); };
}

/** A sightseeing boat, bow towards local +Z. */
function cruiser(p: Pile, i: number) {
  const c = [0x1b3f77, 0xb3262b, 0x1f5c4a, 0x24282d][i % 4], s = new THREE.Shape(); s.moveTo(-3, -13); s.lineTo(3, -13); s.lineTo(3.1, 5); s.quadraticCurveTo(2.7, 11, 0, 15); s.quadraticCurveTo(-2.7, 11, -3.1, 5); s.closePath();
  const hull = (h: number) => new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2).scale(1, 1, -1);
  p.add('paint', hull(1.5), c, new THREE.Matrix4().makeTranslation(0, -0.3, 0)); p.add('paint', hull(0.25), 0xf5f5f1, new THREE.Matrix4().makeTranslation(0, 1.2, 0)); p.box('glass', 0x223140, 0, 2.3, -2.5, 5.0, 1.7, 17); p.box('paint', 0xf5f5f1, 0, 3.25, -2.5, 5.5, 0.25, 18.5); for (let z = -11; z <= 6; z += 2.4) for (const x of [-2.52, 2.52]) p.box('paint', 0xf5f5f1, x, 2.3, z, 0.12, 1.8, 0.28);
  p.box('paint', 0xf5f5f1, 0, 4.2, 4, 2.8, 1.7, 2.6); p.box('glass', 0x223140, 0, 4.5, 4, 2.9, 0.8, 2.7); for (const x of [-2.6, 2.6]) p.box('metal', 0xe8e8e4, x, 4.3, -5, 0.05, 0.05, 13); for (let z = -11; z < 2; z += 1.7) for (const x of [-1.3, 1.3]) p.box('timber', [0xc79a1e, 0x1b3f77][i % 2], x, 3.7, z, 1.6, 0.5, 0.45);
}
function bus(p: Pile) { const r = 0xc4161c; p.box('paint', r, 0, 2.35, 0, 2.5, 4.0, 11); for (const y of [1.75, 3.5]) { for (const x of [-1.26, 1.26]) p.box('glass', 0x141a20, x, y, 0, 0.04, 0.95, 9.8); for (const z of [-5.51, 5.51]) p.box('glass', 0x141a20, 0, y, z, 2.1, 1.05, 0.04); } for (let z = -4.2; z < 5; z += 1.4) for (const x of [-1.27, 1.27]) p.box('paint', r, x, 2.6, z, 0.05, 3, 0.16); p.box('paint', 0xf4f4f0, 0, 4.38, 0, 2.3, 0.1, 10.6); for (const z of [-3.4, 3.4]) for (const x of [-1.1, 1.1]) p.add('metal', new THREE.CylinderGeometry(0.5, 0.5, 0.35, 14).rotateZ(Math.PI / 2), 0x15171a, new THREE.Matrix4().makeTranslation(x, 0.5, z)); p.box('lamp', 0xfff1d8, -0.8, 0.95, 5.53, 0.3, 0.2, 0.04); p.box('lamp', 0xfff1d8, 0.8, 0.95, 5.53, 0.3, 0.2, 0.04); }
function cab(p: Pile) { p.box('paint', 0x14161a, 0, 0.75, 0, 1.8, 0.85, 4.5); p.box('glass', 0x1b232b, 0, 1.42, -0.3, 1.6, 0.6, 2.6); p.box('paint', 0x14161a, 0, 1.75, -0.3, 1.55, 0.1, 2.4); p.box('lamp', 0xffb648, 0, 1.86, 0.5, 0.5, 0.14, 0.18); for (const z of [-1.4, 1.4]) for (const x of [-0.8, 0.8]) p.add('metal', new THREE.CylinderGeometry(0.33, 0.33, 0.25, 12).rotateZ(Math.PI / 2), 0x101113, new THREE.Matrix4().makeTranslation(x, 0.33, z)); }

/** How far a spot is from the rowing line. */
export const offLine = (x: number, z: number) => Math.min(...THAMES.line.map((q) => Math.hypot(q.x - x, q.z - z)));

/** Closest a moored boat's middle may be to the rowing line: the outer lane, an oar, and half a boat lying askew. */
export const MOORING_CLEAR = 24;

/** Where boats are moored: between the bridges on both sides, nearer the bank where the rowing line comes close. */
export function moorings() {
  const route = THAMES.bridges.map((b) => ({ x: (b.left.x + b.right.x) / 2, z: (b.left.z + b.right.z) / 2, b })), out: { x: number; z: number; yaw: number; cruiser: boolean; look: number }[] = [];
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i], c = route[i + 1], l = len(a, c), n = Math.floor(l / 150); if (l < 260) continue;
    for (const side of ['left', 'right'] as const) for (let k = 0; k < n; k++) {
      const t = (k + 0.5 + (rand(i, k + 3) - 0.5) * 0.4) / n, bankX = a.b[side].x + (c.b[side].x - a.b[side].x) * t, bankZ = a.b[side].z + (c.b[side].z - a.b[side].z) * t, midX = a.x + (c.x - a.x) * t, midZ = a.z + (c.z - a.z) * t;
      const spot = [0.36, 0.3, 0.24, 0.18, 0.12].map((q) => ({ x: bankX + (midX - bankX) * q, z: bankZ + (midZ - bankZ) * q })).find(({ x, z }) => Math.hypot(x - 2855, z + 1262) >= 170 && wet(x, z, 14) && offLine(x, z) >= MOORING_CLEAR); // leave room round HMS Belfast
      if (!spot) continue;
      const cruiser = rand(i * 7, k) < 0.62;
      out.push({ ...spot, cruiser, look: cruiser ? i * 3 + k : i + k, yaw: cruiser ? Math.atan2(c.x - a.x, c.z - a.z) + (rand(i, k) < 0.5 ? Math.PI : 0) + (rand(k, i) - 0.5) * 0.2 : rand(k, i + 4) * 6 });
    }
  }
  return out;
}

export function createLondon(scene: THREE.Scene, city: City, shared: Shared, dark: boolean) {
  const mats = materials(shared, dark), p = new Pile(), ground = banks(scene, city, shared, dark), walls = createCity(scene, city, shared, dark);
  for (const b of THAMES.bridges) bridge(p, b, dark);

  // Floating piers with a gangway roof, and boats moored where the river is widest.
  for (const o of THAMES.piers) { const s = new THREE.Shape(o.map((q) => new THREE.Vector2(q.x, -q.z))), c = o[0]; if (o.length < 3) continue; p.place(V(c.x, 0, c.z)); p.add('concrete', new THREE.ExtrudeGeometry(s, { depth: 1.4, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(-c.x, 0, -c.z), 0x8d9296, new THREE.Matrix4().makeTranslation(0, -0.2, 0)); }
  for (const m of moorings()) { p.place(V(m.x, m.cruiser ? 0 : 0.1, m.z), m.yaw); if (m.cruiser) cruiser(p, m.look); else boat(p, m.look, true); }
  p.finish(scene, mats); const turnEye = eye(scene, mats);

  // Buses and cabs crossing the road bridges.
  const kit = (make: (p: Pile) => void) => { const q = new Pile(), s = new THREE.Scene(); q.place(V(0, 0, 0)); make(q); q.finish(s, mats); return s.children as THREE.Mesh[]; }, moulds = [kit(bus), kit(cab)];
  const traffic = THAMES.bridges.filter((b) => ['lambeth', 'westminster', 'waterloo', 'blackfriars', 'southwark', 'london', 'tower'].includes(b.key)).flatMap((b, i) => Array.from({ length: 5 }, (_, k) => { const g = new THREE.Group(); for (const m of moulds[k % 5 < 3 ? 0 : 1]) { const c = new THREE.Mesh(m.geometry, m.material); c.castShadow = true; g.add(c); } scene.add(g); return { g, b, L: len(b.left, b.right), way: k % 2 ? 1 : -1, off: rand(i, k) * 400, v: 6.5 }; }));
  const update = (cam: THREE.Vector3, time: number) => {
    turnEye(time);
    for (const t of traffic) { const { left: a, right: b } = t.b, span = t.L + 120; t.g.visible = Math.hypot((a.x + b.x) / 2 - cam.x, (a.z + b.z) / 2 - cam.z) < 1300; if (!t.g.visible) continue;
      const s = ((time * t.v + t.off + span * 10) % span) - 60, d = t.way > 0 ? s : t.L - s, ux = (b.x - a.x) / t.L, uz = (b.z - a.z) / t.L, side = Math.min(5, t.b.width / 2 - 2.6), over = Math.max(0, -d, d - t.L);
      t.g.position.set(a.x + ux * d - uz * side * t.way, t.b.deck - (over / 62) * (t.b.deck - LAND) + 0.05, a.z + uz * d + ux * side * t.way); t.g.rotation.y = Math.atan2(ux * t.way, uz * t.way); }
  };
  update(V(0, 0, 0), 0);
  return { update, dispose() { ground.dispose(); walls.dispose(); for (const m of Object.values(mats)) m.dispose(); } };
}

/** Light-weight trees for the simpler graphics settings. */
export function simpleTrees(city: City) {
  const crown = new THREE.IcosahedronGeometry(1, 1), trunk = new THREE.CylinderGeometry(0.16, 0.24, 6, 5).translate(0, 3, 0), n = city.trees.length, g = new THREE.Group(), m = new THREE.Matrix4(), c = new THREE.Color();
  const a = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), n), b = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x6d5a44, roughness: 1 }), n);
  city.trees.forEach(({ x, z }, i) => { const s = 3.4 + rand(x, z) * 1.8; a.setMatrixAt(i, m.makeScale(s, s * 1.15, s).setPosition(x, LAND + 5 + s, z)); a.setColorAt(i, c.setHSL(0.26 + rand(z, x) * 0.05, 0.45, 0.3 + rand(x + 1, z) * 0.08)); b.setMatrixAt(i, m.makeTranslation(x, LAND, z)); });
  a.castShadow = true; g.add(a, b); return g;
}

/** Whether a spot is in the river and at least `clear` metres from the bank. */
export function wet(x: number, z: number, clear = 0) {
  const r = THAMES.banks; let inside = false, best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j]; if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    const dx = b.x - a.x, dz = b.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(a.x + dx * t - x, a.z + dz * t - z));
  }
  return inside && best >= clear;
}
