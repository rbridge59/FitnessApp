// "Game world" view: an original, stylised landscape built around the route's real shape and hills,
// with you, the others and the AI bots riding or running through it. No map tiles needed.
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { laneRoom } from '../sim/thamesLanes';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { positionAt } from '../sim/route';
import { sunFor } from './sun';
import { addLights, chaseCamera, createAthletes, skyDome } from './scene3d';
import { buildPatch, buildRoad, buildRoadMesh, roadPlace, roadTexture } from './world/terrain';
import { buildScenery, kmBoards, rain, skyProps } from './world/scenery';
import type { ViewProps } from './Flyover';

export type Weather = 'clear' | 'cloudy' | 'rain' | 'fog';

export function WorldView(props: ViewProps & { weather: Weather }) {
  const el = useRef<HTMLDivElement>(null);
  const live = useRef({ ...props, at: 0 });
  useEffect(() => { live.current = { ...props, at: performance.now() }; },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.distance, props.speedMs, props.cadence, props.mode, props.gradePct, props.others]);
  const { route, kind, time, quality, weather, onFail } = props;

  useEffect(() => {
    const box = el.current; if (!box) return;
    let stop = false;
    if (!positionAt(route, 0)) { onFail('The game world needs a route with map points.'); return; }
    const high = quality !== 'balanced';
    const start = positionAt(route, 0)!;
    const sun = sunFor(time, start.lat, start.lon);
    const road = buildRoad(route);

    const renderer = new THREE.WebGLRenderer({ antialias: high });
    renderer.setPixelRatio(high ? Math.min(2, devicePixelRatio) : 1);
    renderer.setSize(box.clientWidth, box.clientHeight);
    renderer.shadowMap.enabled = high; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    box.appendChild(renderer.domElement);
    const labels = new CSS2DRenderer(); labels.setSize(box.clientWidth, box.clientHeight);
    Object.assign(labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    box.appendChild(labels.domElement);

    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(60, box.clientWidth / box.clientHeight, 0.3, 30000);
    const sky = skyDome(sun, 25000); scene.add(sky.dome);
    const lights = addLights(scene, renderer, sun);
    const wet = weather === 'rain', grey = weather === 'rain' || weather === 'cloudy' || weather === 'fog';
    if (grey) {
      const u = (sky.dome.material as THREE.ShaderMaterial).uniforms;
      (u.top.value as THREE.Color).lerp(new THREE.Color(0x9aa6b4), wet ? 0.8 : 0.55);
      (u.horizon.value as THREE.Color).lerp(new THREE.Color(0xc3cad3), 0.7);
      (u.sunCol.value as THREE.Color).multiplyScalar(0.2);
      sky.fogColor.lerp(new THREE.Color(0xbfc7d0), 0.7);
      lights.light.intensity *= wet ? 0.35 : 0.55; lights.hemi.intensity *= 1.15;
    }
    if (weather === 'fog') { const u = (sky.dome.material as THREE.ShaderMaterial).uniforms; (u.top.value as THREE.Color).copy(sky.fogColor).offsetHSL(0, 0, 0.04); (u.horizon.value as THREE.Color).copy(sky.fogColor); }
    scene.fog = weather === 'fog' ? new THREE.Fog(sky.fogColor, 30, 380) : new THREE.Fog(sky.fogColor, wet ? 300 : 900, wet ? 3500 : 9000);
    if (high) {
      const s = lights.light.shadow; s.mapSize.set(2048, 2048); s.bias = -0.0005; s.normalBias = 0.03;
      Object.assign(s.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 400 });
      lights.light.castShadow = true;
    }

    // Ground: a detailed patch near you, a coarse one to the horizon. Rebuilt as you move.
    const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: wet ? 0.7 : 1, flatShading: true });
    const farMat = groundMat.clone(); farMat.polygonOffset = true; farMat.polygonOffsetFactor = 2; farMat.polygonOffsetUnits = 4;
    const NEAR = high ? 1400 : 1000, NEAR_RES = high ? 7 : 11, MOVE = 350;
    let near: THREE.Mesh | null = null, far: THREE.Mesh | null = null, trees: THREE.Group | null = null;
    let nearAt = new THREE.Vector2(1e9, 1e9), farAt = new THREE.Vector2(1e9, 1e9);
    const rebuild = (x: number, z: number) => {
      if (road.thames) return; // London has its own streets and buildings
      if (Math.hypot(x - nearAt.x, z - nearAt.y) > MOVE) {
        nearAt = new THREE.Vector2(Math.round(x / 50) * 50, Math.round(z / 50) * 50);
        if (near) { scene.remove(near); near.geometry.dispose(); }
        near = new THREE.Mesh(buildPatch(road, nearAt.x, nearAt.y, NEAR, NEAR_RES), groundMat); near.receiveShadow = high; scene.add(near);
        if (trees) { scene.remove(trees); trees.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
        trees = buildScenery(road, nearAt.x, nearAt.y, NEAR * 0.9, high ? 11 : 16, high); scene.add(trees);
      }
      if (Math.hypot(x - farAt.x, z - farAt.y) > 2500) {
        farAt = new THREE.Vector2(Math.round(x / 100) * 100, Math.round(z / 100) * 100);
        if (far) { scene.remove(far); far.geometry.dispose(); }
        far = new THREE.Mesh(buildPatch(road, farAt.x, farAt.y, 12000, high ? 90 : 140, 0.6), farMat); scene.add(far);
      }
    };

    // Rowing: the route becomes a river.
    const roadTex = roadTexture();
    const roadMesh = kind === 'row'
      ? new THREE.Mesh(buildRoadMesh(road, 16), new THREE.MeshStandardMaterial({ color: grey ? 0x5b86a8 : 0x3d8fd6, roughness: 0.12, metalness: 0.15, envMap: lights.env, envMapIntensity: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
      : new THREE.Mesh(buildRoadMesh(road), new THREE.MeshStandardMaterial({ map: roadTex, roughness: wet ? 0.35 : 0.85, metalness: wet ? 0.1 : 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    roadMesh.receiveShadow = high; if (!road.thames) scene.add(roadMesh);
    // The coast's sea, river, village and landmarks (fetched only for that route).
    let coast: ReturnType<typeof import('./world/ultra/coast')['createCoast']> | null = null, coastNoise: THREE.Texture | null = null, clock = 0;
    if (road.coast) {
      const water = new THREE.MeshStandardMaterial({ color: grey ? 0x55788f : 0x2f86b8, roughness: 0.25, side: THREE.DoubleSide, envMap: lights.env, envMapIntensity: 0.6 });
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000).rotateX(-Math.PI / 2), water); scene.add(sea);
      void Promise.all([import('./world/ultra/coast'), import('./world/ultra/textures')]).then(([c, t]) => {
        if (stop) return;
        coastNoise = t.noiseTexture(); scene.add(new THREE.Mesh(c.riverRibbon(), water));
        coast = c.createCoast(scene, road, { uNoise: { value: coastNoise }, uTime: { value: 0 }, uCloudShade: { value: 0 }, uWet: { value: wet ? 1 : 0 }, uCoast: { value: 1 } }, sun.altitudeDeg < 1);
      }).catch((e) => console.error(e));
    }
    // London's buildings, bridges and river (also fetched only when needed).
    let london: ReturnType<typeof import('./world/ultra/london')['createLondon']> | null = null, river: ReturnType<typeof import('./world/ultra/water')['createThames']> | null = null;
    if (road.thames) void Promise.all([import('./world/ultra/london'), import('./world/ultra/textures'), import('./world/ultra/water'), import('./world/ultra/city').then((c) => c.loadCity())]).then(([l, t, w, city]) => {
      if (stop) return;
      coastNoise = t.noiseTexture(); const shared = { uNoise: { value: coastNoise }, uTime: { value: 0 }, uCloudShade: { value: 0 }, uWet: { value: wet ? 1 : 0 }, uCoast: { value: 0 } };
      scene.environment = lights.env; scene.environmentIntensity = 0.35; flow = shared.uTime;
      river = w.createThames(scene, shared); london = l.createLondon(scene, city, shared, sun.altitudeDeg < 1); scene.add(l.simpleTrees(city));
    }).catch((e) => { console.error(e); onFail("London couldn't be loaded. Check your connection, then pick the route again."); });
    let flow: { value: number } | null = null;
    const boards = kmBoards(road, route.lengthM); if (!road.thames) scene.add(boards);
    const props3 = skyProps(grey ? 1 : 0.25); scene.add(props3.clouds, props3.peaks);
    props3.clouds.visible = props3.peaks.visible = weather !== 'fog'; if (route.world) props3.peaks.visible = false;
    const drops = wet ? rain(high ? 5000 : 2500) : null; if (drops) scene.add(drops.lines);

    // Route distance → position on the road.
    const place = (d: number) => roadPlace(road, d);

    const people = createAthletes(scene, kind, lights.env, undefined, road.thames ? laneRoom : undefined);
    if (high) people.me.root.traverse((o) => { o.castShadow = true; });
    const p0 = place(live.current.distance)!; rebuild(p0.pos.x, p0.pos.z);

    let raf = 0, last = performance.now();
    const frame = (now: number) => {
      if (stop) return;
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const L = live.current;
      const r = people.update(dt, now, L, route.lengthM, place);
      if (r.place) {
        const p = r.place.pos;
        rebuild(p.x, p.z);
        chaseCamera(cam, p, r.yaw, L.mode, L.gradePct, dt);
        const ldir = lights.light.position.clone().sub(lights.light.target.position).normalize();
        lights.light.target.position.copy(p); lights.light.position.copy(p).addScaledVector(ldir, 150);
        sky.dome.position.copy(cam.position);
        props3.clouds.position.set(cam.position.x, 0, cam.position.z); props3.clouds.rotation.y += dt * 0.002;
        props3.peaks.position.set(cam.position.x, p.y, cam.position.z);
        drops?.step(dt, cam.position);
        clock += dt; coast?.update(cam.position, clock); london?.update(cam.position, clock); if (flow) flow.value = clock;
      }
      renderer.render(scene, cam); labels.render(scene, cam);
    };
    raf = requestAnimationFrame(frame);
    const ro = new ResizeObserver(() => { renderer.setSize(box.clientWidth, box.clientHeight); labels.setSize(box.clientWidth, box.clientHeight); cam.aspect = box.clientWidth / box.clientHeight; cam.updateProjectionMatrix(); });
    ro.observe(box);
    return () => {
      stop = true; cancelAnimationFrame(raf); ro.disconnect(); people.dispose(); coast?.dispose(); london?.dispose(); river?.dispose(); coastNoise?.dispose();
      scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); });
      roadTex.dispose(); renderer.dispose(); renderer.domElement.remove(); labels.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, kind, time, quality, weather]);

  return <div ref={el} className="flyover world" />;
}
