// A 3D rider drawn on the MapLibre map with three.js. Original low-poly design, true to scale.
import * as THREE from 'three';
import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';

function mat(color: number, rough = 0.55, metal = 0.05) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); }

/** A capsule ("limb") between two points. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) {
  const len = Math.max(0.001, a.distanceTo(b));
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r * 0.5), 4, 10), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  mesh.castShadow = true;
  return mesh;
}
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 10), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return mesh;
}

/** Bike and rider in metres. Model space: Y up, rider faces -Z. */
function buildRider() {
  const frameM = mat(0xf26b1d, 0.35, 0.3), blackM = mat(0x16181d, 0.8), rimM = mat(0x2b2f36, 0.4, 0.6);
  const jerseyM = mat(0x2563eb, 0.6), jerseySideM = mat(0xf8fafc, 0.6), bibM = mat(0x0f172a, 0.7), skinM = mat(0xd9a27e, 0.7), helmetM = mat(0xfafafa, 0.3), shoeM = mat(0xffffff, 0.4);
  const root = new THREE.Group();
  const R = 0.34, wb = 1.0;
  const rearHub = new THREE.Vector3(0, R, wb / 2), frontHub = new THREE.Vector3(0, R, -wb / 2);
  const wheels: THREE.Group[] = [];
  for (const hub of [rearHub, frontHub]) {
    const w = new THREE.Group();
    w.position.copy(hub);
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(R - 0.012, 0.014, 10, 40), blackM);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R - 0.045, 0.02, 8, 40), rimM); // deep-section rim
    tyre.rotation.y = rim.rotation.y = Math.PI / 2;
    w.add(tyre, rim);
    for (let i = 0; i < 6; i++) { // spokes make the rotation visible
      const s = rod(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, Math.cos(i * Math.PI / 3) * (R - 0.05), Math.sin(i * Math.PI / 3) * (R - 0.05)), 0.003, rimM);
      w.add(s);
    }
    root.add(w); wheels.push(w);
  }
  const bb = new THREE.Vector3(0, 0.29, 0.05), seatTop = new THREE.Vector3(0, 0.82, 0.2), headTop = new THREE.Vector3(0, 0.86, -0.36), headBottom = new THREE.Vector3(0, 0.7, -0.4);
  for (const [a, b, r] of [[rearHub, bb, 0.012], [rearHub, seatTop, 0.011], [bb, seatTop, 0.02], [bb, headBottom, 0.024], [seatTop, headTop, 0.018], [headTop, headBottom, 0.022], [headBottom, frontHub, 0.016]] as const) root.add(rod(a, b, r, frameM));
  const seatPost = new THREE.Vector3(0, 0.98, 0.24);
  root.add(rod(seatTop, seatPost, 0.013, blackM));
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.26), blackM); saddle.position.set(0, 1.0, 0.22); root.add(saddle);
  const stemEnd = new THREE.Vector3(0, 0.9, -0.48);
  root.add(rod(headTop, stemEnd, 0.014, blackM));
  root.add(rod(new THREE.Vector3(-0.21, 0.9, -0.5), new THREE.Vector3(0.21, 0.9, -0.5), 0.013, blackM));
  for (const side of [-1, 1]) root.add(rod(new THREE.Vector3(0.21 * side, 0.9, -0.5), new THREE.Vector3(0.2 * side, 0.82, -0.6), 0.013, blackM)); // drops

  // Rider on the hoods, back fairly flat.
  const hip = new THREE.Vector3(0, 1.06, 0.2), shoulder = new THREE.Vector3(0, 1.38, -0.3);
  root.add(limb(hip, shoulder, 0.15, jerseyM));
  root.add(limb(hip.clone().add(new THREE.Vector3(0, 0.02, 0)), shoulder.clone().add(new THREE.Vector3(0, 0.02, 0)), 0.152, jerseySideM)).scale.set(0.35, 1, 1); // stripe
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), bibM); pelvis.position.copy(hip); pelvis.scale.set(1, 0.8, 1.1); root.add(pelvis);
  for (const side of [-1, 1]) {
    const sh = shoulder.clone().add(new THREE.Vector3(0.18 * side, 0, 0));
    const elbow = new THREE.Vector3(0.22 * side, 1.12, -0.42), hand = new THREE.Vector3(0.21 * side, 0.92, -0.52);
    root.add(limb(sh, elbow, 0.045, jerseyM), limb(elbow, hand, 0.038, skinM));
  }
  const neck = limb(shoulder, new THREE.Vector3(0, 1.47, -0.4), 0.05, skinM); root.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), skinM); head.position.set(0, 1.52, -0.45); root.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.128, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), helmetM);
  helmet.position.set(0, 1.545, -0.43); helmet.scale.set(1, 0.85, 1.25); helmet.rotation.x = -0.35; root.add(helmet);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.06), blackM); visor.position.set(0, 1.51, -0.55); root.add(visor);

  // Soft contact shadow under the bike.
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.scale.set(0.35, 0.85, 1); shadow.position.y = 0.01; root.add(shadow);

  const legs = [new THREE.Group(), new THREE.Group()];
  legs.forEach((g) => root.add(g));
  const crankL = 0.172;
  function pose(angle: number) {
    legs.forEach((g, i) => {
      g.clear();
      const a = angle + i * Math.PI, side = i ? 0.11 : -0.11;
      const pedal = new THREE.Vector3(side, bb.y + Math.sin(a) * crankL, bb.z + Math.cos(a) * crankL);
      g.add(rod(new THREE.Vector3(side * 0.6, bb.y, bb.z), pedal, 0.01, rimM));
      const h = new THREE.Vector3(side, hip.y, hip.z);
      const L1 = 0.44, L2 = 0.45, d = Math.min(h.distanceTo(pedal), L1 + L2 - 0.01);
      const dir = pedal.clone().sub(h).normalize();
      const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), up = Math.sqrt(Math.max(0, L1 * L1 - along * along));
      const perp = new THREE.Vector3(0, -dir.z, dir.y).normalize();
      if (perp.z > 0) perp.negate();
      const knee = h.clone().add(dir.clone().multiplyScalar(along)).add(perp.multiplyScalar(up));
      const ankle = pedal.clone().add(new THREE.Vector3(0, 0.04, 0.02));
      g.add(limb(h, knee, 0.068, bibM), limb(knee, ankle, 0.048, skinM));
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.24), shoeM);
      shoe.position.copy(pedal).add(new THREE.Vector3(0, 0.02, -0.03)); g.add(shoe);
    });
  }
  pose(0);
  return { root, wheels, pose };
}

