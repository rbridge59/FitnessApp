// The road surface and what stands beside it, for the Ultra game world.
import * as THREE from 'three';
import { buildRoadMesh, fbm, heightAt, rand, type Road } from '../terrain';
import { river, zoneAt } from '../../../sim/coast';
import { patch, type Shared } from './glsl';
import { asphalt } from './textures';

export function createRoad(scene: THREE.Scene, road: Road, shared: Shared) {
  const tex = asphalt(), made: { dispose(): void }[] = [tex.map, tex.normalMap];
  const mat = patch(new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.9 }), shared, {
    key: 'road',
    fragment: {
      color_fragment: `#include <color_fragment>
        { float big = texture2D(uNoise, vW.xz / 47.0).g, mid = texture2D(uNoise, vW.xz / 8.0).g; diffuseColor.rgb *= (0.78 + 0.32 * big + 0.16 * mid) * (1.0 - 0.45 * uWet);
          float edge = smoothstep(0.030, 0.0, min(vMapUv.x, 1.0 - vMapUv.x) - 0.022 * mid); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.17, 0.12), edge * 0.7); }`,
      // Rain leaves puddles that mirror the sky.
      roughnessmap_fragment: 'float puddle = uWet * smoothstep(0.50, 0.60, texture2D(uNoise, vW.xz / 13.0).g); float roughnessFactor = mix(mix(roughness, 0.42, uWet), 0.04, puddle);',
      normal_fragment_maps: 'vec3 flatN = normal;\n#include <normal_fragment_maps>\nnormal = normalize(mix(normal, flatN, puddle));',
    },
  });
  const m = new THREE.Mesh(buildRoadMesh(road), mat); m.receiveShadow = true; m.frustumCulled = false; scene.add(m); made.push(mat);

  // Gravel shoulders that slope from the tarmac down into the grass.
  const pos: number[] = [], idx: number[] = [], prof = [[3.42, 0.03], [3.75, 0.0], [4.7, -0.42]];
  for (let i = 0; i < road.n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(road.n - 1, i + 1), dx = road.xs[b] - road.xs[a], dz = road.zs[b] - road.zs[a], l = Math.hypot(dx, dz) || 1, base = i * 6;
    for (const s of [1, -1]) for (const [o, y] of prof) pos.push(road.xs[i] - (dz / l) * o * s, road.ys[i] + y, road.zs[i] + (dx / l) * o * s);
    if (i < road.n - 1) for (let k = 0; k < 2; k++) { const p = base + k, q = base + 3 + k; idx.push(p, p + 6, p + 1, p + 1, p + 6, p + 7, q, q + 1, q + 6, q + 1, q + 7, q + 6); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const gravel = patch(new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }), shared, { key: 'gravel', fragment: { color_fragment: '{ float n = texture2D(uNoise, vW.xz / 2.1).g, a = texture2D(uNoise, vW.xz / 1.7).a, b = texture2D(uNoise, vW.xz / 21.0).g; diffuseColor.rgb = mix(vec3(0.27, 0.23, 0.16), vec3(0.13, 0.19, 0.045), smoothstep(0.42, 0.6, b + (n - 0.5) * 0.5)) * (0.62 + 0.4 * n + 0.35 * a) * (1.0 - 0.35 * uWet); }' } });
  const sh = new THREE.Mesh(g, gravel); sh.receiveShadow = true; sh.frustumCulled = false; scene.add(sh); made.push(gravel);

  made.push(...furniture(scene, road, shared));
  return { dispose() { for (const x of made) x.dispose(); } };
}

