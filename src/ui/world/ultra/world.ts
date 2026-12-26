// Puts the Ultra game world together: ground, grass, trees, water, sky, road, riders and finishing effects.
import * as THREE from 'three';
import { laneRoom } from '../../../sim/thamesLanes';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { positionAt } from '../../../sim/route';
import { RIVER } from '../../../sim/coast';
import { THAMES } from '../../../sim/thames';
import { chaseCamera, createAthletes, type ModelMaker } from '../../scene3d';
import { sunFor } from '../../sun';
import type { ViewProps } from '../../Flyover';
import type { Weather } from '../../WorldView';
import { kmBoards, rain } from '../scenery';
import { buildRoad, roadPlace } from '../terrain';
import type { BodyData } from './body';
import type { Shared } from './glsl';
import type { City } from './city';
import { createCoast } from './coast';
import { createGround } from './ground';
import { createLondon } from './london';
import { ultraRider, ultraRower, ultraRunner } from './people';
import { createPost } from './post';
import { createRoad } from './road';
import { createSky, farMountains } from './sky';
import { noiseTexture } from './textures';
import { createTrees } from './trees';
import { createRiver, createSea, createThames, rowingPath, type Water } from './water';

export type Live = ViewProps & { at: number };
/** Most pixels drawn per frame: a full 4K picture. */
const MAX_PIXELS = 3840 * 2160;
const SCALES = [1, 0.8, 0.62];

