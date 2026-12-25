// Synthetic camera pictures of a dartboard with a 3D dart in it, for testing detection and calibration.
// Board in the plane z = 0 (mm, x right, y up), darts stick out towards +z.
import type { Gray } from '../detect';
import { SEGMENTS, R } from '../board';

export interface SimCam { pos: [number, number, number]; aim?: [number, number, number]; upHint?: [number, number, number]; roll?: number; f?: number; w?: number; h?: number; dist?: number }
type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => { const n = Math.hypot(...a); return [a[0] / n, a[1] / n, a[2] / n]; };

/** Pinhole camera with optional barrel distortion: world point -> pixel. */
export function makeProjector(c: SimCam) {
  const w = c.w ?? 640, h = c.h ?? 480, f = c.f ?? 420, aim = c.aim ?? [0, 0, 0];
  const fwd = norm(sub(aim, c.pos));
  let right = norm(cross(fwd, c.upHint ?? [0, 1, 0]));
  let up = cross(right, fwd);
  const r = c.roll ?? 0;
  [right, up] = [norm([right[0] * Math.cos(r) + up[0] * Math.sin(r), right[1] * Math.cos(r) + up[1] * Math.sin(r), right[2] * Math.cos(r) + up[2] * Math.sin(r)]),
    norm([up[0] * Math.cos(r) - right[0] * Math.sin(r), up[1] * Math.cos(r) - right[1] * Math.sin(r), up[2] * Math.cos(r) - right[2] * Math.sin(r)])];
  const k = c.dist ?? 0;
  return (p: V3): [number, number] | null => {
    const d = sub(p, c.pos), z = dot(d, fwd); if (z < 1) return null;
    const xn = dot(d, right) / z, yn = -dot(d, up) / z, b = 1 - k * (xn * xn + yn * yn);
    return [w / 2 + f * xn * b, h / 2 + f * yn * b];
  };
}

/** Brightness of the board face at (x, y) mm: segments, rings and the dark surround. */
function boardShade(x: number, y: number): number {
  const r = Math.hypot(x, y);
  if (r > 225) return 150; // wall
  if (r > R.doubleOut) return 25; // black surround
  if (r <= R.bull) return 60;
  if (r <= R.outerBull) return 120;
  const deg = ((Math.atan2(x, y) * 180) / Math.PI + 360 + 9) % 360, i = Math.floor(deg / 18);
  const dark = i % 2 === 0;
  const ring = r >= R.doubleIn || (r >= R.tripleIn && r <= R.tripleOut);
  void SEGMENTS;
  return ring ? (dark ? 70 : 125) : dark ? 22 : 215;
}

export interface SimDart { x: number; y: number; tiltX?: number; tiltY?: number; spin?: number; flight?: number }