/** Marker posts, wooden fences, and dry stone walls and lamps on the coast. */
function furniture(scene: THREE.Scene, road: Road, shared: Shared) {
  const posts: THREE.Matrix4[] = [], stakes: THREE.Matrix4[] = [], rails: THREE.Matrix4[] = [], walls: THREE.Matrix4[] = [];
  const up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion();
  const spot = (i: number, off: number) => { const a = Math.max(0, i - 1), b = Math.min(road.n - 1, i + 1), dx = road.xs[b] - road.xs[a], dz = road.zs[b] - road.zs[a], l = Math.hypot(dx, dz) || 1; return new THREE.Vector3(road.xs[i] - (dz / l) * off, road.ys[i], road.zs[i] + (dx / l) * off); };
  const ground = (p: THREE.Vector3) => { p.y = heightAt(road, p.x, p.z).h; return p; };
  const between = (a: THREE.Vector3, b: THREE.Vector3, y: number) => { const d = b.clone().sub(a), l = d.length(); return new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5).add(new THREE.Vector3(0, y, 0)), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize()), new THREE.Vector3(l + 0.04, 1, 1)); };
  const limit = Math.min(road.n - 2, 12000);
  for (let i = 4; i < limit; i++) for (const s of [-1, 1]) {
    const zone = road.coast ? zoneAt(i * road.step) : null;
    if (road.coast && river(road.xs[i], road.zs[i]).dist < 34) continue;
    const town = zone === 'village' || zone === 'beach';
    if (i % 13 === 0 && !town) { const p = ground(spot(i, s * 4.7)); q.setFromAxisAngle(up, Math.atan2(road.xs[i + 1] - road.xs[i], road.zs[i + 1] - road.zs[i])); posts.push(new THREE.Matrix4().compose(p, q, one)); }
    if (town) continue;
    const n = fbm(i / 60 + s * 40, s * 9 + 3, 2);
    const wall = zone === 'farmland' ? n > 0.40 : zone === 'river' ? n > 0.52 : zone === null ? n > 0.66 : false;
    const fence = !wall && (zone === 'cliffs' ? s > 0 : zone === 'downs' ? n > 0.5 : zone === 'woods' ? n > 0.62 : n < 0.36);
    if (wall) walls.push(between(ground(spot(i, s * 7.2)), ground(spot(i + 1, s * 7.2)), 0));
    if (fence && i % 1 === 0) { const a = ground(spot(i, s * 7)), b = ground(spot(i + 1, s * 7)); if (a.distanceTo(b) < 7) { stakes.push(new THREE.Matrix4().compose(a, q.setFromAxisAngle(up, rand(i, 2) * 0.3), one)); rails.push(between(a, b, 0.55), between(a, b, 0.98)); } }
  }
  const out: { dispose(): void }[] = [];
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
    out.push(geo, mat);
    // Split into stretches so whatever is behind you is skipped.
    for (let k = 0; k < list.length; k += 160) { const part = list.slice(k, k + 160), im = new THREE.InstancedMesh(geo, mat, part.length); part.forEach((x, i) => im.setMatrixAt(i, x)); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); }
  };
  const wood = () => patch(new THREE.MeshStandardMaterial({ color: 0x8a7a66, roughness: 0.95 }), shared, { key: 'wood', fragment: { color_fragment: '#include <color_fragment>\n{ float n = texture2D(uNoise, vec2((vW.x + vW.z) / 2.4, vW.y * 1.1)).g; diffuseColor.rgb *= 0.5 + n; }' } });
  const post = new THREE.BoxGeometry(0.11, 1.0, 0.05); post.translate(0, 0.5, 0);
  put(post, patch(new THREE.MeshStandardMaterial({ color: 0xf0f0ea, roughness: 0.6 }), shared, { key: 'marker', vertexHead: 'varying float vY;', vertex: { begin_vertex: '#include <begin_vertex>\nvY = position.y;' }, fragmentHead: 'varying float vY;', fragment: { color_fragment: 'if (vY > 0.72 && vY < 0.88) diffuseColor.rgb = vec3(0.55, 0.03, 0.02); else if (vY > 0.66 && vY < 0.94) diffuseColor.rgb = vec3(0.03);' } }), posts);
  const stake = new THREE.CylinderGeometry(0.06, 0.07, 1.6, 7); stake.translate(0, 0.45, 0); put(stake, wood(), stakes);
  put(new THREE.BoxGeometry(1, 0.11, 0.045), wood(), rails);
  const w = new THREE.BoxGeometry(1, 1.35, 0.5, 4, 5, 2), wp = w.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < wp.count; i++) { const y = wp.getY(i); wp.setY(i, y + 0.32 + (y > 0.6 ? (rand(wp.getX(i) * 9 + 1, 4) - 0.5) * 0.12 * (Math.abs(wp.getX(i)) > 0.49 ? 0 : 1) : 0)); wp.setZ(i, wp.getZ(i) * (1 - y * 0.22)); }
  w.computeVertexNormals();
  put(w, stoneMaterial(shared), walls);
  return out;
}

/** Rough stone laid in courses, worked out from the position in the world. */
export function stoneMaterial(shared: Shared, tint = 0xffffff) {
  return patch(new THREE.MeshStandardMaterial({ color: tint, roughness: 0.95 }), shared, {
    key: 'stone', vertexHead: 'varying vec3 vNo;', vertex: { begin_vertex: '#include <begin_vertex>\nvNo = normal;' },
    fragmentHead: `varying vec3 vNo;
      vec3 stoneAt(vec2 p, out float gap) { p.y += (texture2D(uNoise, p / 5.0).r - 0.5) * 0.10; float row = floor(p.y / 0.19); p.x += fract(sin(row * 91.7) * 437.5) * 0.5; float wd = 0.30 + 0.16 * fract(sin(row * 17.3) * 917.1);
        vec2 id = vec2(floor(p.x / wd), row), f = vec2(fract(p.x / wd) * wd, fract(p.y / 0.19) * 0.19); float e = min(min(f.x, wd - f.x), min(f.y, 0.19 - f.y)); gap = smoothstep(0.004, 0.024, e);
        float h = fract(sin(dot(id, vec2(12.9, 78.2))) * 43758.5); return mix(vec3(0.22, 0.205, 0.18), vec3(0.42, 0.385, 0.32), h); }`,
    fragment: { color_fragment: `#include <color_fragment>
      { float gap; vec2 p = vec2(abs(vNo.y) > 0.8 ? vW.x : vW.x * 0.72 + vW.z * 0.72, abs(vNo.y) > 0.8 ? vW.z : vW.y); vec3 s = stoneAt(p, gap); float n = texture2D(uNoise, p / 1.3).g, moss = texture2D(uNoise, vW.xz / 6.0 + vW.y * 0.1).b;
        float away = smoothstep(130.0, 30.0, length(vViewPosition));
        diffuseColor.rgb *= mix(vec3(0.31, 0.29, 0.25), s, 0.4 + 0.6 * away) * (0.7 + 0.6 * n) * mix(1.0, 0.35 + 0.65 * gap, away); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.19, 0.07), smoothstep(0.52, 0.7, moss) * 0.55); }` },
  });
}
