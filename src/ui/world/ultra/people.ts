// Ultra models: a road bike with a rider, a runner, and a sculler in a racing boat.
import * as THREE from 'three';
import { mat, rod } from '../../models';
import type { Model, Who } from '../../scene3d';
import { GHOST_PAINT, myBoatPaint, type BoatPaint } from '../../../sim/rowGame';
import { createBody, type Body, type BodyData, type Outfit } from './body';
import type { Shared } from './glsl';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const RIDER: Outfit = { main: 0x1d4fd8, second: 0xf5f7fa, dark: 0x0d1119, skin: 0xc98f6b, hair: 0x2c1d12, shoe: 0xf2f2f0, sole: 0x141414, sock: 0xf5f7fa, glove: 0x14171d, sleeve: 0.72, leg: 0.68, bib: true };
const RUNNER: Outfit = { ...RIDER, main: 0xf0641e, shoe: 0x2fd0c0, sole: 0xf5f5f5, glove: null, sleeve: 0.62, leg: 0.42, bib: false };
const COLOURS = [[0xc81e3a, 0xffffff], [0x0e8f63, 0xf4e04d], [0xf2b705, 0x15181f], [0x7a2fd0, 0xf0f0f0], [0xf5f5f5, 0xd01f2e], [0x0b1a3a, 0x3fd0ff], [0xff6f3c, 0x10233f], [0x1fa7c9, 0xffffff]];
const SKINS = [0xc98f6b, 0xe0ac88, 0x8a5a3c, 0xb27a55, 0x5d3b28], FRAMES = [0xe8571a, 0x15181f, 0xe9ecef, 0x146b9c, 0x9b1c31, 0x2d6a4f];
const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
/** Your own kit, or a different one for everybody else. */
function look(base: Outfit, id: string) { if (id === 'me') return { outfit: base, frame: FRAMES[0], helmet: 0xf7f7f7 }; const h = hash(id), [main, second] = COLOURS[h % COLOURS.length]; return { outfit: { ...base, main, second, skin: SKINS[(h >> 4) % SKINS.length] }, frame: FRAMES[(h >> 7) % FRAMES.length], helmet: h & 1024 ? second : 0x15181f }; }

/** Joins many small parts that share a material into one, so a bike costs only a few draws. */
function merge(root: THREE.Group) {
  const sets = new Map<THREE.Material, THREE.Mesh[]>(); root.updateMatrixWorld(true);
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const k = m.material as THREE.Material; sets.set(k, [...(sets.get(k) ?? []), m]); } });
  const out = new THREE.Group();
  for (const [k, list] of sets) {
    const pos: number[] = [], nor: number[] = [], v = V(0, 0, 0), nm = new THREE.Matrix3();
    for (const m of list) {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, p = g.attributes.position, n = g.attributes.normal; nm.getNormalMatrix(m.matrixWorld);
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p as THREE.BufferAttribute, i).applyMatrix4(m.matrixWorld); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n as THREE.BufferAttribute, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const m = new THREE.Mesh(g, k); m.castShadow = m.receiveShadow = true; out.add(m);
  }
  return out;
}

const BB = V(0, 0.275, 0.055), CRANK = 0.172, R = 0.34, REAR = V(0, R, 0.465), FRONT = V(0, R, -0.53);

