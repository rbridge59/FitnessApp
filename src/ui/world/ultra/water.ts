// The sea, the river and the rowing river for the Ultra game world.
import * as THREE from 'three';
import { heightAt, type Road } from '../terrain';
import { patch, type Shared } from './glsl';
import { ripples } from './textures';

/** Water that reflects the sky, with moving ripples. `depth` is GLSL giving the water depth in metres. */
function waterMaterial(shared: Shared, normals: THREE.Texture, key: string, o: { head?: string; depth: string; uniforms?: Record<string, { value: unknown }>; vertex?: Record<string, string>; vertexHead?: string; flow: string }) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.07, metalness: 0, transparent: true }), shared, {
    key, uniforms: { uRipple: { value: normals }, ...o.uniforms }, vertexHead: o.vertexHead, vertex: o.vertex,
    fragmentHead: `uniform sampler2D uRipple;\n${o.head ?? ''}`,
    fragment: {
      color_fragment: `float depth = ${o.depth}; float foam = 0.0;
        vec3 deep = vec3(0.004, 0.045, 0.075), shallow = vec3(0.03, 0.20, 0.20);
        diffuseColor.rgb = mix(shallow, deep, smoothstep(0.3, 7.0, depth));
        { // Lines of foam roll in towards the shore.
          float n = texture2D(uNoise, vW.xz / 34.0 + uTime * 0.012).g, n2 = texture2D(uNoise, vW.xz / 7.0 - uTime * 0.03).g;
          float wave = fract(depth * 0.42 + uTime * 0.09 + n * 0.55);
          foam = smoothstep(0.80, 0.97, wave) * smoothstep(3.0, 0.4, depth) * smoothstep(0.34, 0.60, n2 + 0.1);
          foam = max(foam, smoothstep(0.42, 0.02, depth + (n2 - 0.5) * 0.5)) * FOAM; }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.92), foam);
        diffuseColor.a = clamp(mix(0.55, 0.985, smoothstep(0.05, 2.6, depth)) + foam, 0.0, 1.0) * smoothstep(-0.06, 0.06, depth);`,
      roughnessmap_fragment: 'float roughnessFactor = mix(0.07 + 0.22 * smoothstep(60.0, 1600.0, length(vViewPosition)), 0.8, foam);',
      normal_fragment_maps: `{ float dv = length(vViewPosition); vec2 fl = ${o.flow};
          vec3 a = texture2D(uRipple, vW.xz / 5.0 + fl * uTime * 0.05).xyz * 2.0 - 1.0, b = texture2D(uRipple, vW.zx / 13.0 - fl * uTime * 0.021 + 0.4).xyz * 2.0 - 1.0, c2 = texture2D(uRipple, vW.xz / 71.0 + fl.yx * uTime * 0.008).xyz * 2.0 - 1.0;
          vec2 r = a.xy * 0.20 * smoothstep(110.0, 10.0, dv) + b.xy * 0.17 * smoothstep(420.0, 40.0, dv) + c2.xy * 0.10;
          normal = normalize(normal + (viewMatrix * vec4(r.x, 0.0, r.y, 0.0)).xyz); }`,
    },
  });
}

export interface Water { update(cam: THREE.Vector3): void; dispose(): void }

