// Shared pieces for the stand-alone three.js views (Photoreal and Game world):
// sky dome, sun lighting, and the athletes (you plus anyone else on the route) with name tags.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildRider, buildRower, buildRunner } from './models';
import { GHOST_PAINT, myBoatPaint } from '../sim/rowGame';
import type { Other } from './Flyover';
import type { SunPos } from './sun';
import { skyFor } from './sun';

/** A big gradient sphere for the sky, with a soft sun glow. */
export function skyDome(sun: SunPos, radius = 20000) {
  const k = skyFor(sun, true);
  const a = (sun.azimuthDeg * Math.PI) / 180, e = (sun.altitudeDeg * Math.PI) / 180;
  const sunDir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(k.sky['sky-color']) }, horizon: { value: new THREE.Color(k.sky['horizon-color']) }, sunDir: { value: sunDir }, sunCol: { value: new THREE.Color(k.sunColor) } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunCol; varying vec3 vDir;
      void main(){ float h = clamp(vDir.y, 0.0, 1.0); vec3 c = mix(horizon, top, pow(h, 0.55));
      float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0); c += sunCol * (pow(s, 600.0) * 2.0 + pow(s, 12.0) * 0.25);
      if (vDir.y < 0.0) c = horizon; gl_FragColor = vec4(c, 1.0); }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), mat);
  dome.frustumCulled = false; dome.renderOrder = -10;
  return { dome, fogColor: new THREE.Color(k.sky['fog-color']), sky: k, sunDir };
}

export function addLights(scene: THREE.Scene, renderer: THREE.WebGLRenderer, sun: SunPos) {
  const k = skyFor(sun, true);
  const a = (sun.azimuthDeg * Math.PI) / 180, e = (Math.max(sun.altitudeDeg, 4) * Math.PI) / 180;
  const hemi = new THREE.HemisphereLight(0xdfeeff, 0x5a5040, k.ambient); scene.add(hemi);
  const light = new THREE.DirectionalLight(k.sunColor, k.sunIntensity);
  light.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).multiplyScalar(100);
  scene.add(light, light.target);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
  return { hemi, light, env, night: k.night };
}

export type Model = { root: THREE.Object3D; pose(a: number): void; spin?(a: number): void; setSpeed?(v: number): void };
export type AthleteKind = 'bike' | 'run' | 'row';
export type Who = 'me' | 'ghost' | 'other';
/** Builds the model for one athlete; `id` tells the others apart. */
export type ModelMaker = (kind: AthleteKind, who: Who, id: string) => Model;
export const defaultModel = (kind: AthleteKind, who: Who = 'other'): Model => (kind === 'bike' ? buildRider() : kind === 'run' ? buildRunner() : buildRower(undefined, who === 'me' ? myBoatPaint() : who === 'ghost' ? GHOST_PAINT : undefined));

/** Other boats keep to their own lanes beside yours, so that oars don't touch. Metres to the right. */
const LANES = [5.6, -5.6, 11.4, -11.4];
export interface Placement { pos: THREE.Vector3; fwd: THREE.Vector3 }

/**
 * You and the others on the route. `place(distance)` turns a distance along the route into a scene position
 * (on the ground) and a forward direction. On `wide` water there are more lanes
 * of boats, and it says how far out they may go at each distance.
 */