/** A carbon-look aero road bike. */
function bike(frameColour: number) {
  const root = new THREE.Group(), still = new THREE.Group();
  const paint = mat(frameColour, 0.22, 0.15, { clearcoat: 1, clearcoatRoughness: 0.08 }), black = mat(0x14161a, 0.55, 0.1), carbon = mat(0x1a1c20, 0.3, 0.3, { clearcoat: 0.7 }), metal = mat(0xb9bfc7, 0.25, 1), rubber = mat(0x0d0d0e, 0.92, 0), tape = mat(0x18191c, 0.85, 0);
  const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material, r2 = r, flat = 1) => { const t = rod(a, b, r, m, r2); t.geometry.dispose(); t.geometry = new THREE.CylinderGeometry(r2, r, a.distanceTo(b), 20); t.scale.x = flat; still.add(t); return t; };
  const ball = (p: THREE.Vector3, r: number, m: THREE.Material, s = V(1, 1, 1)) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), m); o.position.copy(p); o.scale.copy(s); still.add(o); return o; };
  const curve = (pts: THREE.Vector3[], r: number, m: THREE.Material, n = 40) => still.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), n, r, 12), m));
  const seat = V(0, 0.78, 0.195), headTop = V(0, 0.83, -0.355), headLow = V(0, 0.67, -0.405);
  tube(BB, seat, 0.027, paint, 0.022, 0.62); tube(BB, headLow, 0.036, paint, 0.031, 0.72); tube(seat, headTop, 0.021, paint, 0.025, 0.7); tube(headLow, headTop, 0.032, paint, 0.027, 0.8); ball(BB, 0.043, paint, V(1.1, 1, 1));
  for (const s of [-1, 1]) {
    curve([V(0.035 * s, BB.y, BB.z + 0.02), V(0.055 * s, 0.30, 0.25), V(0.066 * s, R, REAR.z)], 0.0125, paint);
    curve([V(0.012 * s, 0.70, 0.18), V(0.05 * s, 0.56, 0.29), V(0.064 * s, R + 0.01, REAR.z)], 0.0085, paint);
    curve([V(0.022 * s, 0.665, -0.41), V(0.05 * s, 0.61, -0.43), V(0.056 * s, 0.46, -0.48), V(0.052 * s, R, FRONT.z)], 0.014, paint);
  }
  tube(seat, V(0, 0.955, 0.24), 0.0135, carbon, 0.0135, 0.7); ball(V(0, 0.672, -0.412), 0.036, paint, V(1, 0.8, 1));
  // Saddle: wide at the back, narrow nose.
  const sg = new THREE.SphereGeometry(1, 32, 16), sp = sg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) { const z = sp.getZ(i), w = 0.024 + 0.05 * THREE.MathUtils.smoothstep(z, -0.25, 0.75); sp.setXYZ(i, sp.getX(i) * w, sp.getY(i) * (sp.getY(i) > 0 ? 0.016 : 0.03) + 0.985, z * 0.135 + 0.225); }
  sg.computeVertexNormals(); still.add(new THREE.Mesh(sg, black));
  // Bars, hoods and levers.
  tube(headTop, V(0, 0.865, -0.365), 0.018, carbon); tube(V(0, 0.862, -0.365), V(0, 0.88, -0.475), 0.017, carbon);
  for (const s of [-1, 1]) {
    curve([V(0, 0.88, -0.48), V(0.12 * s, 0.881, -0.478), V(0.19 * s, 0.882, -0.495), V(0.208 * s, 0.876, -0.545), V(0.212 * s, 0.83, -0.588), V(0.216 * s, 0.77, -0.565), V(0.218 * s, 0.752, -0.5), V(0.218 * s, 0.752, -0.445)], 0.0155, tape, 70);
    curve([V(0.208 * s, 0.888, -0.53), V(0.207 * s, 0.9, -0.575), V(0.205 * s, 0.925, -0.61)], 0.0185, rubber, 20); ball(V(0.205 * s, 0.932, -0.612), 0.021, rubber, V(0.85, 1.2, 0.9));
    curve([V(0.206 * s, 0.895, -0.615), V(0.212 * s, 0.84, -0.628), V(0.217 * s, 0.785, -0.612)], 0.0062, carbon, 20);
  }
  tube(V(0, 0.902, -0.53), V(0, 0.894, -0.615), 0.012, black); const gps = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.08), black); gps.position.set(0, 0.908, -0.6); gps.rotation.x = 0.12; still.add(gps);
  // Gears, chain, bottles.
  const ring = (r: number, t: number, x: number, c: THREE.Vector3, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 48), m); o.rotation.y = Math.PI / 2; o.position.set(x, c.y, c.z); still.add(o); };
  ring(0.103, 0.0035, 0.047, BB, metal); ring(0.08, 0.003, 0.042, BB, carbon); for (let i = 0; i < 9; i++) ring(0.052 - i * 0.0036, 0.0022, 0.022 + i * 0.0036, REAR, metal);
  tube(V(0.045, BB.y + 0.104, BB.z), V(0.04, R + 0.036, REAR.z), 0.0036, metal); tube(V(0.045, BB.y - 0.104, BB.z), V(0.042, 0.175, REAR.z + 0.01), 0.0036, metal); tube(V(0.042, 0.17, REAR.z + 0.01), V(0.044, R - 0.04, REAR.z), 0.012, carbon, 0.009, 0.4);
  const flask = mat(0xf2f4f6, 0.45, 0), at = BB.clone().lerp(headLow, 0.52), dir = headLow.clone().sub(BB).normalize(), off = V(0, 0.066, 0.036);
  tube(at.clone().add(off).addScaledVector(dir, -0.09), at.clone().add(off).addScaledVector(dir, 0.075), 0.036, flask); tube(at.clone().add(off).addScaledVector(dir, 0.075), at.clone().add(off).addScaledVector(dir, 0.105), 0.03, black, 0.014);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.04, 0.014), new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1208, emissiveIntensity: 2.2 })); tail.position.set(0, 0.86, 0.245); still.add(tail);
  root.add(merge(still));

  const wheels = [REAR, FRONT].map((hub, k) => {
    const w = new THREE.Group(), deep = 0.05;
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(R - 0.0135, 0.0135, 14, 80), rubber); tyre.rotation.y = Math.PI / 2;
    const pts = [[R - 0.022, -0.0125], [R - 0.022 - deep * 0.5, -0.0135], [R - 0.026 - deep, -0.004], [R - 0.026 - deep, 0.004], [R - 0.022 - deep * 0.5, 0.0135], [R - 0.022, 0.0125]].map(([r, y]) => new THREE.Vector2(r, y));
    const rim = new THREE.Mesh(new THREE.LatheGeometry(pts, 80), carbon); rim.rotation.z = Math.PI / 2;
    const hubM = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 18), black); hubM.rotation.z = Math.PI / 2;
    const disc = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.0065, 4, 40), metal); disc.rotation.y = Math.PI / 2; disc.scale.z = 0.25; disc.position.x = -0.042;
    w.add(tyre, rim, hubM, disc);
    for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2, b = a + (i % 2 ? 0.35 : -0.35), x = i % 4 < 2 ? 0.032 : -0.032; w.add(rod(V(x, Math.cos(b) * 0.02, Math.sin(b) * 0.02), V(0, Math.cos(a) * (R - 0.07), Math.sin(a) * (R - 0.07)), 0.0011, metal)); }
    const g = new THREE.Group(); g.add(merge(w)); g.position.copy(hub); g.name = k ? 'front' : 'rear'; root.add(g); return g;
  });
  const cranks = new THREE.Group(), arms = new THREE.Group();
  for (const s of [-1, 1]) { const o = rod(V(0.058 * s, 0, 0), V(0.075 * s, 0, CRANK * s), 0.0125, carbon, 0.0095); arms.add(o); const p = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.012, 0.065), black); p.position.set(0.112 * s, 0, CRANK * s); p.name = 'pedal'; arms.add(p); }
  cranks.add(merge(arms)); cranks.position.copy(BB); root.add(cranks);
  return { root, wheels, cranks };
}

