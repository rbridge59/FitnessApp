// A 3D rider drawn on the MapLibre map with three.js. Original low-poly design, true to scale.
import * as THREE from 'three';
import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildRider, buildRower, buildRunner } from './models';
import { GHOST_PAINT, myBoatPaint } from '../sim/rowGame';

export interface RiderState { lng: number; lat: number; headingDeg: number; cadence: number; speedMs: number; elevation: number; scale: number }

export function createRiderLayer(kind: 'bike' | 'run' | 'row' = 'bike', id = 'rider-3d'): CustomLayerInterface & { update(s: RiderState): void; setSun(dir: THREE.Vector3, color: string, intensity: number, ambient: number): void } {
  let map: MlMap;
  let renderer: THREE.WebGLRenderer;
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  const rider = kind === 'bike' ? buildRider() : null;
  const runner = kind === 'run' ? buildRunner() : null;
  const rower = kind === 'row' ? buildRower(undefined, id === 'rider-3d' ? myBoatPaint() : id === 'other-ghost' ? GHOST_PAINT : undefined) : null;
  scene.add((rider ?? runner ?? rower)!.root);
  const hemi = new THREE.HemisphereLight(0xdfeeff, 0x4a4038, 1.6); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.4); sun.position.set(0.6, 1, 0.4); scene.add(sun);
  let state: RiderState | null = null;
  let crank = 0, wheelAngle = 0, last = performance.now();

  return {
    id,
    type: 'custom',
    renderingMode: '3d',
    onAdd(m, gl) {
      map = m;
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
      // Soft studio reflections so the paint, helmet and fabric shade properly.
      const pm = new THREE.PMREMGenerator(renderer);
      scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.3;
      pm.dispose(); renderer.resetState();
    },
    update(s) { state = s; map?.triggerRepaint(); },
    setSun(dir, color, intensity, ambient) { sun.position.copy(dir); sun.color.set(color); sun.intensity = intensity; hemi.intensity = ambient; },
    render(_gl, options: CustomRenderMethodInput) {
      if (!state) return;
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      crank += (state.cadence / 60) * Math.PI * 2 * dt;
      wheelAngle += (state.speedMs / 0.34) * dt;
      if (rider) { rider.pose(crank); rider.spin(wheelAngle); }
      if (runner) { runner.setSpeed(state.speedMs); runner.pose(crank); }
      if (rower) rower.pose(crank);

      (rider ?? runner ?? rower)!.root.rotation.y = (-state.headingDeg * Math.PI) / 180;
      const mc = maplibregl.MercatorCoordinate.fromLngLat([state.lng, state.lat], state.elevation);
      const s = mc.meterInMercatorCoordinateUnits() * state.scale;
      const model = new THREE.Matrix4()
        .makeTranslation(mc.x, mc.y, mc.z)
        .scale(new THREE.Vector3(s, -s, s))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      camera.projectionMatrix = new THREE.Matrix4().fromArray(options.defaultProjectionData.mainMatrix as unknown as number[]).multiply(model);
      renderer.resetState();
      renderer.render(scene, camera);
    },
  };
}
