// Simple shapes for building things out of, joined by material so they stay quick to draw, and a few common props.
import * as THREE from 'three';
import { patch, type Shared } from './glsl';
import { stoneMaterial } from './road';

export type Key = 'plaster' | 'trim' | 'glass' | 'roof' | 'stone' | 'timber' | 'metal' | 'lamp' | 'cloth' | 'paint' | 'concrete' | 'gothic' | 'roofing';
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Gathers coloured shapes, grouped by material and by 250 m square so that out-of-sight ones are skipped. */
export class Pile {
  private sets = new Map<string, { key: Key; pos: number[]; nor: number[]; col: number[]; uv: number[] }>();
  at = new THREE.Matrix4(); private c = new THREE.Color(); private v = V(0, 0, 0); private n3 = new THREE.Matrix3();
  /** Everything added next is placed relative to this spot, turned by `yaw`. */
  place(p: THREE.Vector3, yaw = 0, roll = 0) { this.at.makeRotationFromEuler(new THREE.Euler(0, yaw, roll)).setPosition(p); return this; }
  add(key: Key, g: THREE.BufferGeometry, colour: number, local?: THREE.Matrix4) {
    const m = local ? this.at.clone().multiply(local) : this.at, geo = g.index ? g.toNonIndexed() : g, p = geo.attributes.position as THREE.BufferAttribute, n = geo.attributes.normal as THREE.BufferAttribute, uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
    const id = `${key}:${Math.floor(this.at.elements[12] / 250)}:${Math.floor(this.at.elements[14] / 250)}`; let s = this.sets.get(id); if (!s) this.sets.set(id, (s = { key, pos: [], nor: [], col: [], uv: [] }));
    this.c.set(colour); this.n3.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) { this.v.fromBufferAttribute(p, i).applyMatrix4(m); s.pos.push(this.v.x, this.v.y, this.v.z); this.v.fromBufferAttribute(n, i).applyMatrix3(this.n3).normalize(); s.nor.push(this.v.x, this.v.y, this.v.z); s.col.push(this.c.r, this.c.g, this.c.b); s.uv.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0); }
    return this;
  }
  box(key: Key, colour: number, x: number, y: number, z: number, w: number, h: number, d: number, ry = 0, rx = 0, rz = 0) { return this.add(key, new THREE.BoxGeometry(w, h, d), colour, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z)); }
  tube(key: Key, colour: number, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1 = r0, sides = 10) { const d = b.clone().sub(a), l = d.length(); return this.add(key, new THREE.CylinderGeometry(r1, r0, l, sides), colour, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()), V(1, 1, 1))); }
  finish(scene: THREE.Scene, mats: Record<Key, THREE.Material>) {
    for (const s of this.sets.values()) {
      const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', s.pos, 3], ['normal', s.nor, 3], ['color', s.col, 3], ['uv', s.uv, 2]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
      const m = new THREE.Mesh(g, mats[s.key]); m.castShadow = s.key !== 'lamp'; m.receiveShadow = true; scene.add(m);
    }
  }
}

export function materials(shared: Shared, dark: boolean): Record<Key, THREE.Material> {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o }), stone = stoneMaterial(shared); stone.vertexColors = true;
  const tint = (key: string, code: string, o: THREE.MeshStandardMaterialParameters) => patch(std(o), shared, { key, vertexHead: 'varying vec3 vNo;', vertex: { begin_vertex: '#include <begin_vertex>\nvNo = normal;' }, fragmentHead: 'varying vec3 vNo;', fragment: { color_fragment: `#include <color_fragment>\n{ ${code} }` } });
  return {
    // Painted walls with streaks and grime towards the ground.
    plaster: tint('plaster', 'float side = vW.x * 0.7 + vW.z * 0.7; float a = texture2D(uNoise, vec2(side / 5.0, vW.y / 9.0)).g, b = texture2D(uNoise, vec2(side / 1.1, vW.y / 1.3)).g, c = texture2D(uNoise, vec2(side / 1.6, vW.y / 24.0)).b; diffuseColor.rgb *= (0.74 + 0.22 * a + 0.12 * b) * vec3(1.05, 0.99, 0.88); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.58, 0.48), smoothstep(0.5, 0.75, c) * 0.4);', { roughness: 0.92 }),
    // Overlapping slates or tiles, in rows up the slope.
    roof: tint('roof', 'float row = vW.y * 5.2, r = floor(row), q = (abs(vNo.x) > abs(vNo.z) ? vW.z : vW.x) * 3.4 + mod(r, 2.0) * 0.5, h = fract(sin(dot(vec2(floor(q), r), vec2(12.9, 78.2))) * 43758.5), far = smoothstep(140.0, 40.0, length(vViewPosition)); float gap = smoothstep(0.0, 0.10, min(fract(q), 1.0 - fract(q))) * smoothstep(0.0, 0.16, fract(row)); diffuseColor.rgb *= mix(0.85, (0.68 + 0.5 * h) * (0.45 + 0.55 * gap), far); float moss = texture2D(uNoise, vW.xz / 4.0).b; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.17, 0.07), smoothstep(0.56, 0.75, moss) * 0.5);', { roughness: 0.75 }),
    timber: tint('timber', 'float n = texture2D(uNoise, vec2((vW.x + vW.z) / 3.0, vW.y / 0.7)).g; diffuseColor.rgb *= 0.62 + 0.7 * n;', { roughness: 0.85 }),
    stone, trim: std({ roughness: 0.55 }), metal: std({ roughness: 0.45, metalness: 0.5 }), cloth: std({ roughness: 0.8, side: THREE.DoubleSide }),
    paint: std({ roughness: 0.42, metalness: 0.1 }), roofing: std({ roughness: 0.7 }),
    // Smooth dressed stone or concrete, stained by the water below the tide line.
    concrete: tint('concrete', 'float n = texture2D(uNoise, vec2((vW.x + vW.z) / 6.0, vW.y / 8.0)).g, s = texture2D(uNoise, vec2((vW.x + vW.z) / 2.0, vW.y / 40.0)).b; diffuseColor.rgb *= (0.78 + 0.34 * n) * (1.0 - 0.3 * smoothstep(0.45, 0.8, s)); if (abs(vNo.y) < 0.5) diffuseColor.rgb *= 0.86 + 0.14 * smoothstep(0.0, 0.05, abs(fract(vW.y / 0.9) - 0.5)); diffuseColor.rgb = mix(vec3(0.045, 0.06, 0.02) * (0.6 + 0.9 * n), diffuseColor.rgb, smoothstep(0.3, 1.5, vW.y + n - 0.5));', { roughness: 0.88 }),
    gothic: tint('gothic', 'float n = texture2D(uNoise, vec2((vW.x + vW.z) / 5.0, vW.y / 7.0)).g; diffuseColor.rgb *= 0.72 + 0.4 * n; if (abs(vNo.y) < 0.5) { vec2 f = fract(vec2((vW.x + vW.z) * 0.6, vW.y / 4.2)); diffuseColor.rgb *= 1.0 - 0.65 * step(0.3, f.x) * step(f.x, 0.7) * step(0.25, f.y) * step(f.y, 0.75); }', { roughness: 0.9 }),
    glass: std({ roughness: 0.06, metalness: 0.4, emissive: 0xffb765, emissiveIntensity: dark ? 0.9 : 0 }),
    lamp: std({ roughness: 0.4, emissive: 0xffd9a0, emissiveIntensity: dark ? 5 : 0 }),
  };
}