function helmet(colour: number) {
  const g = new THREE.SphereGeometry(1, 72, 40, 0, Math.PI * 2, 0, Math.PI * 0.56), p = g.attributes.position as THREE.BufferAttribute, col = new Float32Array(p.count * 3), c = new THREE.Color(), base = new THREE.Color(colour), dark = new THREE.Color(0x0b0c0e), S = THREE.MathUtils.smoothstep;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const lane = Math.abs(((Math.abs(x) * 4.6 + 0.5) % 1) - 0.5) * 2, vent = S(lane, 0.5, 0.72) * S(y, 0.3, 0.5) * S(0.82 - Math.abs(z + 0.02), 0, 0.2) * S(Math.abs(Math.abs(z) - 0.1 + 0.1), 0.04, 0.12);
    c.copy(base).lerp(dark, vent > 0.5 ? 1 : 0); col.set([c.r, c.g, c.b], i * 3);
    const k = 1 - vent * 0.11; x *= k; y *= k; z *= k;
    p.setXYZ(i, x * 0.093 * (1 - 0.14 * S(z, 0.3, 1)), y * 0.104, z * 0.134 + (z > 0 ? z * 0.022 * (1 - y * 0.4) : 0));
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.12, side: THREE.DoubleSide }));
  m.position.set(0, 1.728, -0.036); m.rotation.x = -0.1; m.castShadow = true; return m;
}
function glasses() {
  const g = new THREE.CylinderGeometry(0.081, 0.077, 0.04, 32, 3, true, Math.PI - 1.12, 2.24), m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: 0x101318, roughness: 0.04, metalness: 0.9, side: THREE.DoubleSide }));
  m.position.set(0, 1.692, -0.074); m.scale.set(0.96, 1, 1.13); m.castShadow = true; return m;
}