export interface RiderState { lng: number; lat: number; headingDeg: number; cadence: number; speedMs: number; elevation: number; scale: number }

export function createRiderLayer(): CustomLayerInterface & { update(s: RiderState): void } {
  let map: MlMap;
  let renderer: THREE.WebGLRenderer;
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  const rider = buildRider();
  scene.add(rider.root);
  scene.add(new THREE.HemisphereLight(0xdfeeff, 0x4a4038, 1.6));
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.4); sun.position.set(0.6, 1, 0.4); scene.add(sun);
  let state: RiderState | null = null;
  let crank = 0, wheelAngle = 0, last = performance.now();

  return {
    id: 'rider-3d',
    type: 'custom',
    renderingMode: '3d',
    onAdd(m, gl) {
      map = m;
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
    },
    update(s) { state = s; map?.triggerRepaint(); },
    render(_gl, options: CustomRenderMethodInput) {
      if (!state) return;
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      crank += (state.cadence / 60) * Math.PI * 2 * dt;
      wheelAngle += (state.speedMs / 0.34) * dt;
      rider.pose(crank);
      rider.wheels.forEach((w) => { w.rotation.x = -wheelAngle; });

      const mc = maplibregl.MercatorCoordinate.fromLngLat([state.lng, state.lat], state.elevation);
      const s = mc.meterInMercatorCoordinateUnits() * state.scale;
      const model = new THREE.Matrix4()
        .makeTranslation(mc.x, mc.y, mc.z)
        .scale(new THREE.Vector3(s, -s, s))
        .multiply(new THREE.Matrix4().makeRotationZ((-state.headingDeg * Math.PI) / 180))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      camera.projectionMatrix = new THREE.Matrix4().fromArray(options.defaultProjectionData.mainMatrix as unknown as number[]).multiply(model);
      renderer.resetState();
      renderer.render(scene, camera);
    },
  };
}
