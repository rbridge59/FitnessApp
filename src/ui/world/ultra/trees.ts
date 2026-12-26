// Trees, bushes and rocks for the Ultra game world. Full detail close to you, lighter versions further out,
// streamed in as you ride.
import * as THREE from 'three';
import { fbm, heightAt, rand, woodAt, type Road } from '../terrain';
import { patch, type Shared } from './glsl';
import { leafAtlas, rng } from './textures';

/** Collects quads and trunk pieces into one geometry. */
class Builder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; leaf: number[] = []; idx: number[] = [];
  /** A leafy card. `n` is the direction the light treats it as facing (outwards from the crown). */
  card(c: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, n: THREE.Vector3, shade: number) {
    const k = this.pos.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      this.pos.push(c.x + right.x * a + up.x * b, c.y + right.y * a + up.y * b, c.z + right.z * a + up.z * b);
      this.nor.push(n.x, n.y, n.z); this.uv.push(a > 0 ? 0.497 : 0.003, b > 0 ? 0.005 : 0.995); this.col.push(shade, shade, shade); this.leaf.push(1);
    }
    this.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sides: number) {
    const k = this.pos.length / 3, d = b.clone().sub(a).normalize(), u = new THREE.Vector3(1, 0, 0).cross(d).normalize(), v = d.clone().cross(u);
    for (let e = 0; e < 2; e++) for (let i = 0; i <= sides; i++) {
      const t = (i / sides) * 6.283, n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t)), p = (e ? b : a).clone().addScaledVector(n, e ? r1 : r0);
      this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(0.52 + (i / sides) * 0.46, e); this.col.push(0.5, 0.5, 0.5); this.leaf.push(0);
    }
    for (let i = 0; i < sides; i++) { const p = k + i, q = p + sides + 1; this.idx.push(p, p + 1, q, p + 1, q + 1, q); }
  }
  build() {
    const g = new THREE.BufferGeometry(), f = (n: string, a: number[], s: number) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    f('position', this.pos, 3); f('normal', this.nor, 3); f('uv', this.uv, 2); f('color', this.col, 3); f('aLeaf', this.leaf, 1); g.setIndex(this.idx);
    return g;
  }
}
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** A broadleaf crown made of a few overlapping balls of leaves. */
function broadleaf(seed: number, height: number, width: number, cards: number, cardSize: number, trunk: boolean, sides: number) {
  const r = rng(seed), b = new Builder(), mid = V(0, height * 0.62, 0);
  const blobs = Array.from({ length: 7 }, (_, i) => { const a = (i / 6) * 6.283 + r(); return i === 6 ? { c: V(0, height * 0.79, 0), s: width * 0.62 } : { c: V(Math.cos(a) * width * 0.52, height * (0.46 + r() * 0.24), Math.sin(a) * width * 0.52), s: width * (0.46 + r() * 0.16) }; });
  if (trunk) {
    b.limb(V(0, -0.5, 0), V(0, height * 0.5, 0), height * 0.034, height * 0.02, sides);
    if (sides > 4) for (const q of blobs.slice(0, 5)) b.limb(V(0, height * (0.24 + r() * 0.14), 0), q.c, height * 0.013, height * 0.005, 4);
  }
  for (let i = 0; i < cards; i++) {
    const q = blobs[i % blobs.length], dir = V(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), p = q.c.clone().addScaledVector(dir, q.s * (0.62 + r() * 0.38));
    p.y = Math.max(p.y, height * 0.2);
    const n = p.clone().sub(mid); n.y *= 1.1; const depth = Math.min(1, n.length() / (width * 1.05)); n.normalize().lerp(dir, 0.45).add(V(0, 0.25, 0)).normalize();
    const face = dir.clone().lerp(V(r() - 0.5, r() - 0.5, r() - 0.5), 0.6).normalize(), right = V(0, 1, 0).cross(face).normalize(), up = face.clone().cross(right);
    const spin = r() * 6.283, s = cardSize * (0.75 + r() * 0.5), rr = right.clone().multiplyScalar(Math.cos(spin)).addScaledVector(up, Math.sin(spin)), uu = up.clone().multiplyScalar(Math.cos(spin)).addScaledVector(right, -Math.sin(spin));
    b.card(p, rr.multiplyScalar(s), uu.multiplyScalar(s), n, (0.32 + 0.68 * depth) * (0.62 + 0.38 * Math.min(1, p.y / (height * 0.7))));
  }
  return b.build();
}