/** Open sea around the coast. It follows you, and knows how deep it is near the shore. */
export function createSea(scene: THREE.Scene, road: Road, shared: Shared): Water {
  // Depth map of the coast: x from -1600 to 4400, z from -500 to 1000.
  const W = 1000, H = 250, box = new THREE.Vector4(-1600, -500, 6000, 1500), d = new Float32Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) d[j * W + i] = -heightAt(road, box.x + ((i + 0.5) / W) * box.z, box.y + ((j + 0.5) / H) * box.w).h;
  const half = Uint16Array.from(d, (v) => THREE.DataUtils.toHalfFloat(v));
  const tex = new THREE.DataTexture(half, W, H, THREE.RedFormat, THREE.HalfFloatType); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  const normals = ripples();
  // Rings of points: dense near you for real waves, sparse out to the horizon.
  const g = new THREE.BufferGeometry(), pos = [0, 0, 0], idx: number[] = [], RINGS = 150, SEG = 160;
  for (let r = 0; r < RINGS; r++) { const R = 1.5 * Math.pow(1.066, r) + r * 0.9; for (let s = 0; s < SEG; s++) { const a = (s / SEG) * Math.PI * 2; pos.push(Math.cos(a) * R, 0, Math.sin(a) * R); } }
  for (let s = 0; s < SEG; s++) idx.push(0, 1 + ((s + 1) % SEG), 1 + s);
  for (let r = 0; r < RINGS - 1; r++) for (let s = 0; s < SEG; s++) { const a = 1 + r * SEG + s, b = 1 + r * SEG + ((s + 1) % SEG); idx.push(a, b, a + SEG, b, b + SEG, a + SEG); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx);
  const depthFn = `uniform sampler2D uDepth; uniform vec4 uBox;
    float depthAt(vec2 p) { vec2 u = (p - uBox.xy) / uBox.zw; if (u.x < 0.0 || u.x > 1.0 || u.y > 1.0) return 13.0; return texture2D(uDepth, vec2(u.x, max(u.y, 0.0))).r; }`;
  const mat = waterMaterial(shared, normals, 'sea', {
    head: `#define FOAM 1.0\n${depthFn}`, vertexHead: depthFn, depth: 'depthAt(vW.xz) + vW.y', flow: 'vec2(0.25, -1.0)',
    uniforms: { uDepth: { value: tex }, uBox: { value: box } },
    vertex: {
      begin_vertex: `#include <begin_vertex>
        { vec2 p = (modelMatrix * vec4(position, 1.0)).xz; float k = smoothstep(0.3, 5.0, depthAt(p)) * smoothstep(900.0, 60.0, length(position.xz));
          transformed.y += k * (0.16 * sin(dot(p, vec2(0.045, -0.13)) + uTime * 0.9) + 0.09 * sin(dot(p, vec2(-0.12, -0.21)) + uTime * 1.35) + 0.05 * sin(dot(p, vec2(0.31, -0.27)) + uTime * 1.9)); }`,
    },
  });
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 2; m.receiveShadow = true; scene.add(m);
  return { update(cam) { m.position.set(Math.round(cam.x / 4) * 4, 0, Math.round(cam.z / 4) * 4); }, dispose() { tex.dispose(); normals.dispose(); mat.dispose(); } };
}

/** A ribbon of water along a path of points (the coast's river, or the river you row on). */
export function createRiver(scene: THREE.Scene, path: { x: number; y: number; z: number }[], width: number, shared: Shared): Water {
  const pos: number[] = [], nor: number[] = [], u: number[] = [], idx: number[] = [], ACROSS = 6;
  path.forEach((p, i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    for (let k = 0; k <= ACROSS; k++) { const t = (k / ACROSS - 0.5) * width; pos.push(p.x - (dz / l) * t, p.y, p.z + (dx / l) * t); nor.push(0, 1, 0); u.push(Math.abs(t) / (width / 2)); if (k < ACROSS && i < path.length - 1) { const q = i * (ACROSS + 1) + k; idx.push(q, q + 1, q + ACROSS + 1, q + 1, q + ACROSS + 2, q + ACROSS + 1); } }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aSide', new THREE.Float32BufferAttribute(u, 1)); g.setIndex(idx);
  const normals = ripples();
  const mat = waterMaterial(shared, normals, 'river', { head: '#define FOAM 0.35\nvarying float vSide;', vertexHead: 'attribute float aSide; varying float vSide;', vertex: { begin_vertex: '#include <begin_vertex>\nvSide = aSide;' }, depth: '3.2 * (1.0 - vSide * vSide) + 0.12', flow: 'vec2(0.4, 0.8)' });
  mat.side = THREE.DoubleSide;
  const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 1; m.receiveShadow = true; scene.add(m);
  return { update() {}, dispose() { normals.dispose(); mat.dispose(); } };
}

/** Rowing: the route itself is the river. */
export const rowingPath = (r: Road) => Array.from({ length: r.n }, (_, i) => ({ x: r.xs[i], y: r.ys[i] + 0.05, z: r.zs[i] }));
