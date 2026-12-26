// Ground for the Ultra game world: three nested squares of ground (fine near you, coarse to the horizon)
// and thousands of grass blades placed by the graphics card.
import * as THREE from 'three';
import { heightAt, woodAt, type Road } from '../terrain';
import { GROUND, patch, type Shared } from './glsl';
import { rng } from './textures';

/** Heights for a square of ground, worked out a little at a time so the picture never stutters. */
export class PatchJob {
  readonly n: number; readonly data: Float32Array; private i = 0;
  readonly road: Road; readonly cx: number; readonly cz: number; readonly size: number;
  constructor(road: Road, cx: number, cz: number, size: number, cells: number) {
    this.road = road; this.cx = cx; this.cz = cz; this.size = size;
    this.n = cells + 1; this.data = new Float32Array(this.n * this.n * 4);
  }
  /** Works until `until` (a performance.now() time). True when finished. */
  step(until: number) {
    const { n, data, size } = this, total = n * n, res = size / (n - 1);
    while (this.i < total) {
      const i = this.i++, x = this.cx - size / 2 + (i % n) * res, z = this.cz - size / 2 + Math.floor(i / n) * res;
      const t = heightAt(this.road, x, z);
      data[i * 4] = t.h; data[i * 4 + 1] = t.dist; data[i * 4 + 2] = t.h - t.road; data[i * 4 + 3] = woodAt(this.road, x, z);
      if ((i & 31) === 31 && performance.now() > until) return this.i >= total;
    }
    return true;
  }
  geometry(drop: number) {
    const { n, data, size } = this, res = size / (n - 1), pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), g3 = new Float32Array(n * n * 3);
    const H = (x: number, y: number) => data[(Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))) * 4];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x, k = i * 3;
      pos[k] = this.cx - size / 2 + x * res; pos[k + 1] = data[i * 4] - drop; pos[k + 2] = this.cz - size / 2 + y * res;
      const dx = (H(x + 1, y) - H(x - 1, y)) / (res * (x === 0 || x === n - 1 ? 1 : 2)), dz = (H(x, y + 1) - H(x, y - 1)) / (res * (y === 0 || y === n - 1 ? 1 : 2)), l = 1 / Math.hypot(dx, 1, dz);
      nor[k] = -dx * l; nor[k + 1] = l; nor[k + 2] = -dz * l;
      g3[k] = data[i * 4 + 1]; g3[k + 1] = data[i * 4 + 2]; g3[k + 2] = data[i * 4 + 3];
    }
    const idx = new Uint32Array((n - 1) * (n - 1) * 6); let j = 0;
    for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const a = y * n + x, b = a + n; idx.set([a, b, a + 1, b, b + 1, a + 1], j); j += 6; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('aGround', new THREE.BufferAttribute(g3, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }
}

// [size in metres, cells across, how far you move before it is rebuilt, how far it is lowered]
const LEVELS = [[800, 200, 110, 0], [3600, 280, 450, 0.4], [22000, 200, 2500, 3]] as const;

