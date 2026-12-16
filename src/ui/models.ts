// Original low-poly rider and runner models, true to scale (metres). Y up, facing -Z.
// Meshes are made once and moved each frame (nothing is rebuilt), so long sessions don't leak memory.
import * as THREE from 'three';

export function mat(color: number, rough = 0.55, metal = 0.05, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}) {
  return new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: metal, ...extra });
}

const UP = new THREE.Vector3(0, 1, 0);
const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
const unitSphere = new THREE.SphereGeometry(1, 16, 12);

/** A rounded limb between two points: an open cylinder plus a ball at each end. Set its ends every frame. */
export function makeLimb(r: number, m: THREE.Material, r2 = r) {
  const g = new THREE.Group();
  const tube = new THREE.Mesh(r2 === r ? unitCyl : new THREE.CylinderGeometry(r2 / r, 1, 1, 14, 1, true), m);
  const ja = new THREE.Mesh(unitSphere, m), jb = new THREE.Mesh(unitSphere, m);
  ja.scale.setScalar(r); jb.scale.setScalar(r2);
  for (const x of [tube, ja, jb]) { x.castShadow = true; g.add(x); }
  const dir = new THREE.Vector3();
  return {
    group: g,
    set(a: THREE.Vector3, b: THREE.Vector3) {
      dir.copy(b).sub(a); const len = Math.max(0.001, dir.length());
      tube.position.copy(a).add(b).multiplyScalar(0.5);
      tube.quaternion.setFromUnitVectors(UP, dir.normalize());
      tube.scale.set(r, len, r);
      ja.position.copy(a); jb.position.copy(b);
    },
  };
}
export function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material, r2 = r) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, a.distanceTo(b), 12), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
  mesh.castShadow = true;
  return mesh;
}
function ball(r: number, m: THREE.Material, p: THREE.Vector3, sx = 1, sy = 1, sz = 1) {
  const s = new THREE.Mesh(unitSphere, m); s.scale.set(r * sx, r * sy, r * sz); s.position.copy(p); s.castShadow = true; return s;
}
/** Two-bone IK in the Y/Z plane: knee position for a hip and a foot. */
function knee(h: THREE.Vector3, foot: THREE.Vector3, L1: number, L2: number, forward: boolean, out: THREE.Vector3) {
  const d = Math.min(h.distanceTo(foot), L1 + L2 - 0.005);
  const dir = foot.clone().sub(h).normalize();
  const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), up = Math.sqrt(Math.max(0, L1 * L1 - along * along));
  const perp = new THREE.Vector3(0, -dir.z, dir.y).normalize();
  if (forward ? perp.z > 0 : perp.z < 0) perp.negate();
  return out.copy(h).add(dir.multiplyScalar(along)).add(perp.multiplyScalar(up));
}

export interface Kit { jersey: number; accent: number; shorts: number; skin: number; frame: number; helmet: number }
export const DEFAULT_KIT: Kit = { jersey: 0x2563eb, accent: 0xf8fafc, shorts: 0x0f172a, skin: 0xd9a27e, frame: 0xf26b1d, helmet: 0xfafafa };

export function shadowDisc(sx: number, sz: number) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!; const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.scale.set(sx, sz, 1); m.position.y = 0.012; m.renderOrder = -1;
  return m;
}