export function createAthletes(scene: THREE.Scene, kind: AthleteKind, env: THREE.Texture | null, make: ModelMaker = defaultModel, wide?: (distance: number) => number) {
  const me = make(kind, 'me', 'me'); scene.add(me.root);
  const all = new Map<string, { m: Model; shown: number; yaw: number | null; phase: number; tag: CSS2DObject; wheel: number }>();
  let myShown = 0, myYaw: number | null = null, crank = 0, wheel = 0;
  const applyEnv = (o: THREE.Object3D) => o.traverse((c) => { const mm = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (mm && 'envMap' in mm && env) { mm.envMap = env; mm.envMapIntensity = 0.6; } });
  applyEnv(me.root);
  const yawOf = (f: THREE.Vector3) => Math.atan2(-f.x, -f.z);
  const ease = (cur: number | null, want: number, k: number) => { if (cur === null) return want; let d = want - cur; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return cur + d * k; };

  return {
    me,
    /** Returns your eased distance and placement for the camera. */
    update(dt: number, now: number, L: { distance: number; speedMs: number; at: number; cadence: number; others: Other[] }, lengthM: number, place: (d: number) => Placement | null) {
      const target = Math.min(lengthM, L.distance + L.speedMs * Math.min(0.5, (now - L.at) / 1000));
      myShown += (target - myShown) * Math.min(1, dt * 6);
      if (Math.abs(target - myShown) > 200) myShown = target;
      const p = place(myShown);
      crank += (L.cadence / 60) * Math.PI * 2 * dt; wheel += (L.speedMs / 0.34) * dt;
      if (p) {
        myYaw = ease(myYaw, yawOf(p.fwd), Math.min(1, dt * 2.5));
        me.root.position.copy(p.pos); me.root.rotation.y = myYaw;
        me.setSpeed?.(L.speedMs); me.pose(crank); me.spin?.(wheel);
      }
      // Others
      for (const [id, x] of all) if (!L.others.some((o) => o.id === id)) { scene.remove(x.m.root); x.tag.element.remove(); all.delete(id); }
      for (const o of L.others) {
        let x = all.get(o.id);
        if (!x) {
          const m = make(o.kind, o.id === 'ghost' ? 'ghost' : 'other', o.id); applyEnv(m.root); scene.add(m.root);
          const el = document.createElement('div'); el.className = `map-tag ${o.kind}`;
          const tag = new CSS2DObject(el); tag.position.set(0, 2.3, 0); m.root.add(tag);
          x = { m, shown: o.distance, yaw: null, phase: Math.random() * 6, tag, wheel: 0 };
          all.set(o.id, x);
        }
        (x.tag.element as HTMLElement).textContent = o.label;
        const t = Math.min(lengthM, o.distance + o.speedMs * Math.min(0.5, (now - L.at) / 1000));
        x.shown += (t - x.shown) * Math.min(1, dt * 6);
        if (Math.abs(t - x.shown) > 200) x.shown = t; // a new lap
        const q = place(x.shown); if (!q) continue;
        x.yaw = ease(x.yaw, yawOf(q.fwd), Math.min(1, dt * 2.5));
        const cad = o.speedMs < 0.3 ? 0 : o.kind === 'bike' ? 85 : o.kind === 'row' ? 24 : 70 + o.speedMs * 2;
        x.phase += (cad / 60) * Math.PI * 2 * dt; x.wheel += (o.speedMs / 0.34) * dt;
        x.m.root.position.copy(q.pos); if (o.kind === 'row') { const lane = LANES[L.others.indexOf(o) % (wide ? 4 : 2)], side = wide ? Math.sign(lane) * Math.min(Math.abs(lane), wide(((x.shown % lengthM) + lengthM) % lengthM)) : lane; x.m.root.position.x -= q.fwd.z * side; x.m.root.position.z += q.fwd.x * side; }
        x.m.root.rotation.y = x.yaw;
        x.m.setSpeed?.(o.speedMs); x.m.pose(x.phase); x.m.spin?.(x.wheel);
      }
      return { shown: myShown, place: p, yaw: myYaw ?? 0 };
    },
    dispose() { for (const x of all.values()) x.tag.element.remove(); },
  };
}

/** Third-person or overhead camera placement behind `pos`, facing along `yaw`. */
export function chaseCamera(cam: THREE.PerspectiveCamera, pos: THREE.Vector3, yaw: number, mode: 'chase' | 'overhead', gradePct: number, dt: number) {
  const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const back = mode === 'chase' ? 7.5 : 70, up = mode === 'chase' ? 2.6 + Math.max(0, gradePct) * 0.05 : 90;
  const want = pos.clone().addScaledVector(fwd, -back).add(new THREE.Vector3(0, up, 0));
  if (cam.position.distanceTo(want) > 60 && mode === 'chase') cam.position.copy(want);
  else cam.position.lerp(want, Math.min(1, dt * 4));
  cam.lookAt(pos.clone().addScaledVector(fwd, mode === 'chase' ? 12 : 10).add(new THREE.Vector3(0, mode === 'chase' ? 1.2 : 0, 0)));
}