export function createGround(scene: THREE.Scene, road: Road, roadHalf: number, shared: Shared) {
  const levels = LEVELS.map(([size, cells, move, drop], i) => {
    const hole = { value: new THREE.Vector4(0, 0, 0, 0) }; // centre x, z, half size of the finer square inside
    const mat = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), shared, {
      key: 'ground', uniforms: { uHole: hole, uHalf: { value: roadHalf } },
      vertexHead: 'attribute vec3 aGround; varying vec3 vG; varying vec3 vNw;',
      vertex: { begin_vertex: '#include <begin_vertex>\nvG = aGround; vNw = normal;' },
      fragmentHead: `varying vec3 vG; varying vec3 vNw; uniform vec4 uHole; uniform float uHalf; ${GROUND}`,
      fragment: {
        color_fragment: 'if (max(abs(vW.x - uHole.x), abs(vW.z - uHole.y)) < uHole.z) discard;\ndiffuseColor.rgb = groundColor(vW.xz, vW.y, vG.x, vG.y, 1.0 - normalize(vNw).y, vG.z, uHalf);',
        normal_fragment_maps: `{ float e = 0.35, far = smoothstep(160.0, 20.0, length(vViewPosition));
          float a = texture2D(uNoise, vW.xz / 9.0).g, bx = texture2D(uNoise, (vW.xz + vec2(e, 0.0)) / 9.0).g, bz = texture2D(uNoise, (vW.xz + vec2(0.0, e)) / 9.0).g;
          normal = normalize(normal + (viewMatrix * vec4(a - bx, 0.0, a - bz, 0.0)).xyz * 1.5 * far); }`,
        roughnessmap_fragment: 'float roughnessFactor = mix(1.0, 0.72, uWet);',
      },
    });
    return { size, cells, move, drop, hole, mat, mesh: null as THREE.Mesh | null, job: null as PatchJob | null, x: 1e9, z: 1e9, index: i };
  });

  // ---------- Grass ----------
  const field = new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  const uField = { value: field as THREE.DataTexture }, uFieldAt = { value: new THREE.Vector4(0, 0, 800, 200) }, uCam = { value: new THREE.Vector3() };
  const grasses = [[26, 52000, 1], [95, 90000, 1.7]].map(([radius, count, scale], ring) => {
    const g = new THREE.InstancedBufferGeometry(), pos: number[] = [], tip: number[] = [], r = rng(50 + ring);
    for (let b = 0; b < 5; b++) {
      const a = r() * 6.283, ox = (r() - 0.5) * 0.28, oz = (r() - 0.5) * 0.28, w = 0.011 + r() * 0.008, h = 0.55 + r() * 0.45, lean = 0.1 + r() * 0.24, c = Math.cos(a), s = Math.sin(a);
      const P = (side: number, t: number) => { const ww = w * (1 - t * 0.35) * side, l = lean * t * t; pos.push(ox + c * ww - s * l, h * t, oz + s * ww + c * l); tip.push(t); };
      P(-1, 0); P(1, 0); P(1, 0.55); P(-1, 0); P(1, 0.55); P(-1, 0.55); P(-1, 0.55); P(1, 0.55); P(0, 1);
    }
    const seed = new Float32Array(count * 4); for (let i = 0; i < seed.length; i++) seed[i] = r();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = count;
    const mat = patch(new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide }), shared, {
      key: 'grass',
      uniforms: { uField, uFieldAt, uCam, uR: { value: new THREE.Vector3(radius, scale, ring ? 20 : 0) }, uHalf: { value: roadHalf } },
      vertexHead: `attribute float aTip; attribute vec4 aSeed; varying vec3 vCol; uniform highp sampler2D uField; uniform vec4 uFieldAt; uniform vec3 uCam; uniform vec3 uR; uniform float uHalf; ${GROUND}
        // Height and road distance here, matching the triangles of the ground exactly.
        vec4 groundAt(vec2 p) {
          vec2 g = clamp((p - uFieldAt.xy) / uFieldAt.z + 0.5, 0.0, 0.9999) * uFieldAt.w; ivec2 i = ivec2(g); vec2 f = fract(g);
          vec4 a = texelFetch(uField, i, 0), b = texelFetch(uField, i + ivec2(0, 1), 0), c = texelFetch(uField, i + ivec2(1, 1), 0), d = texelFetch(uField, i + ivec2(1, 0), 0);
          return f.x + f.y < 1.0 ? a + f.x * (d - a) + f.y * (b - a) : c + (1.0 - f.x) * (b - c) + (1.0 - f.y) * (d - c);
        }`,
      vertex: {
        begin_vertex: `vec2 at = (aSeed.xy - 0.5) * 2.0 * uR.x; at = mod(at - uCam.xz + uR.x, 2.0 * uR.x) - uR.x + uCam.xz;
          vec4 G = groundAt(at); float dC = distance(at, uCam.xz), e = 2.0;
          float slope = 1.0 - 1.0 / length(vec3(groundAt(at + vec2(e, 0.0)).x - G.x, e, groundAt(at + vec2(0.0, e)).x - G.x) / e);
          float patchy = texture2D(uNoise, at / 17.0).g;
          float s = uR.y * (0.17 + 0.30 * aSeed.z * (0.35 + patchy)) * smoothstep(uHalf + 0.9, uHalf + 2.6, G.y + (patchy - 0.5) * 2.0);
          s *= (1.0 - smoothstep(0.12, 0.24, slope)) * (1.0 - smoothstep(60.0, 80.0, G.z)) * (1.0 - 0.55 * smoothstep(0.48, 0.62, G.w));
          if (uCoast > 0.5) s *= smoothstep(2.9, 4.0, G.x);
          s *= (1.0 - smoothstep(uR.x * 0.72, uR.x, dC)) * smoothstep(uR.z - 6.0, uR.z + 0.01, dC);
          float ang = aSeed.w * 6.283, ca = cos(ang), sa = sin(ang);
          vec3 transformed = vec3(ca * position.x - sa * position.z, position.y, sa * position.x + ca * position.z) * vec3(max(s, 0.0) * (uR.z > 0.0 ? 2.2 : 1.6), max(s, 0.0) * 1.35, max(s, 0.0) * (uR.z > 0.0 ? 2.2 : 1.6));
          float gust = texture2D(uNoise, at / 60.0 - uTime * 0.035).r - 0.4;
          transformed.xz += vec2(0.9, 0.5) * (gust * 0.55 + 0.05 * sin(uTime * 3.0 + aSeed.w * 40.0)) * aTip * aTip * s;
          transformed += vec3(at.x, G.x - 0.02, at.y);
          vec3 base = groundColor(at, G.x, G.y, G.z, slope, G.w, uHalf);
          vCol = base * mix(0.62, 1.55, aTip) * (0.8 + 0.4 * aSeed.z);
          float bloom = smoothstep(0.56, 0.7, texture2D(uNoise, at / 75.0 + 0.2).b);
          if (aSeed.w < 0.10 * bloom && aTip > 0.9) vCol = aSeed.z < 0.35 ? vec3(0.95, 0.85, 0.15) : aSeed.z < 0.7 ? vec3(0.9, 0.9, 0.95) : vec3(0.62, 0.16, 0.42);`,
      },
      fragmentHead: 'varying vec3 vCol;',
      fragment: {
        // Blades let low sun shine through them, so evening grass glows instead of going dark.
        lights_fragment_end: `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 1.0, 0.6) * directionalLights[0].color * 0.075 * (1.0 - saturate((vec4(directionalLights[0].direction, 0.0) * viewMatrix).y * 1.6));
          #endif`,
        color_fragment: 'diffuseColor.rgb = vCol;', normal_fragment_begin: 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;' },
    });
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; m.visible = false; scene.add(m);
    return m;
  });

  const finish = (L: (typeof levels)[number], job: PatchJob) => {
    if (L.mesh) { scene.remove(L.mesh); L.mesh.geometry.dispose(); }
    L.mesh = new THREE.Mesh(job.geometry(L.drop), L.mat); L.mesh.receiveShadow = L.index < 2; scene.add(L.mesh);
    const outer = levels[L.index + 1];
    // Leave a small overlap so there is never a gap between the squares.
    if (outer) outer.hole.value.set(job.cx, job.cz, L.size / 2 - (L.size / L.cells) * 3, 0);
    if (L.index === 0) {
      uField.value.dispose();
      const t = new THREE.DataTexture(job.data, job.n, job.n, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true;
      uField.value = t; uFieldAt.value.set(job.cx, job.cz, L.size, L.cells);
      for (const g of grasses) g.visible = true;
    }
  };
  return {
    /** Keeps the ground around (x, z) built. Works until `until`; pass Infinity to finish it all now. */
    update(x: number, z: number, cam: THREE.Vector3, until: number) {
      uCam.value.copy(cam);
      for (const L of levels) {
        if (!L.job && Math.hypot(x - L.x, z - L.z) > L.move) { const s = L.size / L.cells; L.x = Math.round(x / s) * s; L.z = Math.round(z / s) * s; L.job = new PatchJob(road, L.x, L.z, L.size, L.cells); }
        if (L.job) { if (!L.job.step(until)) return; finish(L, L.job); L.job = null; if (performance.now() > until) return; }
      }
    },
    dispose() { uField.value.dispose(); for (const L of levels) L.mat.dispose(); for (const g of grasses) (g.material as THREE.Material).dispose(); },
  };
}