/** Road bike and rider. `pose(crankAngle)` and `spin(wheelAngle)` animate it. */
export function buildRider(kit: Kit = DEFAULT_KIT) {
  const frameM = mat(kit.frame, 0.25, 0.4, { clearcoat: 1, clearcoatRoughness: 0.15 }), blackM = mat(0x16181d, 0.75), rimM = mat(0x23272e, 0.35, 0.7);
  const chromeM = mat(0xc7ccd4, 0.2, 1), tyreM = mat(0x111214, 0.9);
  const jerseyM = mat(kit.jersey, 0.55, 0, { sheen: 0.15 }), accentM = mat(kit.accent, 0.55), bibM = mat(kit.shorts, 0.6, 0, { sheen: 0.4 });
  const skinM = mat(kit.skin, 0.65, 0, { sheen: 0.3, sheenColor: new THREE.Color(0xffd0b0) }), helmetM = mat(kit.helmet, 0.25, 0.05, { clearcoat: 0.8 }), shoeM = mat(0xffffff, 0.35), lensM = mat(0x1a1a2e, 0.05, 0.9);
  const root = new THREE.Group();
  const R = 0.34, wb = 1.0;
  const rearHub = new THREE.Vector3(0, R, wb / 2), frontHub = new THREE.Vector3(0, R, -wb / 2);
  const wheels: THREE.Group[] = [];
  for (const hub of [rearHub, frontHub]) {
    const w = new THREE.Group(); w.position.copy(hub);
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(R - 0.014, 0.014, 12, 48), tyreM);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R - 0.05, 0.026, 8, 48), rimM); rim.scale.set(1, 1, 0.55);
    const hubM = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.1, 12), chromeM); hubM.rotation.z = Math.PI / 2;
    tyre.rotation.y = rim.rotation.y = Math.PI / 2;
    w.add(tyre, rim, hubM);
    for (let i = 0; i < 12; i++) w.add(rod(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, Math.cos(i * Math.PI / 6) * (R - 0.07), Math.sin(i * Math.PI / 6) * (R - 0.07)), 0.0022, chromeM));
    root.add(w); wheels.push(w);
  }
  const bb = new THREE.Vector3(0, 0.29, 0.05), seatTop = new THREE.Vector3(0, 0.8, 0.2), headTop = new THREE.Vector3(0, 0.84, -0.36), headBottom = new THREE.Vector3(0, 0.68, -0.4);
  for (const [a, b, r, r2] of [[rearHub, bb, 0.012, 0.016], [rearHub, seatTop, 0.01, 0.013], [bb, seatTop, 0.022, 0.018], [bb, headBottom, 0.028, 0.026], [seatTop, headTop, 0.019, 0.02], [headTop, headBottom, 0.026, 0.03], [headBottom, frontHub, 0.018, 0.012]] as const) root.add(rod(a, b, r, frameM, r2));
  root.add(ball(0.035, frameM, bb));
  const chainring = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.006, 6, 32), chromeM); chainring.position.set(0.05, bb.y, bb.z); chainring.rotation.y = Math.PI / 2; root.add(chainring);
  const seatPost = new THREE.Vector3(0, 0.97, 0.24);
  root.add(rod(seatTop, seatPost, 0.013, blackM));
  const saddle = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.2, 4, 10), blackM); saddle.rotation.x = Math.PI / 2; saddle.scale.set(1, 1, 0.45); saddle.position.set(0, 0.995, 0.22); root.add(saddle);
  const stemEnd = new THREE.Vector3(0, 0.88, -0.48);
  root.add(rod(headTop, stemEnd, 0.015, blackM));
  root.add(rod(new THREE.Vector3(-0.21, 0.88, -0.5), new THREE.Vector3(0.21, 0.88, -0.5), 0.013, blackM));
  for (const side of [-1, 1]) {
    root.add(rod(new THREE.Vector3(0.21 * side, 0.88, -0.5), new THREE.Vector3(0.2 * side, 0.8, -0.62), 0.013, blackM));
    root.add(ball(0.022, blackM, new THREE.Vector3(0.21 * side, 0.9, -0.52), 1, 1.4, 1.3)); // hoods
  }
  // Rider on the hoods, back fairly flat.
  const hip = new THREE.Vector3(0, 1.05, 0.2), shoulder = new THREE.Vector3(0, 1.36, -0.3);
  const torso = makeLimb(0.13, jerseyM, 0.165); torso.set(hip, shoulder); torso.group.scale.set(1.05, 1, 1); root.add(torso.group);
  const stripe = makeLimb(0.132, accentM, 0.167); stripe.set(hip, shoulder); stripe.group.scale.set(0.25, 1.005, 1.005); root.add(stripe.group);
  root.add(ball(0.15, bibM, hip, 1.05, 0.8, 1.1));
  for (const side of [-1, 1]) {
    const sh = shoulder.clone().add(new THREE.Vector3(0.17 * side, 0, 0));
    const elbow = new THREE.Vector3(0.22 * side, 1.1, -0.42), hand = new THREE.Vector3(0.21 * side, 0.92, -0.52);
    const up = makeLimb(0.05, jerseyM, 0.044); up.set(sh, elbow); const lo = makeLimb(0.04, skinM, 0.034); lo.set(elbow, hand);
    root.add(up.group, lo.group, ball(0.038, blackM, hand)); // gloves
  }
  const neck = makeLimb(0.05, skinM); neck.set(shoulder, new THREE.Vector3(0, 1.45, -0.4)); root.add(neck.group);
  const headP = new THREE.Vector3(0, 1.5, -0.45);
  root.add(ball(0.1, skinM, headP, 0.95, 1.05, 1.05));
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.128, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), helmetM);
  helmet.position.set(0, 1.525, -0.43); helmet.scale.set(1, 0.85, 1.3); helmet.rotation.x = -0.35; root.add(helmet);
  for (const s of [-1, 0, 1]) { const vent = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.01, 0.16), blackM); vent.position.set(s * 0.045, 1.635, -0.42); vent.rotation.x = -0.35; root.add(vent); }
  const glasses = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.12, 4, 10), lensM); glasses.rotation.z = Math.PI / 2; glasses.position.set(0, 1.51, -0.545); glasses.scale.set(1, 1, 0.5); root.add(glasses);
  root.add(shadowDisc(0.8, 1.9));

  // Legs: one set of meshes per side, moved every frame.
  const legs = [0, 1].map((i) => {
    const side = i ? 0.11 : -0.11;
    const crank = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.172, 0.025), rimM);
    const thigh = makeLimb(0.075, bibM, 0.055), shin = makeLimb(0.05, skinM, 0.036);
    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.17, 4, 10), shoeM); shoe.rotation.x = Math.PI / 2; shoe.scale.set(1, 1, 0.75);
    const sock = ball(0.04, accentM, new THREE.Vector3());
    root.add(crank, thigh.group, shin.group, shoe, sock);
    return { side, crank, thigh, shin, shoe, sock };
  });
  const k = new THREE.Vector3(), pedal = new THREE.Vector3(), ankle = new THREE.Vector3(), h = new THREE.Vector3();
  function pose(angle: number) {
    for (const [i, L] of legs.entries()) {
      const a = angle + i * Math.PI;
      pedal.set(L.side, bb.y + Math.sin(a) * 0.172, bb.z + Math.cos(a) * 0.172);
      L.crank.position.set(L.side * 0.7, bb.y + Math.sin(a) * 0.086, bb.z + Math.cos(a) * 0.086); L.crank.rotation.x = -a + Math.PI / 2;
      h.set(L.side, hip.y, hip.z);
      ankle.copy(pedal).add(new THREE.Vector3(0, 0.05, 0.03));
      knee(h, ankle, 0.44, 0.44, true, k);
      L.thigh.set(h, k); L.shin.set(k, ankle);
      L.shoe.position.copy(pedal).add(new THREE.Vector3(0, 0.025, -0.03)); L.sock.position.copy(ankle);
    }
  }
  pose(0);
  return { root, wheels, pose, spin: (a: number) => wheels.forEach((w) => { w.rotation.x = -a; }) };
}

