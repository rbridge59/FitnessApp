// Makes the Thames through central London for the game, from the web app's own model of it, so both look the same:
//
//   node tools/london.mjs [folder of the web app, default the repository root]
//
// It runs src/ui/world/ultra/london.ts (buildings, banks, bridges, London Eye, boats) and the racing boat from
// people.ts without a browser, and saves the shapes it makes for the game. Map data (c) OpenStreetMap contributors.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'rolldown';

const HERE = path.dirname(fileURLToPath(import.meta.url)), GEN = path.join(HERE, '../gen'), WEB = path.resolve(process.argv[2] ?? path.join(HERE, '../..'));
const ULTRA = path.join(WEB, 'src/ui/world/ultra');
if (!fs.existsSync(path.join(ULTRA, 'london.ts'))) { console.error(`${ULTRA}/london.ts is missing. Pass the folder of a checkout that has the web app's Thames route.`); process.exit(1); }

const ENTRY = `
import * as THREE from 'three';
import { Pile } from '${ULTRA}/props.ts';
import { createLondon } from '${ULTRA}/london.ts';
import { readCity } from '${ULTRA}/city.ts';
import { THAMES } from '${WEB}/src/sim/thames.ts';
import lane from '${WEB}/shared/routes/thames-london.json';
import { scull, BOAT } from '${ULTRA}/people.ts';
// Remember which kind of surface each shape has.
const finish = Pile.prototype.finish;
Pile.prototype.finish = function (scene, mats) { for (const [k, m] of Object.entries(mats)) m.name = k; return finish.call(this, scene, mats); };
// Boats are moored in a few places where other scullers row in the game, so leave those out.
const { place, add } = Pile.prototype, fixed = [...THAMES.bridges.map((b) => [(b.left.x + b.right.x) / 2, (b.left.z + b.right.z) / 2]), ...THAMES.piers.map((o) => [o[0].x, o[0].z])];
Pile.prototype.place = function (p, yaw, roll) { this.skip = p.lengthSq() > 0 && !fixed.some(([x, z]) => Math.hypot(x - p.x, z - p.z) < 0.01) && LANE.some((q) => Math.hypot(q.x - p.x, q.y + p.z) < 20); return place.call(this, p, yaw, roll); };
Pile.prototype.add = function (...a) { return this.skip ? this : add.apply(this, a); };
const LANE = lane.points;
export { THREE, createLondon, readCity, scull, BOAT };`;
const out = path.join(fs.mkdtempSync('/tmp/london-'), 'web.mjs');
await build({
  input: 'entry', output: { file: out, format: 'esm' }, platform: 'node', logLevel: 'warn',
  plugins: [{ name: 'entry', resolveId: (id) => (id === 'entry' ? '\0entry.ts' : id === 'three' ? path.join(HERE, '../../node_modules/three/build/three.module.js') : null), load: (id) => (id === '\0entry.ts' ? { code: ENTRY, moduleType: 'ts' } : null),
    transform: (code, id) => (id.endsWith('ultra/people.ts') ? code + '\nexport { scull };' : null) }],
});
const { THREE, createLondon, readCity, scull, BOAT } = await import(pathToFileURL(out).href);

/** Colours are stored in 8 bits, which suits sRGB better. */
const srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** One shape for a pack. Godot's front faces turn the other way from three.js's. */
function shape(name, material, geo, extra = {}, matrix = null) {
  const g = matrix ? geo.clone().applyMatrix4(matrix) : geo, n = g.attributes.position.count, idx = g.index ? Int32Array.from(g.index.array) : Int32Array.from({ length: n }, (_, i) => i), a = { pos: g.attributes.position.array, nrm: g.attributes.normal.array };
  for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  const c = g.attributes.color, win = g.attributes.aWin, uv = g.attributes.uv;
  if (c) { a.col = new Float32Array(n * 4).fill(1); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) a.col[i * 4 + k] = srgb(c.array[i * 3 + k]); }
  if (win) { a.uv = new Float32Array(n * 2); a.uv2 = new Float32Array(n * 2); for (let i = 0; i < n; i++) { a.uv.set(win.array.subarray(i * 4, i * 4 + 2), i * 2); a.uv2.set(win.array.subarray(i * 4 + 2, i * 4 + 4), i * 2); } } else if (uv) a.uv = uv.array;
  a.idx = idx; return { name, material, arrays: a, extra };
}

/** The format game/tools/pack.py describes. */
function write(file, shapes) {
  let off = 0; const blobs = [], meshes = shapes.map(({ name, material, arrays, extra }) => ({ name, material, ...extra, arrays: Object.fromEntries(Object.entries(arrays).map(([k, a]) => { const b = Buffer.from((a instanceof Int32Array ? a : Float32Array.from(a)).buffer), at = [off, a.length]; off += b.length; blobs.push(b); return [k, at]; })) }));
  let head = Buffer.from(JSON.stringify({ meshes })); head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, ' ')]); const n = Buffer.alloc(4); n.writeUInt32LE(head.length);
  fs.writeFileSync(path.join(GEN, file), Buffer.concat([n, head, ...blobs])); console.log(file, shapes.length, 'meshes', (off / 1e6).toFixed(1), 'MB', shapes.reduce((s, m) => s + m.arrays.pos.length / 3, 0), 'verts');
}