/** A pair of shoes, each a stack of rounded slices from heel to toe, moving with the feet. */
function shoes(b: Body, o: Outfit) {
  const slices = [[0.058, 0.010, 0.050], [0.052, 0.027, 0.082], [0.030, 0.036, 0.102], [-0.010, 0.038, 0.110], [-0.050, 0.039, 0.103], [-0.090, 0.043, 0.083], [-0.130, 0.049, 0.067], [-0.170, 0.051, 0.057], [-0.205, 0.046, 0.049], [-0.232, 0.033, 0.041], [-0.246, 0.012, 0.030]], N = 40, up = new THREE.Color(o.shoe), sole = new THREE.Color(o.sole), lace = up.clone().multiplyScalar(0.55);
  const line = slices.map(([z, w, h]) => V(w, h, z)), fine = new THREE.CatmullRomCurve3(line, false, 'centripetal').getPoints(60);
  for (const [s, x] of SIDES) {
    const pos: number[] = [], col: number[] = [], idx: number[] = [], J = b.J[`ankle.${s}`];
    fine.forEach((p, i) => {
      for (let k = 0; k <= N; k++) {
        const a = (k / N) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), top = sn > 0, y = top ? 0.022 + (p.y - 0.022) * Math.pow(sn, 0.75) : 0.022 * (1 - Math.pow(-sn, 0.45)), wide = p.x * Math.sign(c) * Math.pow(Math.abs(c), top ? 0.8 : 0.35) * (y < 0.02 ? 1.05 : 1);
        // The front of a shoe curves inwards towards the big toe.
        pos.push(J.x + wide - x * 0.010 * THREE.MathUtils.smoothstep(-p.z, 0.08, 0.24), y + 0.010 * THREE.MathUtils.smoothstep(-p.z, 0.19, 0.25), p.z);
        const q = y < 0.018 ? sole : top && Math.abs(c) < 0.42 && p.z < -0.05 && p.z > -0.135 && i % 4 < 2 ? lace : up; col.push(q.r, q.g, q.b);
        if (i && k < N) { const e = i * (N + 1) + k, d = e - N - 1; idx.push(d, d + 1, e, d + 1, e + 1, e); }
      }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.25, side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; b.bone[`foot.${s}`].add(m);
  }
}

/** Stacks hips, back, neck and head, each leaning forward by its own angle, and returns the shoulders. */
function spine(b: Body, hips: THREE.Vector3, angles: [number, number, number, number, number]) {
  b.lean('pelvis', 'hips', angles[0], hips); b.lean('spine', 'spine', angles[1], b.follow('pelvis', 'spine')); b.lean('chest', 'chest', angles[2], b.follow('spine', 'chest'));
  b.lean('neck', 'neck', angles[3], b.follow('chest', 'neck')); b.lean('head', 'head', angles[4], b.follow('neck', 'head'));
}
const SIDES = [['L', -1], ['R', 1]] as const;

export function ultraRider(data: BodyData, shared: Shared, id: string): Model {
  const L = look(RIDER, id), b = createBody(data, L.outfit, shared), k = bike(L.frame), root = new THREE.Group(); root.add(k.root, b.root); b.bone.head.add(helmet(L.helmet), glasses()); shoes(b, L.outfit);
  const hips = V(0, 1.078, 0.225), pedal = V(0, 0, 0), ankle = V(0, 0, 0);
  function pose(angle: number) {
    // The body rocks a touch with each push on the pedals.
    const rock = Math.sin(angle) * 0.006; spine(b, V(rock, hips.y + Math.abs(rock) * 0.3, hips.z), [0.62, 0.86, 1.02, 0.5, 0.2 + Math.sin(angle * 0.5) * 0.015]);
    k.cranks.rotation.x = -angle;
    for (const [s, x] of SIDES) {
      const a = angle + (x < 0 ? Math.PI : 0); pedal.set(0.112 * x, BB.y + Math.sin(a) * CRANK, BB.z + Math.cos(a) * CRANK);
      const tip = 0.24 + 0.16 * Math.sin(a + 0.5), sn = Math.sin(tip), cs = Math.cos(tip); // toes drop as the foot comes over the top
      ankle.set(pedal.x, pedal.y + 0.02 + 0.074 * cs + 0.125 * sn, pedal.z + 0.125 * cs - 0.074 * sn + 0.01);
      b.lean(`foot.${s}`, `ankle.${s}`, tip, ankle); b.limb('leg', s, b.follow('pelvis', `hip.${s}`), ankle, V(0.10 * x, 0.25, -1));
      const sh = b.follow('chest', `shoulder.${s}`); const wrist = V(0.238 * x, 0.938, -0.498);
      b.limb('arm', s, sh, wrist, V(0.75 * x, -0.75, 0.35)); b.hand(s, wrist, V(-0.06 * x, -0.12, -1), V(-0.35 * x, 1, -0.1), 0.95, 1.15);
    }
  }
  pose(0);
  return { root, pose, spin: (a) => { for (const w of k.wheels) w.rotation.x = -a; } };
}

export function ultraRunner(data: BodyData, shared: Shared, id: string): Model {
  const L = look(RUNNER, id), b = createBody(data, L.outfit, shared), root = new THREE.Group(); root.add(b.root); shoes(b, L.outfit);
  const capM = new THREE.MeshStandardMaterial({ color: L.outfit.second, roughness: 0.7, side: THREE.DoubleSide }), dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), capM); dome.scale.set(0.086, 0.092, 0.112); dome.position.set(0, 1.735, -0.036); dome.rotation.x = -0.08; dome.castShadow = true;
  const peak = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), capM); peak.scale.set(0.068, 0.014, 0.075); peak.position.set(0, 1.737, -0.13); peak.rotation.x = 0.12; peak.castShadow = true; b.bone.head.add(dome, peak);
  let speed = 0; const foot = V(0, 0, 0);
  function pose(phase: number) {
    const run = THREE.MathUtils.smoothstep(speed, 1.8, 2.6), bounce = Math.abs(Math.cos(phase)) * (0.02 + 0.035 * run), lean = 0.03 + 0.11 * run, twist = Math.sin(phase) * 0.02;
    spine(b, V(0, 0.925 + bounce - 0.02 * run, 0), [lean + 0.04, lean, lean + 0.02, lean * 0.5 + 0.06, 0.05]);
    const stride = 0.30 + 0.17 * run + Math.min(0.1, Math.max(0, speed - 3) * 0.04), lift = 0.09 + 0.33 * run;
    for (const [s, x] of SIDES) {
      const p = phase + (x < 0 ? Math.PI : 0), swing = Math.max(0, Math.cos(p)), f = -Math.sin(p), trail = Math.max(0, f);
      // The foot is flat and moving back while it is on the ground, and lifts behind before it swings through.
      foot.set(0.075 * x, 0.078 + swing * lift * (0.65 + 0.35 * f) + trail * trail * (0.05 + 0.1 * run), f * stride);
      const tip = trail * (0.45 + 0.4 * run) + swing * (0.25 + 0.6 * run) * (f > -0.4 ? 1 : 0.3) - Math.max(0, -f) * 0.22;
      b.lean(`foot.${s}`, `ankle.${s}`, tip, foot); b.limb('leg', s, b.follow('pelvis', `hip.${s}`), foot, V(0.05 * x, 0.1, -1));
      const sh = b.follow('chest', `shoulder.${s}`), a = Math.sin(p) * (0.38 + 0.4 * run) + 0.15 * run, bend = 0.35 + 1.25 * run;
      const elbow = sh.clone().add(V(0.075 * x, -0.255 * Math.cos(a), 0.255 * Math.sin(a))), wrist = elbow.clone().add(V((0.02 - 0.09 * run) * x, -0.27 * Math.cos(a - bend), 0.27 * Math.sin(a - bend)));
      const dir = wrist.clone().sub(elbow).normalize(); b.limb('arm', s, sh, wrist, V(0.35 * x + twist, -0.2, 1)); b.hand(s, wrist, dir, V(-0.15 * x, 0.8, -0.6), 0.45 + 0.75 * run, 0.5 + 0.9 * run);
    }
  }
  pose(0);
  return { root, pose, setSpeed: (v) => { speed = v; } };
}

