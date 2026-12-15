// Photoreal 3D view: Google's photorealistic 3D tiles (real buildings, trees and terrain) with the riders on top.
// Needs a Google Maps Platform key with the Map Tiles API turned on (Settings → Connections).
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { TilesRenderer } from '3d-tiles-renderer';
import { GoogleCloudAuthPlugin, GLTFExtensionsPlugin, ReorientationPlugin, TilesFadePlugin } from '3d-tiles-renderer/plugins';
import { api } from '../api';
import { elevationAt, positionAt } from '../sim/route';
import { sunFor } from './sun';
import { addLights, chaseCamera, createAthletes, skyDome, type Placement } from './scene3d';
import type { ViewProps } from './Flyover';

let keyCache: string | null | undefined;
const getKey = async () => (keyCache !== undefined ? keyCache : (keyCache = await api<{ googleKey: string | null }>('/api/maps/config').then((r) => r.googleKey, () => null)));

export function PhotorealView(props: ViewProps) {
  const el = useRef<HTMLDivElement>(null);
  const [credits, setCredits] = useState('');
  const live = useRef({ ...props, at: 0 });
  useEffect(() => { live.current = { ...props, at: performance.now() }; },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.distance, props.speedMs, props.cadence, props.mode, props.gradePct, props.others]);
  const { route, kind, time, quality, onFail } = props;

  useEffect(() => {
    const box = el.current; if (!box) return;
    let stop = false, raf = 0;
    const cleanups: (() => void)[] = [];
    (async () => {
      const key = await getKey();
      if (stop) return;
      if (!key) { onFail('Photoreal 3D needs a Google Maps key. An admin can add one in Settings → Connections.'); return; }
      const start = positionAt(route, 0)!;
      const sun = sunFor(time, start.lat, start.lon);

      const renderer = new THREE.WebGLRenderer({ antialias: quality === 'high', logarithmicDepthBuffer: true });
      renderer.setPixelRatio(quality === 'high' ? Math.min(2, devicePixelRatio) : 1);
      renderer.setSize(box.clientWidth, box.clientHeight);
      box.appendChild(renderer.domElement);
      const labels = new CSS2DRenderer(); labels.setSize(box.clientWidth, box.clientHeight);
      Object.assign(labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
      box.appendChild(labels.domElement);
      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(60, box.clientWidth / box.clientHeight, 0.5, 40000);
      const sky = skyDome(sun, 30000); scene.add(sky.dome);
      scene.fog = new THREE.Fog(sky.fogColor, 1500, 9000);
      const lights = addLights(scene, renderer, sun);

      // Google tiles, re-centred so the start of the route is at the origin with +Y up.
      const tiles = new TilesRenderer();
      const draco = new DRACOLoader().setDecoderPath('/draco/');
      tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true }));
      tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
      tiles.registerPlugin(new TilesFadePlugin());
      tiles.registerPlugin(new ReorientationPlugin({ lat: (start.lat * Math.PI) / 180, lon: (start.lon * Math.PI) / 180, height: elevationAt(route, 0) + 50, recenter: true }));
      tiles.errorTarget = quality === 'high' ? 8 : 16;
      tiles.setCamera(cam); tiles.setResolutionFromRenderer(cam, renderer);
      scene.add(tiles.group);
      // Give up quickly (and fall back to another view) if Google refuses the key or no tiles arrive.
      let gotTiles = false, gaveUp = false;
      const giveUp = (why: string) => { if (gaveUp || stop) return; gaveUp = true; onFail(why); };
      const explain = (m: string) => /\b(400|401|403)\b/.test(m) ? `Google refused the key (${m}). Check the Map Tiles API is turned on, billing is set up, and the key allows https://fitness.russellbridge.co.uk/*.`
        : /\b429\b/.test(m) ? 'Google says the daily limit for 3D tiles has been reached. Try again tomorrow, or raise the "root requests" quota for the Map Tiles API.'
        : `Google's 3D tiles didn't load (${m}).`;
      tiles.addEventListener('load-model', () => { gotTiles = true; });
      tiles.addEventListener('load-error', (e: { error?: Error }) => { if (!gotTiles) giveUp(explain(e.error?.message ?? 'error')); });
      const timer = setTimeout(() => { if (!gotTiles) giveUp("Google's 3D tiles didn't arrive within 25 seconds. Showing the map instead."); }, 25000);
      cleanups.push(() => clearTimeout(timer));

      // Route distance → scene position. Height comes from the tiles themselves (ray cast straight down).
      const ell = tiles.ellipsoid, v = new THREE.Vector3();
      const toScene = (lat: number, lon: number, h: number) => { tiles.group.updateMatrixWorld(); return ell.getCartographicToPosition((lat * Math.PI) / 180, (lon * Math.PI) / 180, h, v.clone()).applyMatrix4(tiles.group.matrixWorld); };
      const ray = new THREE.Raycaster(); const down = new THREE.Vector3(0, -1, 0);
      const groundCache = new Map<number, number>(); // per 5 m of route: tile surface height in scene Y
      let geoid = 50; // tiles use ellipsoid heights; the route uses sea level. Learnt from the hits.
      let lastGround: number | null = null;
      // Finer tiles keep arriving, so forget cached heights whenever new ones load (at most once a second).
      let dirty = false, lastClear = 0;
      tiles.addEventListener('load-model', () => { dirty = true; });
      const groundAt = (d: number, p: THREE.Vector3) => {
        const k = Math.round(d / 5);
        const hit = groundCache.get(k);
        if (hit !== undefined) return hit;
        // Cast from well above: the route's own heights can be hundreds of metres out (or missing).
        ray.set(new THREE.Vector3(p.x, Math.max(p.y, lastGround ?? p.y) + 3000, p.z), down);
        ray.far = 8000;
        const hits = ray.intersectObject(tiles.group, true);
        if (!hits.length) return null;
        // Prefer the surface nearest where we were (so trees and bridges overhead don't lift us); first time, the top.
        const h = lastGround === null ? hits[0] : hits.reduce((a, x) => (Math.abs(x.point.y - lastGround!) < Math.abs(a.point.y - lastGround!) ? x : a));
        groundCache.set(k, h.point.y); if (groundCache.size > 4000) groundCache.clear();
        return h.point.y;
      };
      let lastRay = 0;
      const place = (d: number): Placement | null => {
        const a = positionAt(route, d), b = positionAt(route, Math.max(0, d - 6)), c = positionAt(route, Math.min(route.lengthM, d + 10));
        if (!a || !b || !c) return null;
        const pos = toScene(a.lat, a.lon, elevationAt(route, d) + geoid);
        const fwd = toScene(c.lat, c.lon, 0).sub(toScene(b.lat, b.lon, 0)); fwd.y = 0; fwd.normalize();
        const now = performance.now();
        if (dirty && now - lastClear > 1000) { dirty = false; lastClear = now; groundCache.clear(); }
        const cached = groundCache.get(Math.round(d / 5));
        if (cached !== undefined) pos.y = cached;
        else if (now - lastRay > 60) { lastRay = now; const g = groundAt(d, pos); if (g !== null) { geoid += g - pos.y; pos.y = g; lastGround = g; } }
        return { pos, fwd };
      };

      const people = createAthletes(scene, kind, lights.env);
      cleanups.push(() => people.dispose());
      let last = performance.now(), creditT = 0;
      const frame = (now: number) => {
        if (stop) return;
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.1, (now - last) / 1000); last = now;
        const L = live.current;
        const r = people.update(dt, now, L, route.lengthM, place);
        if (r.place) {
          chaseCamera(cam, r.place.pos, r.yaw, L.mode, L.gradePct, dt);
          lights.light.target.position.copy(r.place.pos); lights.light.position.copy(r.place.pos).add(lights.light.position.clone().sub(lights.light.target.position).normalize().multiplyScalar(100));
          sky.dome.position.copy(cam.position);
        }
        cam.updateMatrixWorld();
        try { tiles.update(); } catch (e) { giveUp(explain((e as Error).message)); }
        renderer.render(scene, cam); labels.render(scene, cam);
        if (now - creditT > 2000) {
          creditT = now;
          const parts = tiles.getAttributions().filter((x) => x.type === 'string').map((x) => String(x.value));
          setCredits(['Google', ...parts].join(' · '));
        }
      };
      raf = requestAnimationFrame(frame);
      const onResize = () => { renderer.setSize(box.clientWidth, box.clientHeight); labels.setSize(box.clientWidth, box.clientHeight); cam.aspect = box.clientWidth / box.clientHeight; cam.updateProjectionMatrix(); tiles.setResolutionFromRenderer(cam, renderer); };
      const ro = new ResizeObserver(onResize); ro.observe(box);
      cleanups.push(() => { ro.disconnect(); tiles.dispose(); draco.dispose(); renderer.dispose(); renderer.domElement.remove(); labels.domElement.remove(); });
    })().catch((e) => { if (!stop) onFail(`Photoreal view failed: ${(e as Error).message}`); });
    return () => { stop = true; cancelAnimationFrame(raf); cleanups.forEach((f) => f()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, kind, time, quality]);

  return (
    <div className="flyover photoreal">
      {/* The 3D canvas lives in its own box that React never touches (an empty-string child made React clear it). */}
      <div ref={el} className="photoreal-canvas" />
      {credits ? <div className="tile-credits">{credits}</div> : null}
    </div>
  );
}