/** A conifer: rings of drooping branches. */
function conifer(seed: number, height: number, width: number, rings: number, per: number, sides: number) {
  const r = rng(seed), b = new Builder();
  b.limb(V(0, -0.5, 0), V(0, height * 0.95, 0), height * 0.018, 0.03, sides);
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1), y = height * (0.14 + 0.82 * t), len = width * (1 - t * 0.9) * (0.9 + r() * 0.2), n = Math.max(3, Math.round(per * (1 - t * 0.45)));
    for (let j = 0; j < n; j++) {
      const a = (j / n) * 6.283 + i * 1.7 + r() * 0.5, out = V(Math.cos(a), 0, Math.sin(a)), side = V(-out.z, 0, out.x), droop = 0.5 - t * 0.75 + r() * 0.15;
      const along = out.clone().add(V(0, -droop, 0)).normalize(), half = len / 2;
      b.card(V(0, y, 0).addScaledVector(along, half), side.multiplyScalar(half * 0.92).addScaledVector(V(0, 1, 0), (r() - 0.5) * half * 0.9), along.clone().multiplyScalar(half), out.clone().add(V(0, 0.75, 0)).normalize(), 0.55 + 0.45 * t);
    }
  }
  b.card(V(0, height * 0.97, 0), V(width * 0.12, 0, 0), V(0, height * 0.05, 0), V(0, 1, 0), 1);
  return b.build();
}

function boulder() {
  const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position as THREE.BufferAttribute, v = V();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 0.72 + 0.5 * fbm(v.x * 1.4 + v.y * 2 + 9, v.z * 1.4 - v.y + 9, 3); p.setXYZ(i, v.x * k, v.y * k, v.z * k); }
  g.computeVertexNormals(); return g;
}

type Kind = 'oak' | 'birch' | 'pine' | 'bush' | 'rock';
const KINDS: Kind[] = ['oak', 'birch', 'pine', 'bush', 'rock'];
const TINT: Record<Kind, number[]> = {
  oak: [0x5d8a2c, 0x6f9a35, 0x4f7d2b, 0x7fa23a, 0xb07a2c], birch: [0x86ab42, 0x97b650, 0x779f3d, 0xc29a35],
  pine: [0x3d6b3c, 0x47764a, 0x355f3a], bush: [0x4f7a2b, 0x628d38, 0x748f3c], rock: [0x9b958b, 0x8a857c, 0xaaa398],
};
const CELL = 8.5, CHUNK = CELL * 28, REACH = 1700, NEAR_R = 150;
interface Item { m: THREE.Matrix4; c: THREE.Color; x: number; z: number }
interface Chunk { gx: number; gz: number; items: Record<Kind, Item[]>; meshes: THREE.InstancedMesh[] }

/** Trees that stand at known spots, all on ground of the same height. */
export interface Planted { spots: { x: number; z: number }[]; y: number }

