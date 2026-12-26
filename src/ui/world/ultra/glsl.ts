// Shader pieces shared by everything in the Ultra game world.
import * as THREE from 'three';

/** Uniforms every Ultra material reads; one object, so updating it updates them all. */
export interface Shared {
  uNoise: { value: THREE.Texture };
  uTime: { value: number };
  /** How strongly drifting clouds darken the ground (0 = no moving shadows). */
  uCloudShade: { value: number };
  uWet: { value: number };
  /** 1 on the British coast route: chalk, sand and sea. */
  uCoast: { value: number };
  [name: string]: { value: unknown };
}

const COMMON = /* glsl */`
uniform sampler2D uNoise; uniform float uTime; uniform float uCloudShade; uniform float uWet; uniform float uCoast;
varying vec3 vW;`;

/** Colour of the ground at a spot. The grass blades use the same function, so they blend into it. */
export const GROUND = /* glsl */`
vec3 groundColor(vec2 p, float y, float dist, float rel, float slope, float forest, float roadHalf) {
  float n1 = texture2D(uNoise, p / 190.0).r, n2 = texture2D(uNoise, p / 31.0).g, n3 = texture2D(uNoise, p / 4.3).g;
  vec3 c = mix(vec3(0.085, 0.19, 0.03), vec3(0.17, 0.27, 0.05), smoothstep(0.3, 0.7, n1));
  c = mix(c, vec3(0.33, 0.31, 0.10), smoothstep(0.52, 0.75, texture2D(uNoise, p / 610.0 + 0.31).r) * 0.55);
  // Farm fields further from the road, split by darker hedges.
  vec2 w = p + 60.0 * (vec2(texture2D(uNoise, p / 1500.0).r, texture2D(uNoise, p / 1500.0 + 0.5).r) - 0.5);
  vec2 q = mat2(0.94, 0.34, -0.34, 0.94) * w / vec2(210.0, 150.0), id = floor(q), f = abs(fract(q) - 0.5);
  float h = fract(sin(dot(id, vec2(12.99, 78.23))) * 43758.5);
  vec3 field = h < 0.35 ? vec3(0.14, 0.27, 0.05) : h < 0.55 ? vec3(0.42, 0.34, 0.12) : h < 0.7 ? vec3(0.21, 0.32, 0.06) : h < 0.82 ? vec3(0.23, 0.15, 0.08) : vec3(0.10, 0.21, 0.04);
  float farm = smoothstep(110.0, 190.0, dist) * (1.0 - smoothstep(0.03, 0.09, slope)) * (1.0 - smoothstep(0.42, 0.52, forest)) * (1.0 - smoothstep(35.0, 50.0, rel));
  float hedge = smoothstep(0.484, 0.492, max(f.x, f.y));
  c = mix(c, mix(field, vec3(0.035, 0.075, 0.018), hedge), farm);
  c = mix(c, vec3(0.075, 0.095, 0.03), smoothstep(0.47, 0.62, forest) * smoothstep(9.0, 18.0, dist) * 0.8);
  c *= (0.72 + 0.56 * n2) * (0.74 + 0.52 * n3);
  float grit = texture2D(uNoise, p / 1.7).a;
  c = mix(c, vec3(0.30, 0.25, 0.17) * (0.7 + 0.6 * grit), 1.0 - smoothstep(roadHalf + 0.5, roadHalf + 1.6, dist + (n3 - 0.5) * 2.2));
  vec3 rock = mix(vec3(0.20, 0.185, 0.165), vec3(0.36, 0.34, 0.31), n2) * (0.65 + 0.7 * n3);
  float steep = smoothstep(0.16, 0.30, slope + (n2 - 0.5) * 0.12);
  if (uCoast > 0.5) {
    // White chalk with thin flint bands, and golden sand down by the water, darker where it is wet.
    float band = texture2D(uNoise, vec2(p.x / 90.0, y / 7.0)).g, streak = texture2D(uNoise, vec2((p.x + p.y) / 9.0, y / 60.0)).g;
    rock = mix(vec3(0.62, 0.60, 0.54), vec3(0.86, 0.85, 0.80), smoothstep(0.25, 0.6, band)) * (0.74 + 0.42 * streak);
    rock = mix(rock, vec3(0.20, 0.24, 0.11), smoothstep(0.62, 0.78, n2) * 0.6);
    rock = mix(vec3(0.33, 0.33, 0.25), rock, smoothstep(0.5, 3.5, y + n2 * 2.0));
    vec3 sand = mix(vec3(0.50, 0.38, 0.22), vec3(0.64, 0.51, 0.32), n2) * (0.88 + 0.24 * n3);
    sand = mix(sand * 0.45, sand, smoothstep(0.35, 1.1, y + (n1 - 0.5) * 0.5));
    c = mix(sand, c, smoothstep(2.5, 3.3, y + (n3 - 0.5) * 0.9 + (n2 - 0.5) * 0.6));
  }
  c = mix(c, rock, max(steep, uCoast > 0.5 ? 0.0 : smoothstep(55.0, 85.0, rel + (n1 - 0.5) * 30.0)));
  if (uCoast < 0.5) c = mix(c, vec3(0.80, 0.85, 0.92), smoothstep(92.0, 112.0, rel + (n2 - 0.5) * 24.0) * (1.0 - smoothstep(0.25, 0.45, slope)));
  return c * (1.0 - 0.3 * uWet);
}`;

const SHADE = /* glsl */`
#include <lights_fragment_end>
{ float cs = texture2D(uNoise, vW.xz / 2300.0 + uTime * 0.0012).r;
  float k = 1.0 - uCloudShade * smoothstep(0.52, 0.66, cs);
  reflectedLight.directDiffuse *= k; reflectedLight.directSpecular *= k; }`;

export interface Patch {
  uniforms?: Record<string, { value: unknown }>;
  vertexHead?: string; fragmentHead?: string;
  /** Replace a three.js shader chunk: { chunk name: replacement }. */
  vertex?: Record<string, string>; fragment?: Record<string, string>;
  key: string;
}

/** Adds our own shader code to a standard material, along with drifting cloud shadows. */
export function patch<M extends THREE.Material>(mat: M, shared: Shared, p: Patch): M {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, p.uniforms);
    const swap = (src: string, chunk: string, to: string) => {
      const from = `#include <${chunk}>`;
      if (!src.includes(from)) throw new Error(`Shader chunk ${chunk} is missing`);
      return src.replace(from, () => to);
    };
    let v = s.vertexShader, f = s.fragmentShader;
    v = swap(v, 'common', `#include <common>\n${COMMON}\n${p.vertexHead ?? ''}`);
    for (const [k, to] of Object.entries(p.vertex ?? {})) v = swap(v, k, to);
    v = swap(v, 'project_vertex', `#include <project_vertex>
      { vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
        vW = (modelMatrix * wp).xyz; }`);
    f = swap(f, 'common', `#include <common>\n${COMMON}\n${p.fragmentHead ?? ''}`);
    for (const [k, to] of Object.entries(p.fragment ?? {})) f = swap(f, k, to);
    f = f.replace('#include <lights_fragment_end>', () => SHADE);
    s.vertexShader = v; s.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `ultra-${p.key}`;
  return mat;
}