/** A runner. `pose(phase)` with `setSpeed` choosing walk or run. */
export function buildRunner(kit: Kit = { ...DEFAULT_KIT, jersey: 0xf26b1d }) {
  const shirtM = mat(kit.jersey, 0.6, 0, { sheen: 0.15 }), shortsM = mat(kit.shorts, 0.65, 0, { sheen: 0.4 }), skinM = mat(kit.skin, 0.65, 0, { sheen: 0.3, sheenColor: new THREE.Color(0xffd0b0) });
  const shoeM = mat(0xfafafa, 0.35), soleM = mat(0xff5a36, 0.5), capM = mat(0x2563eb, 0.5), hairM = mat(0x3b2a1e, 0.8);
  const root = new THREE.Group();
  root.add(shadowDisc(0.7, 0.9));
  const torso = makeLimb(0.125, shirtM, 0.155), neck = makeLimb(0.045, skinM);
  const pelvis = ball(0.14, shortsM, new THREE.Vector3(), 1.05, 0.8, 0.85);
  const head = ball(0.1, skinM, new THREE.Vector3(), 0.95, 1.05, 1.05), hair = ball(0.103, hairM, new THREE.Vector3(), 0.95, 0.9, 1.05);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.106, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), capM);
  const peak = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.012, 0.09), capM);
  root.add(torso.group, neck.group, pelvis, head, hair, cap, peak);
  const sides = [0, 1].map(() => {
    const thigh = makeLimb(0.075, shortsM, 0.055), shin = makeLimb(0.052, skinM, 0.036), up = makeLimb(0.045, shirtM, 0.04), lo = makeLimb(0.038, skinM, 0.032);
    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.17, 4, 10), shoeM); shoe.rotation.x = Math.PI / 2; shoe.scale.set(1, 1, 0.75);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.02, 0.25), soleM);
    const hand = ball(0.035, skinM, new THREE.Vector3());
    root.add(thigh.group, shin.group, up.group, lo.group, shoe, sole, hand);
    return { thigh, shin, up, lo, shoe, sole, hand };
  });
  let speedMs = 0;
  const hip = new THREE.Vector3(), shoulder = new THREE.Vector3(), k = new THREE.Vector3(), h = new THREE.Vector3(), foot = new THREE.Vector3(), sh = new THREE.Vector3(), elbow = new THREE.Vector3(), hand = new THREE.Vector3();
  function pose(phase: number) {
    const run = speedMs > 2.2;
    const bounce = Math.abs(Math.sin(phase)) * (run ? 0.06 : 0.02), lean = run ? 0.12 : 0.04;
    hip.set(0, 0.95 + bounce, 0); shoulder.set(0, 1.43 + bounce, -lean);
    torso.set(hip, shoulder); pelvis.position.copy(hip);
    head.position.set(0, 1.65 + bounce, -lean - 0.03); hair.position.copy(head.position).add(new THREE.Vector3(0, 0.01, 0.01));
    cap.position.copy(head.position).add(new THREE.Vector3(0, 0.02, 0)); peak.position.copy(head.position).add(new THREE.Vector3(0, 0.03, -0.12));
    neck.set(shoulder, head.position.clone().add(new THREE.Vector3(0, -0.08, 0.02)));
    const stride = run ? 0.55 : 0.35, lift = run ? 0.32 : 0.12;
    for (const [i, S] of sides.entries()) {
      const side = i ? 0.1 : -0.1, ph = phase + i * Math.PI;
      foot.set(side, 0.08 + Math.max(0, Math.cos(ph)) * lift + bounce * 0.3, -Math.sin(ph) * stride);
      h.set(side, hip.y - 0.05, hip.z);
      knee(h, foot, 0.46, 0.46, true, k);
      S.thigh.set(h, k); S.shin.set(k, foot);
      S.shoe.position.copy(foot).add(new THREE.Vector3(0, -0.01, -0.05)); S.sole.position.copy(foot).add(new THREE.Vector3(0, -0.05, -0.05));
      sh.copy(shoulder).add(new THREE.Vector3(side * 1.8, -0.05, 0));
      const swing = Math.sin(ph) * (run ? 0.5 : 0.35);
      elbow.copy(sh).add(new THREE.Vector3(side * 0.25, -0.27 * Math.cos(swing), 0.27 * Math.sin(swing)));
      hand.copy(elbow).add(new THREE.Vector3(0, run ? 0.02 : -0.18, run ? -0.24 : -0.08 + 0.1 * Math.sin(swing)));
      S.up.set(sh, elbow); S.lo.set(elbow, hand); S.hand.position.copy(hand);
    }
  }
  pose(0);
  return { root, pose, setSpeed: (v: number) => { speedMs = v; } };
}