/** Woods and lone trees made up to suit the landscape, or only those in `planted`. */
export function createTrees(scene: THREE.Scene, road: Road, clear: number, shared: Shared, planted?: Planted) {
  const byChunk = new Map<string, { x: number; z: number }[]>();
  for (const s of planted?.spots ?? []) { const k = `${Math.floor(s.x / CHUNK)},${Math.floor(s.z / CHUNK)}`, a = byChunk.get(k); if (a) a.push(s); else byChunk.set(k, [s]); }
  const lod = { value: new THREE.Vector3(1e9, 1e9, NEAR_R) };
  const maps = { broad: leafAtlas('broad'), pine: leafAtlas('pine') };
  const leafy = (map: THREE.Texture, far: boolean) => patch(new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), shared, {
    key: `tree-${far}`, uniforms: { uLod: lod },
    vertexHead: 'attribute float aLeaf; varying float vLeaf; uniform vec3 uLod;',
    vertex: {
      color_vertex: '#include <color_vertex>\nvLeaf = aLeaf;\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb = color * mix(vec3(1.0), instanceColor * 2.1, aLeaf);\n#endif',
      // Each tree is drawn by exactly one of the two versions, depending on how far off it is.
      begin_vertex: `#include <begin_vertex>
        #ifdef USE_INSTANCING
        { vec2 ip = instanceMatrix[3].xz; float d = distance(ip, uLod.xy); if (${far ? 'd < uLod.z' : 'd >= uLod.z'}) transformed *= 0.0;
          transformed.xz += vec2(0.011, 0.007) * sin(uTime * 1.4 + ip.x * 0.31 + position.y * 0.6) * max(position.y - 1.5, 0.0) * (0.4 + aLeaf); }
        #endif`,
    },
    fragmentHead: 'varying float vLeaf;',
    fragment: {
      // Keep leaves from thinning out in the distance as the texture shrinks.
      map_fragment: '#include <map_fragment>\n{ vec2 tx = vMapUv * vec2(1024.0, 512.0); vec2 a = dFdx(tx), b = dFdy(tx); diffuseColor.a *= 1.0 + max(0.0, 0.5 * log2(max(dot(a, a), dot(b, b)))) * 0.28; }',
      normal_fragment_begin: 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;',
      lights_fragment_end: `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        reflectedLight.directDiffuse += vLeaf * diffuseColor.rgb * vec3(1.0, 1.05, 0.55) * directionalLights[0].color * 0.05 * pow(saturate(dot(normalize(vViewPosition), -directionalLights[0].direction)), 3.0);
        #endif`,
    },
  });
  const mats = { broadN: leafy(maps.broad, false), broadF: leafy(maps.broad, true), pineN: leafy(maps.pine, false), pineF: leafy(maps.pine, true) };
  const rockM = patch(new THREE.MeshStandardMaterial({ roughness: 0.95 }), shared, { key: 'rock', fragment: { color_fragment: '#include <color_fragment>\n{ float n = texture2D(uNoise, vW.xz / 2.2 + vW.y * 0.4).g; diffuseColor.rgb *= 0.55 + 0.9 * n; }' } });
  const near: Record<Kind, [THREE.BufferGeometry, THREE.Material]> = {
    oak: [broadleaf(1, 9.5, 3.7, 330, 0.72, true, 9), mats.broadN], birch: [broadleaf(2, 11.5, 2.3, 250, 0.62, true, 8), mats.broadN],
    pine: [conifer(3, 14, 3.3, 26, 11, 8), mats.pineN], bush: [broadleaf(4, 1.7, 1.15, 70, 0.4, false, 4), mats.broadN], rock: [boulder(), rockM],
  };
  const far: Partial<Record<Kind, [THREE.BufferGeometry, THREE.Material]>> = {
    oak: [broadleaf(1, 9.5, 3.7, 44, 1.75, true, 3), mats.broadF], birch: [broadleaf(2, 11.5, 2.3, 34, 1.45, true, 3), mats.broadF], pine: [conifer(3, 14, 3.3, 12, 6, 3), mats.pineF],
  };
  const CAP: Record<Kind, number> = { oak: 1100, birch: 900, pine: 1400, bush: 900, rock: 500 };
  const nearMesh = {} as Record<Kind, THREE.InstancedMesh>;
  for (const k of KINDS) {
    const im = new THREE.InstancedMesh(near[k][0], near[k][1], CAP[k]); im.count = 0; im.frustumCulled = false; im.castShadow = im.receiveShadow = true;
    im.setColorAt(0, new THREE.Color()); nearMesh[k] = im; scene.add(im);
  }

  const chunks = new Map<string, Chunk>(), up = V(0, 1, 0), q = new THREE.Quaternion();
  const make = (cgx: number, cgz: number): Chunk => {
    const items = Object.fromEntries(KINDS.map((k) => [k, [] as Item[]])) as Record<Kind, Item[]>;
    for (const { x, z } of byChunk.get(`${cgx},${cgz}`) ?? []) {
      // London plane trees: tall, with a broad crown.
      const s = 1.05 + rand(x, z) * 0.55, c = new THREE.Color(TINT.oak[Math.floor(rand(z, x) * 4)]).multiplyScalar(0.8 + rand(x + 3, z) * 0.3);
      q.setFromAxisAngle(up, rand(x + 9, z) * 6.283); items.oak.push({ m: new THREE.Matrix4().compose(V(x, planted!.y - 0.1, z), q, V(s, s * 1.12, s)), c, x, z });
    }
    if (!planted) for (let i = 0; i < 28; i++) for (let j = 0; j < 28; j++) {
      const gx = cgx * 28 + i, gz = cgz * 28 + j, x = (gx + rand(gx, gz)) * CELL, z = (gz + rand(gz, gx + 7)) * CELL;
      const forest = woodAt(road, x, z), roll = rand(gx * 3 + 1, gz * 5 + 2);
      const wood = forest > 0.5 ? 0.92 : forest > 0.42 ? 0.3 : road.coast ? 0.016 : 0.035;
      if (roll > wood + 0.05) continue;
      const t = heightAt(road, x, z), rel = t.h - t.road;
      if (t.dist < clear || rel > 85 || (road.coast && (t.h < 4.2 || forest < 0.02))) continue;
      let k: Kind = roll > wood ? 'bush' : rel > 48 || rand(gx, gz * 2) < (road.coast ? 0 : 0.03) ? 'rock' : fbm(x / 500, z / 500) + rel / 120 > 0.55 ? 'pine' : rand(gx + 5, gz) < 0.68 ? 'oak' : 'birch';
      if (k !== 'bush' && k !== 'rock' && t.dist < clear + 3) k = 'bush';
      const s = (k === 'rock' ? 0.5 + rand(gz, gx) * 1.3 : 0.7 + rand(gz, gx) * 0.65), tall = 0.88 + rand(gx, gz + 1) * 0.3;
      q.setFromAxisAngle(up, rand(gx + 9, gz) * 6.283);
      const pal = TINT[k], c = new THREE.Color(pal[Math.floor(rand(gx * 2, gz + 3) ** 1.5 * pal.length)]); c.multiplyScalar(0.85 + rand(gx, gz + 11) * 0.3);
      items[k].push({ m: new THREE.Matrix4().compose(V(x, t.h - (k === 'rock' ? 0.15 : 0.1), z), q, V(s, s * tall, s)), c, x, z });
    }
    const meshes: THREE.InstancedMesh[] = [];
    for (const k of KINDS) { const f = far[k], list = items[k]; if (!f || !list.length) continue; const im = new THREE.InstancedMesh(f[0], f[1], list.length); list.forEach((o, i) => { im.setMatrixAt(i, o.m); im.setColorAt(i, o.c); }); im.computeBoundingSphere(); meshes.push(im); scene.add(im); }
    return { gx: cgx, gz: cgz, items, meshes };
  };
  const drop = (c: Chunk) => { for (const m of c.meshes) { scene.remove(m); m.dispose(); } };
  const away = (gx: number, gz: number, x: number, z: number) => Math.hypot((gx + 0.5) * CHUNK - x, (gz + 0.5) * CHUNK - z);
  let nx = 1e9, nz = 1e9, stale = true;

  // Order in which the squares around you are filled: nearest first.
  const span = Math.ceil(REACH / CHUNK), order: [number, number][] = [];
  for (let a = -span; a <= span; a++) for (let b = -span; b <= span; b++) if (Math.hypot(a, b) * CHUNK < REACH) order.push([a, b]);
  order.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

  return {
    /** Streams trees around (x, z), working until `until`. `within` limits it to squares that close. */
    update(x: number, z: number, until: number, within = REACH) {
      const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
      for (const [a, b] of order) {
        if (performance.now() > until || Math.hypot(a, b) * CHUNK > within) break;
        const key = `${cx + a},${cz + b}`; if (chunks.has(key)) continue;
        const c = make(cx + a, cz + b); chunks.set(key, c); if (away(c.gx, c.gz, x, z) < NEAR_R + CHUNK) stale = true;
      }
      for (const [key, c] of chunks) if (away(c.gx, c.gz, x, z) > REACH + CHUNK * 1.5) { drop(c); chunks.delete(key); }
      if (stale || Math.hypot(x - nx, z - nz) > 12) {
        stale = false; nx = x; nz = z; lod.value.set(x, z, NEAR_R);
        for (const k of KINDS) {
          const im = nearMesh[k]; let n = 0;
          for (const c of chunks.values()) { if (away(c.gx, c.gz, x, z) > NEAR_R + CHUNK) continue; for (const o of c.items[k]) if (n < CAP[k] && (o.x - x) ** 2 + (o.z - z) ** 2 < NEAR_R * NEAR_R) { im.setMatrixAt(n, o.m); im.setColorAt(n++, o.c); } }
          im.count = n; im.instanceMatrix.needsUpdate = true; im.instanceColor!.needsUpdate = true;
        }
      }
    },
    dispose() {
      for (const c of chunks.values()) drop(c);
      for (const k of KINDS) { nearMesh[k].dispose(); near[k][0].dispose(); far[k]?.[0].dispose(); }
      maps.broad.dispose(); maps.pine.dispose(); rockM.dispose(); for (const m of Object.values(mats)) m.dispose();
    },
  };
}
