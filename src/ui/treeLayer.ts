// 3D trees in woods and parks near the rider, drawn as instanced meshes (cheap to draw thousands).
import * as THREE from 'three';
import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MlMap } from 'maplibre-gl';

type Ring = number[][];
function inRing(x: number, y: number, ring: Ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inPoly = (x: number, y: number, rings: Ring[]) => inRing(x, y, rings[0]) && !rings.slice(1).some((h) => inRing(x, y, h));
// Repeatable pseudo-random numbers from a position, so trees don't jump about when rebuilt.
const hash = (a: number, b: number) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };

export function createTreeLayer(maxTrees: number): CustomLayerInterface & { refresh(lng: number, lat: number): void; setSun(dir: THREE.Vector3, color: string, intensity: number, ambient: number): void } {
  let map: MlMap, renderer: THREE.WebGLRenderer;
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  const hemi = new THREE.HemisphereLight(0xe6f2ff, 0x4a5a30, 1.5); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e0, 1.8); sun.position.set(0.5, 1, 0.3); scene.add(sun);
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.2, 1, 6); trunkGeo.translate(0, 0.5, 0);
  const broadGeo = new THREE.IcosahedronGeometry(1, 1); broadGeo.translate(0, 1, 0);
  const pineGeo = new THREE.ConeGeometry(1, 2.4, 8); pineGeo.translate(0, 1.2, 0);
  const trunkM = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.9 });
  const leafM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true });
  const pineM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkM, maxTrees), broad = new THREE.InstancedMesh(broadGeo, leafM, maxTrees), pines = new THREE.InstancedMesh(pineGeo, pineM, maxTrees);
  for (const m of [trunks, broad, pines]) { m.count = 0; m.frustumCulled = false; scene.add(m); }
  let origin: maplibregl.MercatorCoordinate | null = null;
  let lastBuild: [number, number] | null = null;
  const tmp = new THREE.Object3D(), col = new THREE.Color();

  function build(lng: number, lat: number) {
    if (!map.isStyleLoaded()) return;
    const woods = map.querySourceFeatures('osm', { sourceLayer: 'landcover', filter: ['==', ['get', 'class'], 'wood'] });
    const parks = map.querySourceFeatures('osm', { sourceLayer: 'park' });
    const mLat = 111320, mLon = 111320 * Math.cos((lat * Math.PI) / 180);
    const R = 380, spacing = 7; // metres
    const polys: Ring[][] = [];
    const isPark = new Set<Ring[]>(); // parks get scattered trees, woods are dense
    for (const [list, park] of [[woods, false], [parks, true]] as const) for (const f of list) {
      const g = f.geometry;
      const add = (p: Ring[]) => { polys.push(p); if (park) isPark.add(p); };
      if (g.type === 'Polygon') add(g.coordinates as Ring[]);
      else if (g.type === 'MultiPolygon') for (const p of g.coordinates) add(p as Ring[]);
    }
    origin = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
    let nT = 0, nB = 0, nP = 0;
    outer: for (let gx = -R; gx <= R; gx += spacing) {
      for (let gy = -R; gy <= R; gy += spacing) {
        if (gx * gx + gy * gy > R * R) continue;
        // Jitter a fixed world grid so trees stay put between rebuilds.
        const wx = Math.round((lng * mLon + gx) / spacing), wy = Math.round((lat * mLat + gy) / spacing);
        const jx = (wx + hash(wx, wy) - 0.5) * spacing, jy = (wy + hash(wy, wx) - 0.5) * spacing;
        const tlng = jx / mLon, tlat = jy / mLat;
        const poly = polys.find((p) => inPoly(tlng, tlat, p));
        if (!poly) continue;
        if (isPark.has(poly) && hash(wx * 3, wy) > 0.35) continue;
        const elev = map.queryTerrainElevation([tlng, tlat]) ?? 0;
        const r = hash(wx * 7, wy * 3), h = 6 + r * 9, conifer = hash(wx, wy * 5) > 0.7;
        const x = (tlng - lng) * mLon, z = -(tlat - lat) * mLat;
        tmp.position.set(x, elev, z); tmp.rotation.set(0, r * 6.28, 0);
        tmp.scale.set(1, h * 0.35, 1); tmp.updateMatrix(); trunks.setMatrixAt(nT++, tmp.matrix);
        tmp.position.y = elev + h * 0.3;
        if (conifer) { tmp.scale.set(h * 0.2, h * 0.32, h * 0.2); tmp.updateMatrix(); pines.setMatrixAt(nP, tmp.matrix); pines.setColorAt(nP++, col.setHSL(0.33 + r * 0.05, 0.45, 0.22 + r * 0.06)); }
        else { tmp.scale.set(h * 0.32, h * 0.3, h * 0.32); tmp.updateMatrix(); broad.setMatrixAt(nB, tmp.matrix); broad.setColorAt(nB++, col.setHSL(0.24 + r * 0.08, 0.5, 0.3 + r * 0.1)); }
        if (nT >= maxTrees) break outer;
      }
    }
    trunks.count = nT; broad.count = nB; pines.count = nP;
    for (const m of [trunks, broad, pines]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    lastBuild = [lng, lat];
  }

  return {
    id: 'trees-3d', type: 'custom', renderingMode: '3d',
    onAdd(m, gl) { map = m; renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true }); renderer.autoClear = false; },
    setSun(dir, color, intensity, ambient) { sun.position.copy(dir); sun.color.set(color); sun.intensity = intensity * 0.8; hemi.intensity = ambient; },
    refresh(lng, lat) {
      if (!map) return;
      const far = !lastBuild || Math.hypot((lng - lastBuild[0]) * 111320 * Math.cos((lat * Math.PI) / 180), (lat - lastBuild[1]) * 111320) > 120;
      if (far) build(lng, lat);
    },
    render(_gl, o: CustomRenderMethodInput) {
      if (!origin || trunks.count === 0) return;
      const s = origin.meterInMercatorCoordinateUnits();
      const model = new THREE.Matrix4().makeTranslation(origin.x, origin.y, origin.z).scale(new THREE.Vector3(s, -s, s)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      camera.projectionMatrix = new THREE.Matrix4().fromArray(o.defaultProjectionData.mainMatrix as unknown as number[]).multiply(model);
      renderer.resetState(); renderer.render(scene, camera);
    },
  };
}
