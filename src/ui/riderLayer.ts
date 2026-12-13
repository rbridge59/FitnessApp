// A 3D rider drawn on the MapLibre map with three.js. Original low-poly design built from simple shapes.
import * as THREE from 'three';
import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';

const SCALE = 6; // drawn larger than life so the rider reads well from the chase camera

function mat(color: number) { return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1 }); }

function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) {
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return mesh;
}

/** Builds the bike and rider. Model space: metres, Y up, rider faces -Z. */
function buildRider() {
  const frameM = mat(0xff7a1a), tyreM = mat(0x1a1a1a), kitM = mat(0x2b6fff), skinM = mat(0xe0b08a), helmetM = mat(0xffffff), shortsM = mat(0x111827);
  const root = new THREE.Group();
  const R = 0.34, wb = 1.0; // wheel radius, wheelbase
  const rearHub = new THREE.Vector3(0, R, wb / 2), frontHub = new THREE.Vector3(0, R, -wb / 2);
  const wheels: THREE.Mesh[] = [];
  for (const hub of [rearHub, frontHub]) {
    const w = new THREE.Mesh(new THREE.TorusGeometry(R, 0.025, 8, 24), tyreM);
    w.position.copy(hub); w.rotation.y = Math.PI / 2;
    root.add(w); wheels.push(w);
  }
  const bb = new THREE.Vector3(0, 0.3, 0.05), seatTop = new THREE.Vector3(0, 0.95, 0.22), headTop = new THREE.Vector3(0, 0.92, -0.38);
  for (const [a, b] of [[rearHub, bb], [rearHub, seatTop], [bb, seatTop], [bb, headTop], [seatTop, headTop], [headTop, frontHub]] as const) root.add(tube(a, b, 0.022, frameM));
  root.add(tube(headTop, headTop.clone().add(new THREE.Vector3(0, 0.05, -0.12)), 0.02, tyreM)); // stem
  root.add(tube(new THREE.Vector3(-0.21, 0.97, -0.5), new THREE.Vector3(0.21, 0.97, -0.5), 0.018, tyreM)); // bars

  // Rider: torso leaning forward, arms to the bars, head with helmet.
  const hip = new THREE.Vector3(0, 1.02, 0.2), shoulder = new THREE.Vector3(0, 1.38, -0.28);
  root.add(tube(hip, shoulder, 0.13, kitM));
  for (const side of [-1, 1]) root.add(tube(shoulder.clone().add(new THREE.Vector3(0.17 * side, 0, 0)), new THREE.Vector3(0.2 * side, 0.98, -0.5), 0.045, skinM));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), skinM);
  head.position.set(0, 1.5, -0.42); root.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), helmetM);
  helmet.position.set(0, 1.53, -0.42); helmet.rotation.x = -0.5; root.add(helmet);

  // Legs: rebuilt each frame from the crank angle (simple two-bone IK).
  const legs = [new THREE.Group(), new THREE.Group()];
  legs.forEach((g) => root.add(g));
  const thighM = shortsM;
  function pose(angle: number) {
    legs.forEach((g, i) => {
      g.clear();
      const a = angle + i * Math.PI, side = i ? 0.1 : -0.1;
      const pedal = new THREE.Vector3(side, bb.y + Math.sin(a) * 0.17, bb.z + Math.cos(a) * 0.17);
      const h = new THREE.Vector3(side, hip.y, hip.z);
      const L1 = 0.46, L2 = 0.46, d = Math.min(h.distanceTo(pedal), L1 + L2 - 0.01);
      const dir = pedal.clone().sub(h).normalize();
      const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), up = Math.sqrt(Math.max(0, L1 * L1 - along * along));
      const perp = new THREE.Vector3(0, -dir.z, dir.y).normalize(); // knee points forward/up
      if (perp.z > 0) perp.negate();
      const knee = h.clone().add(dir.clone().multiplyScalar(along)).add(perp.multiplyScalar(up));
      g.add(tube(h, knee, 0.07, thighM), tube(knee, pedal, 0.05, skinM));
      g.add(tube(pedal.clone().add(new THREE.Vector3(0, 0, -0.06)), pedal.clone().add(new THREE.Vector3(0, 0, 0.06)), 0.03, tyreM));
    });
  }
  pose(0);
  return { root, wheels, pose };
}

export interface RiderState { lng: number; lat: number; headingDeg: number; cadence: number; speedMs: number }

export function createRiderLayer(): CustomLayerInterface & { update(s: RiderState): void } {
  let map: MlMap;
  let renderer: THREE.WebGLRenderer;
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  const rider = buildRider();
  scene.add(rider.root);
  scene.add(new THREE.AmbientLight(0xffffff, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(0.5, 1, 0.3); scene.add(sun);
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
      rider.wheels.forEach((w) => { w.rotation.x = wheelAngle; });

      const ground = map.queryTerrainElevation([state.lng, state.lat]) ?? 0;
      const mc = maplibregl.MercatorCoordinate.fromLngLat([state.lng, state.lat], ground);
      const s = mc.meterInMercatorCoordinateUnits() * SCALE;
      const model = new THREE.Matrix4()
        .makeTranslation(mc.x, mc.y, mc.z)
        .scale(new THREE.Vector3(s, -s, s))
        .multiply(new THREE.Matrix4().makeRotationZ((-state.headingDeg * Math.PI) / 180))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      camera.projectionMatrix = new THREE.Matrix4().fromArray(options.defaultProjectionData.mainMatrix as unknown as number[]).multiply(model);
      renderer.resetState();
      renderer.render(scene, camera);
      if (state.cadence > 0 || state.speedMs > 0) map.triggerRepaint(); // keep the legs moving
    },
  };
}
