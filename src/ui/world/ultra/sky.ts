// Sky, sun, clouds, stars and distant hills for the Ultra game world.
import * as THREE from 'three';
import { fbm } from '../terrain';
import { skyFor, type SunPos } from '../../sun';
import type { Weather } from '../../WorldView';

/** How each weather looks: cloud cover, how grey it is, how far you can see. */
const WEATHER: Record<Weather, { cover: number; grey: number; near: number; far: number; sun: number; shade: number }> = {
  clear: { cover: 0.47, grey: 0, near: 500, far: 17000, sun: 1, shade: 0.55 },
  cloudy: { cover: 0.22, grey: 0.75, near: 300, far: 9000, sun: 0.3, shade: 0.3 },
  rain: { cover: 0.05, grey: 1, near: 60, far: 3600, sun: 0.12, shade: 0 },
  fog: { cover: 0, grey: 1, near: 12, far: 420, sun: 0.15, shade: 0 },
};

export function createSky(scene: THREE.Scene, renderer: THREE.WebGLRenderer, sun: SunPos, weather: Weather, noise: THREE.Texture) {
  const w = WEATHER[weather], k = skyFor(sun, false), alt = sun.altitudeDeg, night = alt < -3;
  const day = THREE.MathUtils.smoothstep(alt, -6, 14), gold = alt > -6 && alt < 16 ? 1 - Math.abs(alt - 5) / 11 : 0;
  const lin = (night0: number, day0: number, gold0: number, g: number) => new THREE.Color(night0).lerp(new THREE.Color(day0), day).lerp(new THREE.Color(gold0), Math.max(0, gold) * g);
  const top = lin(0x030713, 0x2a6cc4, 0x4a6da8, 0.6), horizon = lin(0x0d1526, 0xb4d2ec, 0xf0a868, 0.75);
  const greyTop = new THREE.Color(0x7f8b99).multiplyScalar(0.12 + 0.88 * day), greyLow = new THREE.Color(0xb3bcc6).multiplyScalar(0.1 + 0.9 * day);
  top.lerp(greyTop, w.grey * 0.9); horizon.lerp(greyLow, w.grey * 0.85);
  if (weather === 'fog') top.lerp(horizon, 0.9);
  const a = (sun.azimuthDeg * Math.PI) / 180, e = (alt * Math.PI) / 180;
  const sunDir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
  const moonDir = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();
  const sunCol = new THREE.Color(k.sunColor);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: { top: { value: top }, horizon: { value: horizon }, sunDir: { value: sunDir }, moonDir: { value: moonDir }, sunCol: { value: sunCol }, uNoise: { value: noise }, uTime: { value: 0 }, cover: { value: w.cover }, day: { value: day }, glow: { value: w.sun }, night: { value: night ? 1 - w.grey : 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`uniform vec3 top, horizon, sunDir, moonDir, sunCol; uniform sampler2D uNoise; uniform float uTime, cover, day, glow, night; varying vec3 vDir;
      float cloud(vec2 p) { return texture2D(uNoise, p).r * 0.62 + texture2D(uNoise, p * 2.7 + 0.3).b * 0.27 + texture2D(uNoise, p * 7.9 + 0.1).g * 0.11; }
      void main() {
        vec3 d = normalize(vDir); float h = max(d.y, 0.0), s = max(dot(d, sunDir), 0.0);
        vec3 c = mix(horizon, top, 1.0 - exp(-h * 4.2));
        c += sunCol * glow * (pow(s, 5.0) * 0.10 + pow(s, 48.0) * 0.28) * smoothstep(-0.12, 0.06, sunDir.y);
        float disc = smoothstep(0.99985, 0.99995, s) * step(0.0, d.y);
        float stars = step(0.9975, fract(sin(dot(floor(d * 210.0), vec3(12.9, 78.2, 37.7))) * 43758.5)) * night * smoothstep(0.02, 0.3, h);
        c += vec3(0.75, 0.8, 1.0) * stars * 0.7;
        float m = max(dot(d, moonDir), 0.0); c += vec3(0.75, 0.8, 0.95) * night * (smoothstep(0.99965, 0.9998, m) * 1.6 + pow(m, 900.0) * 0.15);
        if (d.y > 0.0) {
          vec2 p = d.xz / (d.y + 0.09) * 0.085 + vec2(uTime * 0.0011, uTime * 0.0004);
          float n = cloud(p), t = smoothstep(cover, cover + 0.2, n) * smoothstep(0.015, 0.14, d.y);
          vec2 l = normalize(sunDir.xz + 1e-4) * 0.016;
          float shade = clamp((n - cloud(p + l)) * 3.2 + 0.5, 0.0, 1.0), thick = smoothstep(cover + 0.1, cover + 0.42, n);
          vec3 lit = mix(horizon, sunCol, 0.55) * (0.16 + 1.25 * day), dark = mix(top, horizon, 0.6) * 0.82;
          vec3 cc = mix(dark, lit, clamp(shade * 0.75 + 0.35 - thick * 0.42, 0.0, 1.0)); cc += sunCol * pow(s, 14.0) * (1.0 - thick) * 0.7 * glow;
          c = mix(c, cc, t * 0.94); disc *= 1.0 - t;
        }
        c += sunCol * disc * 22.0 * glow;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), mat); dome.frustumCulled = false; dome.renderOrder = -10; dome.scale.setScalar(200); scene.add(dome);

  // Light everything with this very sky, so shade is blue and reflections show clouds.
  const envScene = new THREE.Scene(), envDome = new THREE.Mesh(dome.geometry, mat.clone()); envDome.material.uniforms.uNoise.value = noise; envDome.material.uniforms.glow.value = w.sun * 0.5; envScene.add(envDome);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(90, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: horizon.clone().multiply(new THREE.Color(0.32, 0.36, 0.24)) })); floor.position.y = -4; envScene.add(floor);
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(envScene, 0.01, 0.1, 200); pm.dispose(); envDome.material.dispose(); floor.geometry.dispose();
  scene.environment = env.texture; scene.environmentIntensity = night ? 5 : 0.85;

  const fogColor = horizon.clone().lerp(top, 0.12);
  scene.fog = new THREE.Fog(fogColor, w.near, w.far);

  const light = new THREE.DirectionalLight(night ? 0x8fa8dc : sunCol, night ? 1.0 * (1 - 0.6 * w.grey) : (0.5 + 3.3 * day) * w.sun);
  const lightDir = night ? moonDir : new THREE.Vector3(sunDir.x, Math.max(sunDir.y, 0.1), sunDir.z).normalize();
  light.castShadow = true; scene.add(light, light.target);
  const R = 120, SIZE = 4096, sh = light.shadow; sh.mapSize.set(SIZE, SIZE); sh.bias = -0.0004; sh.normalBias = 0.06; sh.radius = 1.6;
  Object.assign(sh.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 900 });
  const right = new THREE.Vector3(0, 1, 0).cross(lightDir).normalize(), up = lightDir.clone().cross(right), at = new THREE.Vector3();
  return {
    light, sunDir: lightDir, night, dark: alt < 2, cloudShade: w.shade * day, fogColor,
    update(cam: THREE.Vector3, focus: THREE.Vector3, time: number) {
      dome.position.copy(cam); mat.uniforms.uTime.value = time;
      // Move the shadow area in whole shadow pixels so edges don't shimmer.
      const px = (2 * R) / SIZE, u = Math.round(focus.dot(right) / px) * px, v = Math.round(focus.dot(up) / px) * px;
      at.copy(right).multiplyScalar(u).addScaledVector(up, v).addScaledVector(lightDir, focus.dot(lightDir));
      light.target.position.copy(at); light.position.copy(at).addScaledVector(lightDir, 450);
    },
    dispose() { env.dispose(); mat.dispose(); light.dispose(); },
  };
}

/** A ring of mountains on the horizon that keeps its distance. */
export function farMountains() {
  const N = 420, M = 12, pos: number[] = [], col: number[] = [], idx: number[] = [], c = new THREE.Color();
  const rock = new THREE.Color(0x5d6b62), snow = new THREE.Color(0xe9eef5), low = new THREE.Color(0x4c6240);
  for (let i = 0; i <= N; i++) for (let j = 0; j < M; j++) {
    const a = ((i % N) / N) * Math.PI * 2, t = j / (M - 1), r = 9200 + t * 5200, x = Math.cos(a) * 9, z = Math.sin(a) * 9;
    const ridge = 1 - Math.abs(2 * fbm(x + t * 1.4 + 30, z - t * 1.1 + 30, 5) - 0.95) * 1.5, h = Math.max(0, ridge) * 1900 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.62) - 160;
    pos.push(Math.cos(a) * r, h, Math.sin(a) * r);
    c.copy(low).lerp(rock, THREE.MathUtils.smoothstep(h, 200, 600)).lerp(snow, THREE.MathUtils.smoothstep(h + fbm(x * 5, z * 5, 2) * 300, 950, 1250)); col.push(c.r, c.g, c.b);
    if (i < N && j < M - 1) { const k = i * M + j; idx.push(k, k + 1, k + M, k + 1, k + M + 1, k + M); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide })); m.frustumCulled = false;
  return m;
}