/** A small fishing boat, bow towards local +Z, floating at y = 0. */
export function boat(p: Pile, seed: number, big: boolean) {
  const L = big ? 9 : 4.4, W = big ? 1.55 : 0.85, D = big ? 1.5 : 0.7, col = [0x1c5c93, 0xb3262b, 0xf2f2ee, 0x1f6b52, 0xe0a526, 0x22303f][seed % 6];
  const shape = (inside: number) => { const g = new THREE.PlaneGeometry(1, 1, 10, 18), a = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < a.count; i++) { const u = a.getX(i) * 2, t = a.getY(i) + 0.5, beam = W * inside * (t < 0.45 ? 0.84 + t * 0.36 : Math.sqrt(Math.max(0, 1 - ((t - 0.45) / 0.55) ** 2.1))), b = Math.abs(u); a.setXYZ(i, Math.sign(u) * beam * Math.pow(b, 0.62), -D * 0.45 + D * Math.pow(b, 2.3) * inside + (b > 0.99 ? 0 : 0) + t * t * D * 0.4 * b, (t - 0.42) * L * inside); } g.computeVertexNormals(); return g; };
  p.add('cloth', shape(1), col); p.add('cloth', shape(0.93), 0xd9cfb8); p.box('timber', 0x9b7a52, 0, D * 0.12, -L * 0.1, W * 1.7, 0.05, L * 0.66);
  if (big) { p.box('trim', 0xf6f6f2, 0, D * 0.45 + 0.95, L * 0.08, W * 1.15, 1.9, 1.9); p.box('glass', 0x15202a, 0, D * 0.45 + 1.35, L * 0.08, W * 1.19, 0.6, 1.65); p.box('glass', 0x15202a, 0, D * 0.45 + 1.35, L * 0.08, W * 0.95, 0.6, 1.95); p.box('trim', col, 0, D * 0.45 + 1.95, L * 0.08, W * 1.35, 0.12, 2.2); p.tube('metal', 0xe6e6e2, V(0, 1.5, -0.6), V(0, 5.6, -0.6), 0.06, 0.03); p.tube('metal', 0xe6e6e2, V(0, 4.6, -0.6), V(0, 2.6, -L * 0.42), 0.035); for (let i = 0; i < 3; i++) p.box('timber', 0xc2571f, -0.5 + i * 0.5, D * 0.2 + 0.2, -L * 0.33, 0.42, 0.36, 0.5); }
  else for (const z of [-0.8, 0.5]) p.box('timber', 0xb08d62, 0, 0.18, z, W * 1.7, 0.05, 0.25);
}

export function lamppost(p: Pile) { p.tube('metal', 0x1d2a2a, V(0, 0, 0), V(0, 0.9, 0), 0.1, 0.075); p.tube('metal', 0x1d2a2a, V(0, 0.9, 0), V(0, 3.9, 0), 0.05, 0.04); p.tube('lamp', 0xfff3da, V(0, 3.92, 0), V(0, 4.32, 0), 0.1, 0.17, 6); p.tube('metal', 0x1d2a2a, V(0, 4.32, 0), V(0, 4.55, 0), 0.21, 0.03, 6); }
export function bench(p: Pile) { for (let i = 0; i < 4; i++) p.box('timber', 0x8a6a48, 0, 0.45, -0.18 + i * 0.12, 1.7, 0.035, 0.095); for (let i = 0; i < 3; i++) p.box('timber', 0x8a6a48, 0, 0.62 + i * 0.14, -0.27 - i * 0.03, 1.7, 0.1, 0.03); for (const x of [-0.7, 0.7]) { p.box('metal', 0x1f2426, x, 0.22, 0, 0.06, 0.45, 0.45); p.box('metal', 0x1f2426, x, 0.68, -0.29, 0.05, 0.5, 0.05); } }