export function createUltraWorld(box: HTMLElement, o: Pick<ViewProps, 'route' | 'kind' | 'time'> & { weather: Weather; live: () => Live; body: BodyData | null; city?: City | null; onSlow?: () => void }) {
  const { route, kind } = o, start = positionAt(route, 0)!, sun = sunFor(o.time, start.lat, start.lon), road = buildRoad(route);
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  box.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer(); Object.assign(labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' }); box.appendChild(labels.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(58, 1, 0.4, 30000);

  const noise = noiseTexture(), sky = createSky(scene, renderer, sun, o.weather, noise);
  const shared: Shared = { uNoise: { value: noise }, uTime: { value: 0 }, uCloudShade: { value: sky.cloudShade }, uWet: { value: o.weather === 'rain' ? 1 : 0 }, uCoast: { value: road.coast ? 1 : 0 } };
  const half = kind === 'row' ? 8 : 3.5;
  const city = road.thames ? o.city : null; if (road.thames && !city) throw new Error('The city model is missing');
  const ground = city ? null : createGround(scene, road, half, shared), trees = createTrees(scene, road, kind === 'row' ? 14 : 10, shared, city ? { spots: city.trees, y: THAMES.land } : undefined);
  const parts: { dispose(): void }[] = [], waters: Water[] = [];
  const london = city ? createLondon(scene, city, shared, sky.dark) : null; if (london) parts.push(london);
  // Streets and stone throw warm light back into the shade.
  if (london && !sky.dark) scene.add(new THREE.HemisphereLight(0xffe9d2, 0xffe2c0, o.weather === 'clear' ? 0.55 : 0.25));
  if (kind === 'row' && !city) waters.push(createRiver(scene, rowingPath(road), 17, shared));
  else if (!city) { parts.push(createRoad(scene, road, shared)); scene.add(kmBoards(road, route.lengthM)); }
  if (road.coast) { waters.push(createSea(scene, road, shared), createRiver(scene, RIVER.map((p) => ({ x: p.x, y: p.level, z: p.z })), 25, shared)); }
  const coast = road.coast ? createCoast(scene, road, shared, sky.dark) : null; if (coast) parts.push(coast);
  const mountains = road.coast || city || o.weather === 'fog' ? null : farMountains(); if (mountains) scene.add(mountains);
  const drops = o.weather === 'rain' ? rain(9000) : null; if (drops) scene.add(drops.lines);

  const make: ModelMaker | undefined = o.body ? (k, who, id) => (k === 'bike' ? ultraRider(o.body!, shared, id) : k === 'run' ? ultraRunner(o.body!, shared, id) : ultraRower(o.body!, shared, id, who)) : undefined;
  const people = createAthletes(scene, kind, scene.environment, make, road.thames ? laneRoom : undefined);
  people.me.root.traverse((x) => { x.castShadow = !((x as THREE.Mesh).material instanceof THREE.ShaderMaterial); });
  let lamp: THREE.SpotLight | null = null;
  if (sky.dark && kind !== 'row') { lamp = new THREE.SpotLight(0xfff1d6, 420, 90, 0.58, 0.8, 1.7); scene.add(lamp, lamp.target); }

  if (city) waters.push(createThames(scene, shared, { renderer, cam, hide: () => (drops ? [drops.lines] : []) }));
  // On the river at night, a soft light on you and your boat.
  const glow = sky.dark && kind === 'row' ? new THREE.PointLight(0xffe2b8, 14, 16, 1.6) : null; if (glow) scene.add(glow);
  const post = createPost(renderer, scene, cam);
  let scale = 0;
  const resize = () => {
    const w = Math.max(1, box.clientWidth), h = Math.max(1, box.clientHeight);
    // Draw a little finer than the screen on ordinary monitors, up to full 4K.
    const ratio = Math.min(Math.max(devicePixelRatio, 1.5), Math.max(1, Math.sqrt(MAX_PIXELS / (w * h)))) * SCALES[scale];
    renderer.setPixelRatio(ratio); renderer.setSize(w, h); labels.setSize(w, h);
    const s = renderer.getDrawingBufferSize(new THREE.Vector2()); post.setSize(s.x, s.y);
    cam.aspect = w / h; cam.updateProjectionMatrix();
  };
  resize();

  // The first view is built in full; after that the world grows a few milliseconds at a time.
  const p0 = roadPlace(road, o.live().distance).pos; cam.position.copy(p0);
  ground?.update(p0.x, p0.z, p0, Infinity); trees.update(p0.x, p0.z, Infinity, 480);

  let time = 0, slow = 0, frames = 0, span = 0;
  return {
    renderer, scene, cam,
    /** Draws one frame. `budget` is how many milliseconds may go on building new scenery. */
    frame(dt: number, now: number, budget = 4) {
      const L = o.live(); time += dt; shared.uTime.value = time;
      const r = people.update(dt, now, L, route.lengthM, (d) => roadPlace(road, d));
      const p = r.place!.pos, f = r.place!.fwd;
      chaseCamera(cam, p, r.yaw, L.mode, L.gradePct, dt); cam.updateMatrixWorld();
      const until = performance.now() + budget;
      ground?.update(p.x, p.z, cam.position, until); trees.update(p.x, p.z, until);
      sky.update(cam.position, p.clone().addScaledVector(f, L.mode === 'chase' ? 75 : 0), time);
      for (const w of waters) w.update(cam.position);
      coast?.update(cam.position, time); london?.update(cam.position, time);
      mountains?.position.set(cam.position.x, p.y, cam.position.z);
      drops?.step(dt, cam.position);
      if (glow) glow.position.copy(p).addScaledVector(f, -2.2).add(new THREE.Vector3(1.2, 2.6, 0));
      if (lamp) { lamp.position.copy(p).addScaledVector(f, 0.6).add(new THREE.Vector3(0, 1.0, 0)); lamp.target.position.copy(p).addScaledVector(f, 16); }
      post.render(); labels.render(scene, cam);
    },
    /** Call with the real time each frame took. Lowers the resolution, then asks for help, if the device can't keep up. */
    pace(ms: number) {
      if (ms > 400) return; // the tab was in the background
      span += ms; if (++frames < 90) return;
      const avg = span / frames; span = frames = 0;
      if (avg > 24 && scale < SCALES.length - 1) { scale++; resize(); } else if (avg > 40 && scale === SCALES.length - 1 && ++slow === 2) o.onSlow?.();
    },
    /** Draws the scene as it stands from any viewpoint (used to take pictures of it). */
    shoot(x: number, y: number, z: number, tx: number, ty: number, tz: number) { cam.position.set(x, y, z); cam.lookAt(tx, ty, tz); cam.updateMatrixWorld(); ground?.update(x, z, cam.position, Infinity); trees.update(x, z, performance.now() + 1500); sky.update(cam.position, new THREE.Vector3(tx, ty, tz), time); for (const w of waters) w.update(cam.position); post.render(); },
    resize,
    dispose() {
      people.dispose(); ground?.dispose(); trees.dispose(); sky.dispose(); post.dispose(); noise.dispose();
      for (const x of [...parts, ...waters]) x.dispose();
      scene.traverse((x) => { (x as THREE.Mesh).geometry?.dispose(); });
      renderer.dispose(); renderer.domElement.remove(); labels.domElement.remove();
    },
  };
}