const ROWER: Outfit = { ...RIDER, main: 0x0b2a5c, second: 0xf5f7fa, sock: 0xf5f7fa, shoe: 0x20242b, glove: null, sleeve: 0.13, leg: 0.52, bib: true };
/** The boat's measurements in metres, with the sculler facing -Z (the stern) and the water at y = 0. */
export const BOAT = { length: 8.0, beam: 0.30, lock: V(0.8, 0.47, -0.25), inboard: 0.88, outboard: 1.98, seatCatch: -0.24, seatFinish: 0.27, hipHeight: 0.345, ankle: V(0.085, 0.30, -0.63) };
const ease = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

/** A racing single: a slim round-bottomed hull, decked over at both ends, with riggers, a sliding seat and shoes. */
function scull(paint: BoatPaint) {
  const root = new THREE.Group(), still = new THREE.Group(), L = BOAT.length, OPEN = [-0.95, 0.72], ghost = !!paint.ghost;
  const hullM = mat(paint.hull, 0.16, 0.05, { clearcoat: 1, clearcoatRoughness: 0.06, side: THREE.DoubleSide }), trim = mat(paint.trim, 0.3, 0.1, { clearcoat: 0.8 }), inside = mat(0xd9dcdf, 0.6, 0, { side: THREE.DoubleSide }), black = mat(0x15171b, 0.5, 0.1), alloy = mat(0xc3c8ce, 0.28, 0.9), deckM = mat(0xf0f2f3, 0.35, 0, { clearcoat: 0.6, side: THREE.DoubleSide });
  const half = (t: number) => (BOAT.beam / 2) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 2.6)), 0.85) + 0.004, gun = (t: number) => 0.20 + 0.05 * t * t, keel = (t: number) => -0.105 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 3)), 0.6) + 0.02 * Math.abs(t);
  const loft = (fn: (t: number, k: number) => [number, number], n: number, t0: number, t1: number, across: number) => { const pos: number[] = [], idx: number[] = []; for (let i = 0; i <= n; i++) { const t = t0 + ((t1 - t0) * i) / n; for (let k = 0; k <= across; k++) { const [x, y] = fn(t, k / across); pos.push(x, y, (t * L) / 2); if (i && k) { const e = i * (across + 1) + k, d = e - across - 1; idx.push(d - 1, e - 1, d, d, e - 1, e); } } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); still.add(o); return o; };
  add(loft((t, k) => { const a = (k - 0.5) * Math.PI, w = half(t); return [Math.sin(a) * w, gun(t) + (keel(t) - gun(t)) * Math.pow(Math.cos(a), 0.55)]; }, 90, -1, 1, 24), hullM);
  // A coloured line just under the gunwale.
  for (const s of [-1, 1]) add(loft((t, k) => [s * (half(t) + 0.0025), gun(t) - 0.012 - k * 0.028], 90, -0.985, 0.985, 1), trim);
  const o0 = (OPEN[0] * 2) / L, o1 = (OPEN[1] * 2) / L, deck = (t: number, k: number): [number, number] => { const u = k * 2 - 1; return [u * half(t), gun(t) + 0.035 * (1 - u * u)]; };
  add(loft(deck, 40, -1, o0, 10), deckM); add(loft(deck, 40, o1, 1, 10), deckM);
  // The cockpit: a floor above the waterline and raised sides.
  add(loft((t, k) => { const u = k * 2 - 1, w = half(t) - 0.012; return [Math.sign(u) * Math.min(1, Math.abs(u) * 1.5) * w, Math.abs(u) > 0.66 ? 0.10 + ((Math.abs(u) - 0.66) / 0.34) * (gun(t) - 0.08) : 0.10]; }, 20, o0, o1, 12), inside);
  for (const s of [-1, 1]) { const g = loft((t, k) => [s * (half(t) - 0.006 + k * 0.012), gun(t) + 0.022], 20, o0, o1, 1); add(g, trim); still.add(rod(V(0.075 * s, 0.17, -0.42), V(0.075 * s, 0.17, 0.5), 0.009, alloy)); }
  for (const [z, w] of [[OPEN[0], 0.2], [OPEN[1], 0.2]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.13, 0.012), inside); b.position.set(0, 0.17, z); still.add(b); }
  // Foot plate, bow ball, fin, and a wing rigger on each side.
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.30, 0.012), black); plate.position.set(0, 0.265, -0.735); plate.rotation.x = 0.80; still.add(plate); const bow = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), mat(0xffffff, 0.7)); bow.position.set(0, 0.245, L / 2); still.add(bow);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.12, 0.09), alloy); fin.position.set(0, -0.14, -2.6); still.add(fin);
  for (const s of [-1, 1]) {
    const l = V(BOAT.lock.x * s, BOAT.lock.y, BOAT.lock.z), root0 = V(0.13 * s, 0.235, -0.02), tip = V(l.x, l.y - 0.055, l.z);
    for (const [a, b, r] of [[root0, tip, 0.017], [V(0.13 * s, 0.235, -0.52), tip, 0.013], [V(0.13 * s, 0.235, 0.32), tip, 0.011]] as const) still.add(rod(a, b, r, alloy, r * 0.8));
    still.add(rod(V(l.x, l.y - 0.075, l.z), V(l.x, l.y + 0.06, l.z), 0.0075, alloy)); const gate = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.055, 0.05), black); gate.position.set(l.x, l.y, l.z + 0.012); still.add(gate);
  }
  root.add(merge(still));
  const seat = new THREE.Group(), pad = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), black); pad.scale.set(0.145, 0.026, 0.125); pad.position.y = 0.252; seat.add(pad); for (const x of [-0.075, 0.075]) for (const z of [-0.07, 0.07]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 14).rotateZ(Math.PI / 2), alloy); w.position.set(x, 0.198, z); seat.add(w); } root.add(seat);

  // Oars lie along local +X, from the handle at -inboard to the blade at +outboard, turning about the lock.
  const shaft = mat(0x1a1c20, 0.3, 0.2, { clearcoat: 0.8 }), bladeM = mat(paint.blade, 0.32, 0, { clearcoat: 0.7, side: THREE.DoubleSide }), grip = mat(0x2f8f6b, 0.85), collar = mat(0xe8e8e4, 0.5);
  const oars = [-1, 1].map((s) => {
    const o = new THREE.Group(), g = new THREE.Group(), tube = (a: number, b: number, r: number, m: THREE.Material, r2 = r) => g.add(rod(V(a, 0, 0), V(b, 0, 0), r, m, r2));
    tube(-BOAT.inboard + 0.13, BOAT.outboard - 0.36, 0.0195, shaft, 0.0155); tube(-BOAT.inboard - 0.012, -BOAT.inboard + 0.135, 0.0165, grip); tube(-0.045, 0.16, 0.024, black); tube(-0.055, -0.04, 0.036, collar);
    // A cleaver blade: short, wide, dropped below the shaft and slightly spooned.
    const pts = [[0, 0.018], [0.10, 0.075], [0.22, 0.088], [0.44, 0.082], [0.455, 0.05], [0.455, -0.13], [0.43, -0.158], [0.20, -0.128], [0.08, -0.06], [0, -0.018]].map(([x, y]) => new THREE.Vector2(x, y)), bg = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.006, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.002, bevelSegments: 1 }), p = bg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) / 0.455; p.setZ(i, p.getZ(i) - 0.035 * u * u); } bg.computeVertexNormals(); const b = new THREE.Mesh(bg, bladeM); b.position.x = BOAT.outboard - 0.43; g.add(b);
    const rib = rod(V(BOAT.outboard - 0.38, 0, 0), V(BOAT.outboard - 0.12, 0, -0.012), 0.0145, shaft, 0.004); g.add(rib);
    const all = merge(g); o.add(all); o.rotation.order = 'YZX'; o.position.set(BOAT.lock.x * s, BOAT.lock.y, BOAT.lock.z); root.add(o); return { o, s };
  });
  if (ghost) root.traverse((x) => { const m = (x as THREE.Mesh).material as THREE.Material | undefined; if (m) { m.transparent = true; m.opacity = 0.42; } });
  return { root, seat, oars };
}

