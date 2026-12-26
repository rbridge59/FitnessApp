// The sea, the river and the rowing river for the Ultra game world.
import * as THREE from 'three';
import { heightAt, type Road } from '../terrain';
import { patch, type Shared } from './glsl';
import { ripples } from './textures';

/** Water that reflects the sky, with moving ripples. `depth` is GLSL giving the water depth in metres. */
function waterMaterial(shared: Shared, normals: THREE.Texture, key: string, o: { head?: string; depth: string; uniforms?: Record<string, { value: unknown }>; vertex?: Record<string, string>; vertexHead?: string; flow: string; chop?: number; deep?: string; shallow?: string; fragment?: Record<string, string> }) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.07, metalness: 0, transparent: true }), shared, {
    key, uniforms: { uRipple: { value: normals }, ...o.uniforms }, vertexHead: o.vertexHead, vertex: o.vertex,
    fragmentHead: `uniform sampler2D uRipple;\n${o.head ?? ''}`,
    fragment: {
      color_fragment: `float depth = ${o.depth}; float foam = 0.0;
        vec3 deep = ${o.deep ?? 'vec3(0.004, 0.045, 0.075)'}, shallow = ${o.shallow ?? 'vec3(0.03, 0.20, 0.20)'};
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
          vec2 r = a.xy * 0.20 * smoothstep(110.0, 10.0, dv) + b.xy * 0.17 * smoothstep(420.0, 40.0, dv) + c2.xy * 0.10;${o.chop ? ' r += (texture2D(uRipple, vW.xz / 1.7 - fl * uTime * 0.09).xy * 2.0 - 1.0) * 0.13 * smoothstep(38.0, 5.0, dv);' : ''}
          normal = normalize(normal + (viewMatrix * vec4(r.x, 0.0, r.y, 0.0)).xyz * ${(o.chop ?? 1).toFixed(2)}); }`,
      ...o.fragment,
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

/**
 * The Thames in London: flat, silty water that mirrors the city. `mirror` draws the scene upside down from below,
 * so it costs a second, smaller picture each frame.
 */
export function createThames(scene: THREE.Scene, shared: Shared, mirror?: { renderer: THREE.WebGLRenderer; cam: THREE.PerspectiveCamera; hide: () => THREE.Object3D[] }): Water {
  const normals = ripples(), target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 }), size = new THREE.Vector2();
  const uMirror = { value: target.texture }, uRes = { value: new THREE.Vector2(1, 1) };
  const mat = waterMaterial(shared, normals, mirror ? 'thames' : 'thames-plain', {
    head: `#define FOAM 0.0\nuniform sampler2D uMirror; uniform vec2 uRes;`, uniforms: { uMirror, uRes }, depth: '9.0', chop: 1.7, flow: 'vec2(0.8, 0.25)', deep: mirror ? 'vec3(0.105, 0.108, 0.072)' : 'vec3(0.10, 0.155, 0.16)', shallow: 'vec3(0.12, 0.11, 0.07)',
    fragment: mirror ? { lights_fragment_end: `#include <lights_fragment_end>
      { vec3 v = normalize(vViewPosition); float away = length(vViewPosition), f = 0.03 + 0.97 * pow(1.0 - clamp(dot(normal, v), 0.0, 1.0), 5.0);
        vec3 tilt = (vec4(normal, 0.0) * viewMatrix).xyz; vec2 uv = gl_FragCoord.xy / uRes + tilt.xz * vec2(0.10, 0.34) * mix(1.0, 0.35, smoothstep(20.0, 400.0, away));
        // Ripples stretch reflections downwards, so take a few samples along that line.
        vec3 c = vec3(0.0); for (int i = 0; i < 5; i++) c += texture2D(uMirror, clamp(uv + vec2(0.0, (float(i) - 2.0) * 0.012), 0.002, 0.998)).rgb;
        reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(1.6)); reflectedLight.indirectSpecular = min(c * 0.2, vec3(6.0)) * clamp(f * 1.15 + 0.02, 0.0, 0.92); }` } : undefined,
  });
  mat.transparent = false;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(12000, 9000).rotateX(-Math.PI / 2), mat); m.position.set(1700, 0, -900); m.renderOrder = 1; m.receiveShadow = true; scene.add(m);

  const eye = new THREE.PerspectiveCamera(), look = new THREE.Vector3(), up = new THREE.Vector3(), plane = new THREE.Plane(), cut = new THREE.Vector4(), q = new THREE.Vector4();
  return {
    update(cam) {
      if (!mirror || cam.y < 0.05) return;
      const { renderer, cam: main } = mirror; renderer.getDrawingBufferSize(size); uRes.value.copy(size);
      const w = Math.max(2, size.x >> 1), h = Math.max(2, size.y >> 1); if (target.width !== w || target.height !== h) target.setSize(w, h);
      // The same view, flipped in the surface of the water.
      main.updateMatrixWorld(); eye.position.set(main.position.x, -main.position.y, main.position.z); main.getWorldDirection(look); look.y *= -1; up.set(0, 1, 0).applyQuaternion(main.quaternion); up.y *= -1;
      eye.up.copy(up).negate(); eye.lookAt(look.add(eye.position)); eye.updateMatrixWorld(); eye.projectionMatrix.copy(main.projectionMatrix);
      // Cut away everything under the water (an oblique near plane).
      plane.setFromNormalAndCoplanarPoint(up.set(0, 1, 0), look.set(0, -0.02, 0)).applyMatrix4(eye.matrixWorldInverse); cut.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const e = eye.projectionMatrix.elements; q.set((Math.sign(cut.x) + e[8]) / e[0], (Math.sign(cut.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); cut.multiplyScalar(2 / cut.dot(q));
      e[2] = cut.x; e[6] = cut.y; e[10] = cut.z + 1; e[14] = cut.w; eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
      const gone = [m, ...mirror.hide()], was = gone.map((o) => o.visible), auto = renderer.shadowMap.autoUpdate; gone.forEach((o) => { o.visible = false; });
      renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(target); renderer.render(scene, eye); renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = auto; gone.forEach((o, i) => { o.visible = was[i]; });
    },
    dispose() { target.dispose(); normals.dispose(); mat.dispose(); },
  };
}

/** Rowing: the route itself is the river. */
export const rowingPath = (r: Road) => Array.from({ length: r.n }, (_, i) => ({ x: r.xs[i], y: r.ys[i] + 0.05, z: r.zs[i] }));