const raw = fs.readFileSync(path.join(WEB, 'public/models/london.bin')), city = readCity(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), scene = new THREE.Scene();
const blank = { value: new THREE.Texture() }, shared = { uNoise: blank, uTime: { value: 0 }, uWet: { value: 0 }, uCloudShade: { value: 0 } };
createLondon(scene, city, shared, false);
const kind = (o) => o.material.name || (o.material.customProgramCacheKey?.() ?? '').replace('ultra-', ''), known = ['plaster', 'trim', 'glass', 'roof', 'stone', 'timber', 'metal', 'lamp', 'cloth', 'paint', 'concrete', 'gothic', 'roofing', 'street', 'lawn', 'granite', 'city'];
const kit = (group, name, extra) => group.children.map((c) => { if (!known.includes(kind(c))) throw new Error(`No surface for ${kind(c)}`); return shape(name, `london_${kind(c)}`, c.geometry, extra); });
const still = [], walls = [], lamp = [], groups = []; let lamps = null;
for (const o of scene.children) {
  if (o.isInstancedMesh) { lamp.push(shape('river_lamp', `london_${kind(o)}`, o.geometry)); lamps = o; }
  else if (o.isMesh) (kind(o) === 'city' ? walls : still).push(...kit({ children: [o] }, kind(o)));
  else groups.push(o);
}
// The first group is the London Eye: the wheel, 32 pods and the legs. The rest are buses and cabs.
const [eye, ...traffic] = groups, wheel = eye.children.find((c) => c.isGroup && c.children.length < 4 && c.children.some((m) => m.geometry.attributes.position.count > 20000)) ?? eye.children[0], pods = eye.children.filter((c) => c.isGroup && c !== wheel);
if (pods.length !== 32 || traffic.length !== 35) throw new Error(`The web app's London has changed: ${pods.length} pods, ${traffic.length} vehicles`);
write('london_city.bin', walls); write('london_still.bin', still);
write('london_moving.bin', [...kit(wheel, 'wheel'), ...kit(pods[0], 'pod'), ...kit({ children: eye.children.filter((c) => c.isMesh) }, 'eye_legs'), ...kit(traffic[0], 'bus'), ...kit(traffic[3], 'cab'), ...lamp]);

// Trees and lamps, in the layout game/tools/place.py uses: x, y, z, turn, size, and a number that varies the look.
const rows = {}, rand = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); }, LAND = JSON.parse(fs.readFileSync(path.join(WEB, 'shared/routes/thames-london.json'))).landLevel;
for (const t of city.trees) (rows[['ash1', 'ash2', 'oak1', 'ash1'][Math.floor(rand(t.x, t.z) * 4)]] ??= []).push([t.x, LAND, t.z, rand(t.z, t.x) * 6.28, 0.8 + rand(t.x + 1, t.z) * 0.45, rand(t.x, t.z + 1)]);
const m = new THREE.Matrix4(), e = new THREE.Euler(); rows.river_lamp = Array.from({ length: lamps.count }, (_, i) => { lamps.getMatrixAt(i, m); e.setFromRotationMatrix(m, 'YXZ'); return [m.elements[12], m.elements[13], m.elements[14], e.y, 1, 0]; });
let at = 0; const head = {}; for (const [k, r] of Object.entries(rows)) { head[k] = [at, r.length]; at += r.length * 6; }
fs.writeFileSync(path.join(GEN, 'london_places.raw'), Buffer.from(Float32Array.from(Object.values(rows).flat(2)).buffer));
fs.writeFileSync(path.join(GEN, 'london_places.json'), JSON.stringify(head));
fs.writeFileSync(path.join(GEN, 'london.json'), JSON.stringify({ eye: { at: eye.position.toArray(), turn: eye.rotation.y, radius: pods.reduce((r, p) => Math.max(r, Math.hypot(p.position.y, p.position.z)), 0) } }));
fs.copyFileSync(path.join(WEB, 'shared/routes/thames-london.json'), path.join(GEN, 'thames.json'));
console.log(Object.entries(head).map(([k, v]) => `${v[1]} ${k}`).join(', '));

// The racing boat, with its hull, trim and blades left white so that each boat can have its own colours.
const P = { hull: 0x010203, trim: 0x040506, blade: 0x070809 }, boat = scull(P), names = Object.fromEntries(Object.entries(P).map(([k, v]) => [v, k])), looks = {};
boat.root.updateMatrixWorld(true);
const part = (o, name, base) => { const list = []; o.traverse((c) => { if (!c.isMesh) return; const mats = [c.material].flat(), hex = mats[0].color.getHex(), s = names[hex] ?? `x${hex.toString(16)}`; if (mats.length > 1) throw new Error('One surface each, please'); looks[s] = [hex, mats[0].roughness, mats[0].metalness, mats[0].side === THREE.DoubleSide]; list.push(shape(name, `scull_${s}`, c.geometry, {}, base.clone().invert().multiply(c.matrixWorld))); }); return list; };
const I = new THREE.Matrix4(), moving = [boat.seat, boat.oars[0].o, boat.oars[1].o], hull = new THREE.Group(); for (const c of [...boat.root.children]) if (!moving.includes(c)) hull.add(c);
hull.updateMatrixWorld(true); write('scull.bin', [...part(hull, 'hull', I), ...part(boat.seat, 'seat', boat.seat.matrixWorld), ...part(boat.oars[0].o, 'oar.L', boat.oars[0].o.matrixWorld), ...part(boat.oars[1].o, 'oar.R', boat.oars[1].o.matrixWorld)]);
fs.writeFileSync(path.join(GEN, 'scull.json'), JSON.stringify({ looks, ...BOAT, lock: BOAT.lock.toArray(), ankle: BOAT.ankle.toArray() }));