/** Where everything is at one moment of the stroke. `t` runs 0 (blades go in) to 1; the drive takes the first 40%. */
export function strokeAt(t: number) {
  const DRIVE = 0.4, drive = t < DRIVE, d = drive ? t / DRIVE : 0, r = drive ? 0 : (t - DRIVE) / (1 - DRIVE);
  // Driving: legs, then back, then arms. Coming back: arms, then body, then up the slide.
  return {
    legs: drive ? ease(0, 0.72, d) : 1 - ease(0.34, 1, r), back: drive ? ease(0.28, 0.9, d) : 1 - ease(0.10, 0.46, r), arms: drive ? ease(0.58, 1, d) : 1 - ease(0, 0.26, r),
    /** 0 with the blade buried, 1 clear of the water. */
    lift: drive ? 1 - ease(-0.06, 0.05, d) + ease(0.965, 1.0, d) * 0.45 : Math.max(0, 0.45 + 0.55 * ease(0, 0.10, r) - ease(0.95, 1, r) * 0.55),
    /** 0 with the blade upright, 1 lying flat. */
    feather: drive ? 0 : ease(0.0, 0.10, r) * (1 - ease(0.78, 0.93, r)),
  };
}

export function ultraRower(data: BodyData, shared: Shared, id: string, who: Who): Model {
  const L = look(ROWER, id), paint: BoatPaint = who === 'me' ? myBoatPaint() : who === 'ghost' ? GHOST_PAINT : { hull: 0xf4f5f6, trim: L.outfit.main, blade: L.outfit.main };
  const b = createBody(data, L.outfit, shared), boat = scull(paint), root = new THREE.Group(), turned = new THREE.Group(); root.add(turned); turned.rotation.y = Math.PI; turned.add(boat.root, b.root); shoes(b, L.outfit);
  const capM = new THREE.MeshStandardMaterial({ color: L.outfit.second, roughness: 0.7, side: THREE.DoubleSide }), dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), capM); dome.scale.set(0.086, 0.092, 0.112); dome.position.set(0, 1.735, -0.036); dome.rotation.x = -0.08;
  const peak = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), capM); peak.scale.set(0.068, 0.014, 0.075); peak.position.set(0, 1.737, -0.13); peak.rotation.x = 0.12; const shades = glasses(); shades.position.z -= 0.012; shades.position.y -= 0.004; shades.scale.multiplyScalar(1.05); b.bone.head.add(dome, peak, shades); dome.castShadow = peak.castShadow = true;
  const hips = V(0, 0, 0), ankle = V(0, 0, 0), handle = V(0, 0, 0), along = V(0, 0, 0), wrist = V(0, 0, 0), up = V(0, 0, 0), wash = wake(shared); root.add(wash.mesh);
  const FOOT = -0.80;
  function pose(phase: number) {
    const t = ((phase / (Math.PI * 2)) % 1 + 1) % 1, k = strokeAt(t), surge = Math.sin(phase) * 0.012;
    // The boat dips a touch as the weight comes forward.
    turned.position.y = -0.012 * (1 - k.legs) + surge * 0.4; turned.rotation.x = (k.legs - 0.5) * 0.006;
    const lean = 0.46 - 0.86 * k.back; hips.set(0, BOAT.hipHeight, BOAT.seatCatch + (BOAT.seatFinish - BOAT.seatCatch) * k.legs); boat.seat.position.z = hips.z + 0.01;
    spine(b, hips, [lean * 0.62, lean * 0.9 + 0.08, lean + 0.14, lean * 0.45 + 0.08, 0.04]);
    const shoulder = b.follow('chest', 'shoulder.R'), reach = shoulder.z - 0.565, drawn = shoulder.z - 0.10, handleZ = reach + (drawn - reach) * k.arms;
    const swing = Math.asin(THREE.MathUtils.clamp((handleZ - BOAT.lock.z) / BOAT.inboard, -0.94, 0.94)), bladeY = -0.05 + 0.25 * k.lift, dip = Math.asin((bladeY - BOAT.lock.y) / BOAT.outboard);
    for (const { o, s } of boat.oars) {
      // Out along ±X, swept so that the handle is at handleZ and the blade as far the other way; dipped to its height.
      const flat = Math.cos(dip); along.set(s * Math.cos(swing) * flat, Math.sin(dip), -Math.sin(swing) * flat); // from the lock to the blade
      up.set(0, 1, 0); const zz = along.clone().cross(up).normalize(), yy = zz.clone().cross(along).normalize(), m = new THREE.Matrix4().makeBasis(along, yy, zz);
      // The hollow side of the blade faces the way it pushes the water: towards the stern.
      const turn = (k.feather * (Math.PI / 2) * 0.96 + 0.05) * (s > 0 ? -1 : 1); o.quaternion.setFromRotationMatrix(m).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), turn + (s > 0 ? 0 : 0)));
      const side = s > 0 ? 'R' : 'L'; handle.copy(o.position).addScaledVector(along, -(BOAT.inboard - 0.06)); handle.y += side === 'L' ? 0.012 : -0.012;
      wrist.copy(handle).add(V(0.012 * s, 0.036 + 0.03 * k.feather, 0.088)); const sh = b.follow('chest', `shoulder.${side}`);
      b.limb('arm', side, sh, wrist, V(0.62 * s, -0.55 - 0.2 * k.arms, 0.55 * k.arms + 0.05)); b.hand(side, wrist, V(-0.04 * s, -0.12 - 0.25 * k.feather, -1), V(-s, 0.12, 0.02), 1.15, 1.35);
      ankle.set(BOAT.ankle.x * s, BOAT.ankle.y, BOAT.ankle.z + 0.03 * k.legs); const lifted = FOOT + 0.22 * (1 - k.legs) * 0.5; // heels rise at the catch
      b.lean(`foot.${side}`, `ankle.${side}`, lifted, ankle); b.limb('leg', side, b.follow('pelvis', `hip.${side}`), ankle, V(0.16 * s, 1, -0.15));
    }
    wash.stroke(t);
  }
  pose(0);
  if (who === 'ghost') b.root.traverse((x) => { const m = (x as THREE.Mesh).material as THREE.Material | undefined; if (m) { m.transparent = true; m.opacity = 0.5; } });
  return { root, pose, setSpeed: (v) => wash.speed(v) };
}