/** Render the board (and darts) as seen by a camera. Every pixel is ray-cast onto the board, darts drawn on top. */
export function render(c: SimCam, darts: SimDart[] = [], noise = 0, seed = 1, light?: [number, number, number]): Gray {
  const w = c.w ?? 640, h = c.h ?? 480, f = c.f ?? 420, aim = c.aim ?? [0, 0, 0];
  const data = new Uint8Array(w * h);
  // Ray-cast the board plane (ignoring distortion for the background is fine: it's only the backdrop).
  const fwd = norm(sub(aim, c.pos));
  let right = norm(cross(fwd, c.upHint ?? [0, 1, 0])); let up = cross(right, fwd);
  const r = c.roll ?? 0;
  [right, up] = [norm([right[0] * Math.cos(r) + up[0] * Math.sin(r), right[1] * Math.cos(r) + up[1] * Math.sin(r), right[2] * Math.cos(r) + up[2] * Math.sin(r)]),
    norm([up[0] * Math.cos(r) - right[0] * Math.sin(r), up[1] * Math.cos(r) - right[1] * Math.sin(r), up[2] * Math.cos(r) - right[2] * Math.sin(r)])];
  const k = c.dist ?? 0;
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    let xn = (px - w / 2) / f, yn = (py - h / 2) / f;
    if (k) { const s = 1 + k * (xn * xn + yn * yn); xn *= s; yn *= s; } // rough inverse of the lens
    const dir: V3 = [fwd[0] + xn * right[0] - yn * up[0], fwd[1] + xn * right[1] - yn * up[1], fwd[2] + xn * right[2] - yn * up[2]];
    const t = -c.pos[2] / dir[2];
    data[py * w + px] = t > 0 ? boardShade(c.pos[0] + t * dir[0], c.pos[1] + t * dir[1]) : 100;
  }
  const proj = makeProjector(c);
  if (light) {
    // Shadows on the board: each dart point dropped onto the board along the light, darkened once.
    const shade = new Uint8Array(w * h);
    const onBoard = (p: V3): [number, number] | null => { const t = p[2] / -light[2]; return proj([p[0] + t * light[0], p[1] + t * light[1], 0]); };
    for (const d of darts) drawDart(shade, w, h, (p) => onBoard(p), d);
    for (let i = 0; i < data.length; i++) if (shade[i]) data[i] = Math.round(data[i] * 0.55);
  }
  for (const d of darts) drawDart(data, w, h, proj, d);
  if (noise) { let s = seed * 9301 + 49297; for (let i = 0; i < data.length; i++) { s = (s * 9301 + 49297) % 233280; data[i] = Math.max(0, Math.min(255, data[i] + Math.round(((s / 233280) - 0.5) * 2 * noise))); } }
  return { w, h, data };
}

/** Dart parts along its axis (mm from the board): point, barrel, shaft, flight. */
function drawDart(data: Uint8Array, w: number, h: number, proj: (p: V3) => [number, number] | null, d: SimDart) {
  const ax: V3 = norm([Math.sin(d.tiltX ?? 0), Math.sin(d.tiltY ?? 0.15), 1]);
  const side1 = norm(cross(ax, [0, 1, 0])), side2 = cross(ax, side1);
  const spin = d.spin ?? 0.4, fl = d.flight ?? 235;
  const parts: { from: number; to: number; rad: number; shade: number; flight?: boolean }[] = [
    { from: 0, to: 28, rad: 1.2, shade: 175 }, { from: 28, to: 75, rad: 3.5, shade: 105 },
    { from: 75, to: 108, rad: 2.2, shade: 245 }, { from: 100, to: 140, rad: 16, shade: fl, flight: true },
  ];
  const plot = (p: V3, shade: number) => {
    const q = proj(p); if (!q) return;
    const x = Math.round(q[0]), y = Math.round(q[1]);
    if (x >= 0 && x < w && y >= 0 && y < h) data[y * w + x] = shade;
  };
  for (const part of parts) for (let s = part.from; s <= part.to; s += 0.25) {
    const base: V3 = [d.x + ax[0] * s, d.y + ax[1] * s, ax[2] * s];
    if (part.flight) {
      const wd = part.rad * Math.min(1, (s - part.from) / 12); // flights widen from the shaft
      for (const a of [spin, spin + Math.PI / 2]) {
        const dir: V3 = [side1[0] * Math.cos(a) + side2[0] * Math.sin(a), side1[1] * Math.cos(a) + side2[1] * Math.sin(a), side1[2] * Math.cos(a) + side2[2] * Math.sin(a)];
        for (let t = -wd; t <= wd; t += 0.5) plot([base[0] + dir[0] * t, base[1] + dir[1] * t, base[2] + dir[2] * t], part.shade);
      }
    } else {
      for (let a = 0; a < 6.28; a += 0.3) for (let rr = 0; rr <= part.rad; rr += 0.6) plot([base[0] + rr * (side1[0] * Math.cos(a) + side2[0] * Math.sin(a)), base[1] + rr * (side1[1] * Math.cos(a) + side2[1] * Math.sin(a)), base[2] + rr * (side1[2] * Math.cos(a) + side2[2] * Math.sin(a))], part.shade);
    }
  }
}

