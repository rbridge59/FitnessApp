// Scenery for the game world: trees, rocks, km boards, clouds and distant peaks. Original low-poly style.
import * as THREE from 'three';
import { fbm, heightAt, rand, woodAt, type Road } from './terrain';

const lam = (c: number, flat = true) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, flatShading: flat });

/** Trees and rocks around (cx, cz), kept clear of the road. */
export function buildScenery(r: Road, cx: number, cz: number, size: number, cell: number, shadows: boolean) {
  const group = new THREE.Group();
  const pine: THREE.Matrix4[] = [], round: THREE.Matrix4[] = [], trunk: THREE.Matrix4[] = [], rock: THREE.Matrix4[] = [], bush: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const half = size / 2;
  for (let gx = Math.floor((cx - half) / cell); gx < (cx + half) / cell; gx++) for (let gz = Math.floor((cz - half) / cell); gz < (cz + half) / cell; gz++) {
    const x = (gx + rand(gx, gz)) * cell, z = (gz + rand(gz, gx + 7)) * cell;
    const forest = woodAt(r, x, z);
    const roll = rand(gx * 3 + 1, gz * 5 + 2);
    if (roll > forest * 1.25 && roll > 0.18) {
      if (roll < 0.22) { const t = heightAt(r, x, z); if (t.dist < 9 || (r.coast && t.h < 4)) continue; const s = 0.6 + rand(gx, gz + 3); bush.push(new THREE.Matrix4().compose(new THREE.Vector3(x, t.h + 0.3 * s, z), q, new THREE.Vector3(s * 1.4, s, s * 1.4))); }
      continue;
    }
    const t = heightAt(r, x, z);
    if (t.dist < 12 || t.h - t.road > 80 || (r.coast && t.h < 4)) continue;
    const s = 0.7 + rand(gz, gx) * 0.8, yaw = rand(gx + 9, gz) * 6.3;
    q.setFromAxisAngle(up, yaw);
    if (t.h - t.road > 45 || rand(gx, gz * 2) < 0.08) { rock.push(new THREE.Matrix4().compose(new THREE.Vector3(x, t.h + 0.4 * s, z), q, new THREE.Vector3(2 * s, 1.3 * s, 1.6 * s))); continue; }
    const isPine = fbm(x / 500, z / 500) + (t.h - t.road) / 120 > 0.55;
    trunk.push(new THREE.Matrix4().compose(new THREE.Vector3(x, t.h + 1.2 * s, z), q, new THREE.Vector3(s, s, s)));
    (isPine ? pine : round).push(m.clone().compose(new THREE.Vector3(x, t.h + (isPine ? 5 : 4.6) * s, z), q, new THREE.Vector3(s, s * (0.9 + rand(gx, gz + 1) * 0.4), s)));
  }
  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], colors?: number[]) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((x, i) => im.setMatrixAt(i, x));
    if (colors) { const c = new THREE.Color(); list.forEach((_, i) => im.setColorAt(i, c.setHex(colors[Math.floor(rand(i, 3) * colors.length)]))); }
    im.castShadow = shadows; im.receiveShadow = false;
    group.add(im);
  };
  inst(new THREE.CylinderGeometry(0.18, 0.28, 2.4, 6), lam(0x7a5236), trunk);
  inst(new THREE.ConeGeometry(2.1, 7.5, 7), lam(0xffffff), pine, [0x2f7d4a, 0x3a8d55, 0x2a6e47]);
  inst(new THREE.IcosahedronGeometry(2.6, 0), lam(0xffffff), round, [0x5fae4a, 0x77bf4f, 0x8cc94e, 0xe7a23c]);
  inst(new THREE.DodecahedronGeometry(1, 0), lam(0xffffff), rock, [0x9c968d, 0x8b8680, 0xaaa49a]);
  inst(new THREE.IcosahedronGeometry(1, 0), lam(0xffffff), bush, [0x5b9e45, 0x6fb04d, 0xd77ba0]);
  return group;
}

