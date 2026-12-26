// The human figure for Ultra riders and runners: one smooth, skinned body (see scripts/body/build_body.py),
// dressed by colouring it in. Every bone is placed directly in the model's own space each frame.
import * as THREE from 'three';
import { patch, type Shared } from './glsl';

interface Header { vertices: number; bones: string[]; joints: Record<string, [number, number, number]>; arrays: Record<string, [number, number]> }
export interface BodyData { geometry: THREE.BufferGeometry; bones: string[]; joints: Record<string, THREE.Vector3> }

let loading: Promise<BodyData> | null = null;
/** Fetches the body once and keeps it. */
export function loadBody(): Promise<BodyData> {
  loading ??= (async () => {
    const res = await fetch('/models/body.bin'); if (!res.ok) throw new Error(`Body model: ${res.status}`);
    const buf = await res.arrayBuffer(), n = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Header, at = 4 + n;
    const i16 = (k: string) => new Int16Array(buf, at + h.arrays[k][0], h.arrays[k][1]), u8 = (k: string) => new Uint8Array(buf, at + h.arrays[k][0], h.arrays[k][1]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(i16('position'), (v) => v / 10000), 3));
    g.setAttribute('aLimb', new THREE.BufferAttribute(Float32Array.from(i16('limb'), (v) => v / 8000), 2));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(u8('skinIndex'), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(u8('skinWeight'), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, at + h.arrays.index[0], h.arrays.index[1]), 1)); g.computeVertexNormals();
    return { geometry: g, bones: h.bones, joints: Object.fromEntries(Object.entries(h.joints).map(([k, v]) => [k, new THREE.Vector3(...v)])) };
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

export interface Outfit { main: number; second: number; dark: number; skin: number; hair: number; shoe: number; sole: number; sock: number; glove: number | null; sleeve: number; leg: number; bib: boolean }

function material(o: Outfit, shared: Shared) {
  const c = (h: number) => ({ value: new THREE.Color(h) });
  return patch(new THREE.MeshPhysicalMaterial({ roughness: 0.62, sheen: 0.25, sheenRoughness: 0.5 }), shared, {
    key: 'body',
    uniforms: { cMain: c(o.main), cSecond: c(o.second), cDark: c(o.dark), cSkin: c(o.skin), cHair: c(o.hair), cShoe: c(o.shoe), cSole: c(o.sole), cSock: c(o.sock), cGlove: c(o.glove ?? o.skin), uCut: { value: new THREE.Vector4(o.sleeve, o.leg, o.bib ? 1 : 0, o.glove === null ? 0 : 1) } },
    vertexHead: 'attribute vec2 aLimb; varying vec2 vLimb; varying vec3 vRest;',
    vertex: { begin_vertex: '#include <begin_vertex>\nvLimb = aLimb; vRest = position;' },
    fragmentHead: 'varying vec2 vLimb; varying vec3 vRest; uniform vec3 cMain, cSecond, cDark, cSkin, cHair, cShoe, cSole, cSock, cGlove; uniform vec4 uCut; float cloth = 0.0;',
    fragment: {
      color_fragment: `{
        float arm = vLimb.x, leg = vLimb.y, y = vRest.y, ax = abs(vRest.x); vec3 k = cSkin; cloth = 0.0;
        k *= 0.94 + 0.12 * texture2D(uNoise, vRest.xy * 3.0 + vRest.z).g;
        if (y > 1.60 && ax < 0.13) {
          bool hair = (y > 1.745 - smoothstep(-0.10, -0.02, vRest.z) * 0.115 + 0.01 * texture2D(uNoise, vRest.xz * 9.0).g) && vRest.z > -0.135 && ax < 0.088; if (hair) { k = cHair * (0.7 + 0.6 * texture2D(uNoise, vRest.xz * vec2(24.0, 4.0)).g); cloth = 0.4; }
          if (y < 1.672 && y > 1.655 && vRest.z < -0.13 && ax < 0.026) k = mix(k, vec3(0.45, 0.15, 0.12), 0.5);
        } else if (y < 1.545 && arm < uCut.x && leg < 0.001 + uCut.y * step(0.0, 1.0)) {
          cloth = 1.0;
          bool shorts = leg > 0.001 && y < 0.93 || y < (uCut.z > 0.5 ? 0.985 : 0.955) + 0.02 * smoothstep(0.0, 0.16, ax);
          if (shorts) { k = cDark; if (leg > uCut.y - 0.075 && uCut.z > 0.5) k = cSecond * 0.9; if (uCut.z < 0.5 && ax > 0.135 && leg < uCut.y) k = mix(cDark, cSecond, 0.9 * smoothstep(0.012, 0.0, abs(vRest.z - 0.015) - 0.008)); }
          else {
            k = cMain; float side = smoothstep(0.128, 0.134, ax) * (1.0 - smoothstep(0.05, 0.12, arm)) * step(y + ax * 0.22, 1.263); k = mix(k, cDark, side);
            float band = y + ax * 0.22; if (arm < 0.12 && band > 1.265 && band < 1.335) k = cSecond; if (band > 1.345 && band < 1.36) k = mix(k, cSecond, 0.85);
            if (arm > uCut.x - 0.06) k = cSecond; if (y > 1.525) k = cDark;
            if (uCut.z > 0.5 && vRest.z < -0.05 && ax < 0.0035) k = cDark;                                         // zip
            if (uCut.z > 0.5 && vRest.z > 0.03 && y < 1.135 && (y > 1.129 || (abs(ax - 0.045) < 0.0016))) k *= 0.45; // back pockets
          }
        } else if (leg > 1.955) { k = y < 0.026 ? cSole : cShoe; if (y > 0.05 && ax > 0.0 && abs(fract(vRest.z * 34.0) - 0.5) < 0.12 && vRest.z < -0.05) k *= 0.6; cloth = 0.3; }
        else if (leg > 1.62) { k = leg < 1.65 ? cDark : cSock; cloth = 0.8; }
        else if (arm > 1.93 && uCut.w > 0.5) { k = cGlove; cloth = 0.8; }
        diffuseColor.rgb = k; }`,
      normal_fragment_maps: `{ vec2 q = vRest.xy * vec2(5.0, 9.0) + vRest.z * 4.0; float e = 0.012; float a = texture2D(uNoise, q).r; vec2 g = vec2(texture2D(uNoise, q + vec2(e, 0.0)).r - a, texture2D(uNoise, q + vec2(0.0, e)).r - a);
        normal = normalize(normal + (viewMatrix * vec4(g.x, g.y, g.x, 0.0)).xyz * 1.5 * cloth); }`,
      roughnessmap_fragment: 'float roughnessFactor = cloth > 0.5 ? 0.66 : 0.52;',
    },
  });
}

const X = new THREE.Vector3(1, 0, 0);
export function createBody(data: BodyData, outfit: Outfit, shared: Shared) {
  const root = new THREE.Group(), J = data.joints, bones = data.bones.map((n) => { const b = new THREE.Bone(); b.name = n; b.matrixAutoUpdate = false; root.add(b); return b; });
  const by = Object.fromEntries(bones.map((b) => [b.name, b])) as Record<string, THREE.Bone>;
  const mesh = new THREE.SkinnedMesh(data.geometry, material(outfit, shared)); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; root.add(mesh);
  mesh.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());

  const m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const basis = (m: THREE.Matrix4, dir: THREE.Vector3, pole: THREE.Vector3) => { a.copy(dir).normalize(); b.crossVectors(a, pole).normalize(); c.crossVectors(b, a); return m.makeBasis(a, b, c); };
  const settle = (name: string, rest: THREE.Vector3, to: THREE.Vector3) => { const m = by[name].matrix; m.setPosition(0, 0, 0); m1.makeTranslation(-rest.x, -rest.y, -rest.z); m.multiply(m1); m.elements[12] += to.x; m.elements[13] += to.y; m.elements[14] += to.z; by[name].matrixWorldNeedsUpdate = true; };
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), knee = new THREE.Vector3();
  const api = {
    root, J, bone: by,
    /** Turns a bone about the sideways axis (positive leans forward) and puts its start at `to`. */
    lean(name: string, joint: string, angle: number, to: THREE.Vector3) { by[name].matrix.makeRotationAxis(X, -angle); settle(name, J[joint], to); },
    /** Where a joint ends up once `bone` has been placed. */
    follow: (bone: string, joint: string, out = new THREE.Vector3()) => out.copy(J[joint]).applyMatrix4(by[bone].matrix),
    /** Points a bone from `to` along `dir`, keeping `restPole` turned towards `pole`. */
    aim(name: string, from: string, till: string, restPole: THREE.Vector3, to: THREE.Vector3, dir: THREE.Vector3, pole: THREE.Vector3) {
      basis(m2, tmp.copy(J[till]).sub(J[from]), restPole).transpose(); basis(by[name].matrix, dir, pole).multiply(m2); settle(name, J[from], to);
    },
    /** Bends an arm or leg so it reaches from `start` to `end`, with the middle joint pushed towards `pole`. */
    limb(kind: 'arm' | 'leg', side: 'L' | 'R', start: THREE.Vector3, end: THREE.Vector3, pole: THREE.Vector3) {
      const [up, low, j0, j1, j2] = kind === 'arm' ? ['upperarm', 'forearm', 'shoulder', 'elbow', 'wrist'] : ['thigh', 'shin', 'hip', 'knee', 'ankle'];
      const A = J[`${j0}.${side}`], B = J[`${j1}.${side}`], C = J[`${j2}.${side}`], L1 = A.distanceTo(B), L2 = B.distanceTo(C);
      const d = Math.min(start.distanceTo(end), L1 + L2 - 0.002), dir = tmp2.copy(end).sub(start).normalize(), along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, L1 * L1 - along * along));
      const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
      knee.copy(start).addScaledVector(dir, along).addScaledVector(p, out);
      // At rest elbows point backwards and knees forwards, a little.
      const rest = new THREE.Vector3(0, 0, kind === 'arm' ? 1 : -1), k = knee.clone(), e = end.clone();
      const bent = pole.clone();
      api.aim(`${up}.${side}`, `${j0}.${side}`, `${j1}.${side}`, rest, start, k.clone().sub(start), bent); api.aim(`${low}.${side}`, `${j1}.${side}`, `${j2}.${side}`, rest, k, e.sub(k), bent);
      return k;
    },
    /** Points a hand along `dir` with the index-finger side towards `up`, and curls the fingers (radians). */
    hand(side: 'L' | 'R', wrist: THREE.Vector3, dir: THREE.Vector3, up: THREE.Vector3, curl: number, grip = curl) {
      const rest = J[`knuckleIn.${side}`].clone().sub(J[`knuckleOut.${side}`]);
      api.aim(`hand.${side}`, `wrist.${side}`, `knuckle.${side}`, rest, wrist, dir, up);
      const axis = rest.normalize(), f = by[`fingers.${side}`], t = by[`tips.${side}`], turn = side === 'L' ? -1 : 1;
      // Bends about a joint, drawing the splayed fingers together (a narrower scale across the hand) as they close.
      const bend = (m: THREE.Matrix4, at: THREE.Vector3, angle: number, narrow: number) => {
        const q = m2.makeRotationAxis(axis, angle), k = narrow - 1, { x, y, z } = axis;
        m.makeTranslation(at.x, at.y, at.z).multiply(q).multiply(m1.set(1 + k * x * x, k * x * y, k * x * z, 0, k * x * y, 1 + k * y * y, k * y * z, 0, k * x * z, k * y * z, 1 + k * z * z, 0, 0, 0, 0, 1)).multiply(m1.makeTranslation(-at.x, -at.y, -at.z));
      };
      bend(f.matrix, J[`knuckle.${side}`], curl * turn, 0.76); f.matrix.premultiply(by[`hand.${side}`].matrix); f.matrixWorldNeedsUpdate = true;
      bend(t.matrix, J[`bend.${side}`], grip * turn, 1); t.matrix.premultiply(f.matrix); t.matrixWorldNeedsUpdate = true;
    },
    dispose() { (mesh.material as THREE.Material).dispose(); mesh.skeleton.dispose(); },
  };
  return api;
}
export type Body = ReturnType<typeof createBody>;