/** Marks left on the water: a narrow wake behind the boat, and a pair of fading puddles from every stroke. */
function wake(shared: Shared) {
  const u = { uSpeed: { value: 0 }, uStroke: { value: 0 }, uNoise: shared.uNoise, uTime: shared.uTime };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(9, 34, 1, 1).rotateX(-Math.PI / 2).translate(0, 0.012, 12), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: u, vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uSpeed, uStroke, uTime; uniform sampler2D uNoise; varying vec2 vP;
      void main() { float back = vP.y + 3.4, n = texture2D(uNoise, vec2(vP.x * 0.35, vP.y * 0.12 - uTime * uSpeed * 0.12)).g, a = 0.0;
        // Two thin lines spreading from the bow, and churned water straight behind.
        float arm = 0.14 + back * 0.085; a += smoothstep(0.05 + back * 0.006, 0.0, abs(abs(vP.x) - arm)) * step(0.0, back) * exp(-back * 0.17) * smoothstep(0.3, 0.75, n) * 0.4;
        a += smoothstep(0.28 + back * 0.02, 0.0, abs(vP.x)) * smoothstep(7.0, 8.2, back) * exp(-(back - 7.0) * 0.16) * smoothstep(0.35, 0.7, n) * 0.4;
        // Puddles, drifting back one stroke's run at a time.
        float run = max(3.0, uSpeed * 2.5); for (int i = 0; i < 4; i++) { float age = fract(uStroke - 0.4) + float(i), z = 0.5 + age * run; vec2 q = vec2(abs(vP.x) - 2.35, vP.y - z); float r = length(q), R = 0.24 + age * 0.16, sw = texture2D(uNoise, q * 0.5 + float(i) * 0.31).g;
          a += (smoothstep(0.09, 0.0, abs(r - R)) * 0.8 + smoothstep(R, 0.0, r) * smoothstep(0.42, 0.66, sw) * 0.8) * exp(-age * 0.85) * 0.75; }
        gl_FragColor = vec4(vec3(0.72, 0.78, 0.78), clamp(a, 0.0, 0.8) * clamp(uSpeed / 2.2, 0.0, 1.0) * smoothstep(29.0, 15.0, vP.y)); }`,
  }));
  mesh.renderOrder = 3; mesh.castShadow = false;
  return { mesh, stroke(t: number) { u.uStroke.value = t; }, speed(v: number) { u.uSpeed.value = v; } };
}