/** A board beside the road every kilometre. */
export function kmBoards(r: Road, lengthM: number) {
  const g = new THREE.Group();
  const post = new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), pm = lam(0xe8e8e8);
  for (let km = 1; km * 1000 < lengthM && km <= 200; km++) {
    const i = Math.min(r.n - 2, Math.round((km * 1000) / r.step));
    let dx = r.xs[i + 1] - r.xs[i], dz = r.zs[i + 1] - r.zs[i]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const x = r.xs[i] - dz * 5, z = r.zs[i] + dx * 5, y = r.ys[i];
    const c = document.createElement('canvas'); c.width = 128; c.height = 64; const k = c.getContext('2d')!;
    k.fillStyle = '#ff7a2f'; k.fillRect(0, 0, 128, 64); k.fillStyle = '#fff'; k.font = 'bold 38px system-ui, sans-serif'; k.textAlign = 'center'; k.fillText(`${km} km`, 64, 46);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 0.06), [pm, pm, pm, pm, new THREE.MeshStandardMaterial({ map: tex }), new THREE.MeshStandardMaterial({ map: tex })]);
    const s = new THREE.Group(); s.add(board); board.position.y = 2.2;
    const p = new THREE.Mesh(post, pm); p.position.y = 1.1; s.add(p);
    s.position.set(x, y, z); s.rotation.y = Math.atan2(dx, dz);
    g.add(s);
  }
  return g;
}

/** Puffy clouds and a ring of distant peaks; both follow the camera so they always frame the view. */
export function skyProps(cloudy: number) {
  const g = new THREE.Group();
  const puff = new THREE.IcosahedronGeometry(1, 1), cm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.92, fog: false });
  const count = Math.round(14 + cloudy * 40);
  for (let i = 0; i < count; i++) {
    const a = rand(i, 1) * Math.PI * 2, d = 1200 + rand(i, 2) * 5000;
    const c = new THREE.Group();
    for (let j = 0; j < 5; j++) { const b = new THREE.Mesh(puff, cm); b.scale.set(90 + rand(i, j) * 80, 40 + rand(j, i) * 30, 70 + rand(i + j, 4) * 50); b.position.set((j - 2) * 70, rand(i, j + 9) * 25, rand(j, i + 2) * 60); c.add(b); }
    c.position.set(Math.cos(a) * d, 700 + rand(i, 3) * 500, Math.sin(a) * d);
    g.add(c);
  }
  const peaks = new THREE.Group();
  const pg = new THREE.ConeGeometry(1, 1, 6, 1), mats = [lam(0x7d8fa8), lam(0x8a9bb3), lam(0x6f839e)], snow = lam(0xf5f8fc);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2 + rand(i, 5) * 0.15, d = 9000 + rand(i, 6) * 3000, h = 700 + rand(i, 7) * 1300, w = 1400 + rand(i, 8) * 1600;
    const p = new THREE.Mesh(pg, mats[i % 3]); p.scale.set(w, h, w); p.position.set(Math.cos(a) * d, h / 2 - 150, Math.sin(a) * d); p.rotation.y = rand(i, 9) * 3;
    const cap = new THREE.Mesh(pg, snow); cap.scale.set(0.3, 0.3, 0.3); cap.position.y = 0.36; p.add(cap);
    peaks.add(p);
  }
  return { clouds: g, peaks };
}

/** Falling rain around the camera. */
export function rain(count: number) {
  const pos = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) { const x = (Math.random() - 0.5) * 120, y = Math.random() * 60, z = (Math.random() - 0.5) * 120; pos.set([x, y, z, x + 0.05, y - 0.9, z], i * 6); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaebfd4, transparent: true, opacity: 0.55 }));
  lines.frustumCulled = false;
  return {
    lines,
    step(dt: number, at: THREE.Vector3) {
      const a = g.attributes.position as THREE.BufferAttribute, arr = a.array as Float32Array;
      for (let i = 0; i < count; i++) {
        const k = i * 6; let y = arr[k + 1] - 22 * dt;
        if (y < -5) { y = 55; arr[k] = (Math.random() - 0.5) * 120; arr[k + 2] = (Math.random() - 0.5) * 120; arr[k + 3] = arr[k] + 0.05; arr[k + 5] = arr[k + 2]; }
        arr[k + 1] = y; arr[k + 4] = y - 0.9;
      }
      a.needsUpdate = true; lines.position.set(at.x, at.y - 5, at.z);
    },
  };
}
