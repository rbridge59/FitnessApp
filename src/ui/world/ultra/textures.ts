// Textures for the Ultra game world, all drawn in the browser (nothing to download).
import * as THREE from 'three';

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!] as const; };
/** Small repeatable random generator, so every visit looks the same. */
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Tiling noise. r: big soft blobs, g: finer blobs, b: another soft set, a: speckle. */
export function noiseTexture(size = 256) {
  const r = rng(7), P = 64, lat = Array.from({ length: 3 }, () => Float32Array.from({ length: P * P }, r));
  const val = (t: number, x: number, y: number, per: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), g = lat[t];
    const at = (a: number, b: number) => g[((b % per + per) % per) * P + ((a % per + per) % per)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (t: number, x: number, y: number, f0: number, oct: number) => { let s = 0, a = 0.5, n = 0, f = f0; for (let i = 0; i < oct; i++) { s += a * val(t, x * f, y * f, f); n += a; a *= 0.5; f *= 2; } return s / n; };
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, k = (y * size + x) * 4;
    d[k] = fbm(0, u, v, 4, 5) * 255; d[k + 1] = fbm(1, u, v, 8, 4) * 255; d[k + 2] = fbm(2, u, v, 4, 5) * 255; d[k + 3] = r() * 255;
  }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/**
 * Leaves on the left half, bark on the right half, so a whole tree is a single draw.
 * The see-through parts are leaf coloured, otherwise far-off trees get dark outlines.
 */
export function leafAtlas(kind: 'broad' | 'pine') {
  const S = 512, [, x] = canvas(S * 2, S), r = rng(kind === 'broad' ? 11 : 12);
  if (kind === 'broad') {
    for (let i = 0; i < 230; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 205, px = 256 + Math.cos(a) * d, py = 256 + Math.sin(a) * d, L = 24 + r() * 20;
      const l = 48 + (i / 230) * 30 + r() * 14;
      x.save(); x.translate(px, py); x.rotate(a + (r() - 0.5) * 2.4);
      x.fillStyle = `hsl(${76 + r() * 24} 16% ${l}%)`;
      x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(L * 0.5, -L * 0.42, L, 0); x.quadraticCurveTo(L * 0.5, L * 0.42, 0, 0); x.fill();
      x.strokeStyle = `hsl(80 20% ${l - 14}%)`; x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, 0); x.lineTo(L * 0.9, 0); x.stroke();
      x.restore();
    }
  } else {
    // One drooping branch, growing from the bottom edge to the top.
    x.strokeStyle = '#6b5a48'; x.lineWidth = 9; x.beginPath(); x.moveTo(256, 512); x.lineTo(256, 40); x.stroke();
    for (let i = 0; i < 1500; i++) {
      const t = r(), y = 505 - t * 490, w = (1 - t) * 205 + 26, side = r() < 0.5 ? -1 : 1, off = r() * w, L = 26 + r() * 22;
      x.strokeStyle = `hsl(${95 + r() * 30} 14% ${44 + r() * 34}%)`; x.lineWidth = 3 + r() * 2;
      x.beginPath(); x.moveTo(256 + side * off, y - off * 0.32); x.lineTo(256 + side * (off + L * 0.7), y - off * 0.32 - L * (0.3 + r() * 0.5)); x.stroke();
    }
  }
  for (let i = 0; i < 1800; i++) { const v = 105 + r() * 75; x.fillStyle = `rgb(${v} ${v * 0.84} ${v * 0.7})`; x.fillRect(S + r() * S, r() * S, 4 + r() * 12, 30 + r() * 90); }
  const img = x.getImageData(0, 0, S * 2, S), p = img.data, base = kind === 'broad' ? [152, 160, 128] : [128, 148, 122];
  const rgba = new Uint8Array(p.length);
  for (let i = 0; i < p.length; i += 4) { const a = p[i + 3]; const bark = (i / 4) % (S * 2) >= S; if (a > 8 || bark) { rgba[i] = p[i]; rgba[i + 1] = p[i + 1]; rgba[i + 2] = p[i + 2]; } else { rgba[i] = base[0]; rgba[i + 1] = base[1]; rgba[i + 2] = base[2]; } rgba[i + 3] = bark ? 255 : a; }
  const t = new THREE.DataTexture(rgba, S * 2, S);
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.flipY = false; t.needsUpdate = true;
  return t;
}

/** Turns a height picture into a normal map (tiles in both directions). */
function normalsFrom(h: Float32Array, w: number, hgt: number, strength: number) {
  const d = new Uint8Array(w * hgt * 4);
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
    const at = (a: number, b: number) => h[((b + hgt) % hgt) * w + ((a + w) % w)];
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength, ny = (at(x, y - 1) - at(x, y + 1)) * strength, l = 1 / Math.hypot(nx, ny, 1), k = (y * w + x) * 4;
    d[k] = (nx * l * 0.5 + 0.5) * 255; d[k + 1] = (ny * l * 0.5 + 0.5) * 255; d[k + 2] = (l * 0.5 + 0.5) * 255; d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, w, hgt);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 16; t.needsUpdate = true;
  return t;
}

/** Asphalt with lane lines, worn wheel tracks and repairs. Covers 7 m across and 14 m along. */
export function asphalt() {
  const W = 512, H = 1024, [c, x] = canvas(W, H), r = rng(21);
  x.fillStyle = '#55575b'; x.fillRect(0, 0, W, H);
  for (const cx of [0.17, 0.35, 0.65, 0.83]) { const g = x.createLinearGradient((cx - 0.07) * W, 0, (cx + 0.07) * W, 0); g.addColorStop(0, 'rgba(25,26,30,0)'); g.addColorStop(0.5, 'rgba(25,26,30,.22)'); g.addColorStop(1, 'rgba(25,26,30,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H); }
  const line = (px: number, w: number, y0: number, h: number, col: string) => { x.fillStyle = col; x.fillRect(px, y0, w, h); };
  line(16, 9, 0, H, '#dcdcd6'); line(W - 25, 9, 0, H, '#dcdcd6'); line(W / 2 - 5, 10, 0, 460, '#e6e6e0');
  const h = new Float32Array(W * H), img = x.getImageData(0, 0, W, H), p = img.data;
  for (let i = 0; i < W * H; i++) { const s = r(), v = 0.8 + s * 0.4; h[i] = s; p[i * 4] *= v; p[i * 4 + 1] *= v; p[i * 4 + 2] *= v; if (r() < 0.004) { p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = 135 + r() * 40; } }
  x.putImageData(img, 0, 0);
  x.strokeStyle = 'rgba(18,19,22,.28)'; x.lineWidth = 1.4;
  for (let i = 0; i < 5; i++) { let px = r() * W, py = 80 + r() * (H - 300); x.beginPath(); x.moveTo(px, py); for (let j = 0; j < 16; j++) { px += (r() - 0.5) * 34; py += 5 + r() * 12; x.lineTo(px, py); } x.stroke(); }
  const map = new THREE.CanvasTexture(c); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 16; map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: normalsFrom(h, W, H, 0.55) };
}

/** Small ripples for the river. */
export function ripples() {
  const S = 256, h = new Float32Array(S * S), r = rng(33);
  const waves = Array.from({ length: 26 }, () => ({ a: Math.round((r() - 0.5) * 22), b: Math.round((r() - 0.5) * 22), p: r() * 6.283 })).filter((w) => w.a || w.b);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let s = 0; for (const w of waves) s += Math.sin(((w.a * x + w.b * y) / S) * 6.283 + w.p) / Math.hypot(w.a, w.b); h[y * S + x] = s; }
  return normalsFrom(h, S, S, 1.6);
}