export interface Rgba { w: number; h: number; data: Uint8ClampedArray }

/** Colour of a real-looking board at (x, y) mm: black and cream segments, red and green rings, black number ring, wooden wall. */
function boardColour(x: number, y: number): [number, number, number] {
  const r = Math.hypot(x, y);
  if (Math.hypot(x - 150, y + 260) < 28) return [205, 40, 45]; // a red logo on the surround
  if (r > 300) return [176, 124, 78]; // wooden wall
  if (r > 225) return [60, 60, 62]; // surround
  if (r > R.doubleOut) return [22, 22, 24]; // number ring
  if (r <= R.bull) return [200, 35, 40];
  if (r <= R.outerBull) return [30, 150, 70];
  const deg = ((Math.atan2(x, y) * 180) / Math.PI + 360 + 9) % 360, i = Math.floor(deg / 18), dark = i % 2 === 0;
  // Wires: thin silver lines between segments and round the rings.
  const off = Math.abs(((deg % 18) + 18) % 18 - 0) * (Math.PI / 180) * r, off2 = Math.abs(18 - (((deg % 18) + 18) % 18)) * (Math.PI / 180) * r;
  if (Math.min(off, off2) < 0.6 || [R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut, R.outerBull].some((w) => Math.abs(r - w) < 0.5)) return [150, 150, 150];
  const ring = r >= R.doubleIn || (r >= R.tripleIn && r <= R.tripleOut);
  return ring ? (dark ? [196, 38, 42] : [32, 145, 72]) : dark ? [24, 24, 26] : [222, 208, 172];
}

/** Render the empty board in colour, as a webcam would see it (lens bend, uneven light, noise). */
export function renderRGB(c: SimCam, noise = 0, seed = 1): Rgba {
  const w = c.w ?? 640, h = c.h ?? 480, f = c.f ?? 420, aim = c.aim ?? [0, 0, 0];
  const data = new Uint8ClampedArray(w * h * 4);
  const fwd = norm(sub(aim, c.pos));
  let right = norm(cross(fwd, c.upHint ?? [0, 1, 0])); let up = cross(right, fwd);
  const r = c.roll ?? 0;
  [right, up] = [norm([right[0] * Math.cos(r) + up[0] * Math.sin(r), right[1] * Math.cos(r) + up[1] * Math.sin(r), right[2] * Math.cos(r) + up[2] * Math.sin(r)]),
    norm([up[0] * Math.cos(r) - right[0] * Math.sin(r), up[1] * Math.cos(r) - right[1] * Math.sin(r), up[2] * Math.cos(r) - right[2] * Math.sin(r)])];
  const k = c.dist ?? 0;
  let s = seed * 9301 + 49297;
  const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280 - 0.5; };
  // 2x2 supersampling so edges are soft like a real picture.
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const acc = [0, 0, 0];
    for (const [ox, oy] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) {
      const xd = (px + 0.5 + ox - w / 2) / f, yd = (py + 0.5 + oy - h / 2) / f;
      let xn = xd, yn = yd;
      for (let it = 0; it < 8; it++) { const b = 1 - k * (xn * xn + yn * yn); xn = xd / b; yn = yd / b; } // exact inverse of makeProjector's lens
      const dir: V3 = [fwd[0] + xn * right[0] - yn * up[0], fwd[1] + xn * right[1] - yn * up[1], fwd[2] + xn * right[2] - yn * up[2]];
      const t = -c.pos[2] / dir[2];
      const col = t > 0 ? boardColour(c.pos[0] + t * dir[0], c.pos[1] + t * dir[1]) : [120, 120, 120];
      acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2];
    }
    const light = 0.7 + 0.3 * (px / w); // the LED ring lights one side more
    for (let ch = 0; ch < 3; ch++) data[(py * w + px) * 4 + ch] = (acc[ch] / 4) * light + (noise ? rand() * 2 * noise : 0);
    data[(py * w + px) * 4 + 3] = 255;
  }
  return { w, h, data };
}