/** A single sculling boat with a rower. Faces -Z (bow first); the rower faces the stern (+Z). */
export interface BoatPaint { hull: number; trim: number; blade: number; ghost?: boolean }
export function buildRower(kit: Kit = { ...DEFAULT_KIT, jersey: 0x0ea5e9 }, paint: BoatPaint = { hull: 0xf8fafc, trim: 0xf26b1d, blade: 0xf26b1d }) {
  const shirtM = mat(kit.jersey, 0.6, 0, { sheen: 0.15 }), shortsM = mat(kit.shorts, 0.65), skinM = mat(kit.skin, 0.65, 0, { sheen: 0.3 });
  const hullM = mat(paint.hull, 0.25, 0.05, { clearcoat: 0.6 }), trimM = mat(paint.trim, 0.4), metalM = mat(0xb8c0cc, 0.3, 0.8), oarM = mat(0x1f2937, 0.4), bladeM = mat(paint.blade, 0.45), hairM = mat(0x3b2a1e, 0.8);
  const root = new THREE.Group();
  root.add(shadowDisc(1.2, 7.5));
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), hullM); hull.scale.set(0.24, 0.12, 3.6); hull.position.y = 0.08; hull.castShadow = true;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 5.2), trimM); deck.position.set(0, 0.2, 0);
  const stretcher = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.03), metalM); stretcher.position.set(0, 0.26, 0.62); stretcher.rotation.x = -0.6;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.24), oarM);
  root.add(hull, deck, stretcher, seat);
  const LOCK_Y = 0.42, INB = 0.88, OUTB = 2.0;
  const locks = [-1, 1].map((sx) => { const l = new THREE.Vector3(sx * 0.8, LOCK_Y, -0.05); root.add(rod(new THREE.Vector3(sx * 0.2, 0.2, -0.3), l, 0.015, metalM), rod(new THREE.Vector3(sx * 0.2, 0.2, 0.2), l, 0.015, metalM)); return l; });
  const torso = makeLimb(0.12, shirtM, 0.15), neck = makeLimb(0.045, skinM);
  const pelvis = ball(0.14, shortsM, new THREE.Vector3(), 1.05, 0.8, 0.9);
  const head = ball(0.1, skinM, new THREE.Vector3(), 0.95, 1.05, 1.05), hair = ball(0.103, hairM, new THREE.Vector3(), 0.95, 0.9, 1.05);
  root.add(torso.group, neck.group, pelvis, head, hair);
  const sides = [-1, 1].map((sx, i) => {
    const thigh = makeLimb(0.07, shortsM, 0.055), shin = makeLimb(0.05, skinM, 0.036), up = makeLimb(0.045, shirtM, 0.04), lo = makeLimb(0.038, skinM, 0.032);
    const oar = makeLimb(0.018, oarM, 0.022), blade = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.02), bladeM); blade.castShadow = true;
    const hand = ball(0.035, skinM, new THREE.Vector3());
    root.add(thigh.group, shin.group, up.group, lo.group, oar.group, blade, hand);
    return { sx, lock: locks[i], thigh, shin, up, lo, oar, blade, hand };
  });
  const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const hip = new THREE.Vector3(), shoulder = new THREE.Vector3(), foot = new THREE.Vector3(), knee2 = new THREE.Vector3(), sh = new THREE.Vector3(), elbow = new THREE.Vector3(), hand = new THREE.Vector3(), bl = new THREE.Vector3(), dir = new THREE.Vector3();
  function pose(phase: number) {
    const t = ((phase / (Math.PI * 2)) % 1 + 1) % 1;
    const d = t < 0.4 ? t / 0.4 : 1 - (t - 0.4) / 0.6; // 0 = catch, 1 = finish
    const seatZ = -0.55 * sm(0, 0.6, d), lean = 0.45 - 0.8 * sm(0.3, 0.85, d), arms = sm(0.6, 1, d);
    hip.set(0, 0.36, seatZ); seat.position.set(0, 0.27, seatZ);
    shoulder.set(0, hip.y + Math.cos(lean) * 0.55, hip.z + Math.sin(lean) * 0.55);
    torso.set(hip, shoulder); pelvis.position.copy(hip);
    head.position.copy(shoulder).add(new THREE.Vector3(0, 0.2, Math.sin(lean) * 0.08)); hair.position.copy(head.position).add(new THREE.Vector3(0, 0.01, -0.01));
    neck.set(shoulder, head.position.clone().add(new THREE.Vector3(0, -0.08, 0)));
    const bladeUp = t < 0.38 ? 0 : t < 0.46 ? sm(0.38, 0.46, t) : t < 0.94 ? 1 : 1 - sm(0.94, 1, t);
    for (const S of sides) {
      foot.set(S.sx * 0.1, 0.3, 0.6);
      const h = hip.clone().add(new THREE.Vector3(S.sx * 0.1, 0, 0));
      const mid = h.clone().add(foot).multiplyScalar(0.5), half = h.distanceTo(foot) / 2;
      knee2.copy(mid).add(new THREE.Vector3(S.sx * 0.03, Math.sqrt(Math.max(0, 0.46 * 0.46 - half * half)), 0));
      S.thigh.set(h, knee2); S.shin.set(knee2, foot);
      // Hands: reaching toward the stern at the catch, drawn to the chest at the finish.
      const reach = shoulder.z + 0.62, drawn = shoulder.z + 0.14;
      const bladeY = 0.03 + 0.3 * bladeUp;
      hand.set(S.sx * 0.14, LOCK_Y - (bladeY - LOCK_Y) * (INB / OUTB), reach + (drawn - reach) * arms);
      dir.copy(S.lock).sub(hand); dir.y = 0; dir.normalize();
      bl.copy(S.lock).addScaledVector(dir, OUTB); bl.y = bladeY;
      S.oar.set(hand, bl);
      S.blade.position.copy(bl); S.blade.rotation.set(0, Math.atan2(dir.x, dir.z) + Math.PI / 2, bladeUp > 0.5 ? Math.PI / 2 * 0.9 : 0);
      sh.copy(shoulder).add(new THREE.Vector3(S.sx * 0.18, -0.05, 0));
      elbow.copy(sh).add(hand).multiplyScalar(0.5).add(new THREE.Vector3(S.sx * 0.12, -0.06 * (1 - arms) - 0.04, -0.06 * arms));
      S.up.set(sh, elbow); S.lo.set(elbow, hand); S.hand.position.copy(hand);
    }
  }
  pose(0);
  if (paint.ghost) root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) { m.transparent = true; m.opacity = 0.45; m.depthWrite = false; } });
  return { root, pose };
}
