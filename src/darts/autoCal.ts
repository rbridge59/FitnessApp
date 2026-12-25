// Automatic board-point calibration: find the board in a colour picture of the empty board from its red and
// green rings, then measure where every wire and ring edge is. No clicking: only which segment is the 20 is
// left over, because the board looks the same turned by two segments.
import { calibrateFromBoard, projectUV, boardPointAt, type BoardPoint, type CamParams } from './camModel';
import { R } from './board';

export interface Rgba { w: number; h: number; data: Uint8ClampedArray | Uint8Array }

export interface AutoCal {
  /** Measured points. Board angles count from the first red-to-green wire found, so the 20 may be elsewhere: see orient(). */
  pts: BoardPoint[];
  params: CamParams;
  rmsPx: number;
  /** How many of the 20 wires were found on the double ring. */
  wires: number;
}

const deg = Math.PI / 180;
const polar = (a: number, r: number) => ({ x: Math.sin(a * deg) * r, y: Math.cos(a * deg) * r });

/** Redness (positive) or greenness (negative) of a pixel, 0 for black, cream, wood and grey. */
function hue(img: Rgba, u: number, v: number): number {
  const x = Math.round(u), y = Math.round(v);
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return 0;
  const i = (y * img.w + x) * 4, r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
  if (c < 22 || c < 0.28 * mx) return 0; // black, cream, grey, white, dull wood
  // Hue in degrees: red near 0, green near 120 (under LED light it can lean towards blue).
  const h = mx === r ? (60 * (g - b)) / c : mx === g ? 60 * ((b - r) / c) + 120 : 60 * ((r - g) / c) + 240;
  const hd = ((h % 360) + 360) % 360;
  if (hd >= 335 || hd <= 14) return c; // red (orange wood is above 20)
  if (hd >= 80 && hd <= 175) return -c; // green
  return 0;
}
/** Bilinear colour strength (red or green, any sign): soft edges give sub-pixel crossings. */
function strength(img: Rgba, u: number, v: number): number {
  const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
  const s = (x: number, y: number) => Math.abs(hue(img, x, y));
  return s(x0, y0) * (1 - fx) * (1 - fy) + s(x0 + 1, y0) * fx * (1 - fy) + s(x0, y0 + 1) * (1 - fx) * fy + s(x0 + 1, y0 + 1) * fx * fy;
}
function signed(img: Rgba, u: number, v: number): number {
  const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
  return hue(img, x0, y0) * (1 - fx) * (1 - fy) + hue(img, x0 + 1, y0) * fx * (1 - fy) + hue(img, x0, y0 + 1) * (1 - fx) * fy + hue(img, x0 + 1, y0 + 1) * fx * fy;
}

/** Coloured blobs, biggest first (4-connected). */
function blobs(img: Rgba): { n: number; px: Int32Array }[] {
  const { w, h } = img, lab = new Int32Array(w * h).fill(-1), out: { n: number; px: Int32Array }[] = [];
  const on = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) on[y * w + x] = hue(img, x, y) ? 1 : 0;
  // Wires split the rings into pieces: join pieces within 2 px of each other, but keep only truly coloured pixels.
  const tmp = new Uint8Array(w * h), joined = new Uint8Array(w * h), D = 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let d = -D; d <= D && !m; d++) { const xx = x + d; if (xx >= 0 && xx < w) m = on[y * w + xx]; } tmp[y * w + x] = m; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let d = -D; d <= D && !m; d++) { const yy = y + d; if (yy >= 0 && yy < h) m = tmp[yy * w + x]; } joined[y * w + x] = m; }
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!joined[s] || lab[s] >= 0) continue;
    const id = out.length, list: number[] = []; lab[s] = id; stack.push(s);
    while (stack.length) {
      const p = stack.pop()!; if (on[p]) list.push(p);
      const x = p % w, y = (p / w) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && joined[q] && lab[q] < 0) { lab[q] = id; stack.push(q); }
    }
    out.push({ n: list.length, px: Int32Array.from(list) });
  }
  return out.sort((a, b) => b.n - a.n);
}

/** Least-squares ellipse through points: centre and the matrix M taking the unit circle onto it. */
function fitEllipse(pts: [number, number][]): { cx: number; cy: number; M: number[] } | null {
  if (pts.length < 8) return null;
  const mx = pts.reduce((t, p) => t + p[0], 0) / pts.length, my = pts.reduce((t, p) => t + p[1], 0) / pts.length;
  const sc = Math.sqrt(pts.reduce((t, p) => t + (p[0] - mx) ** 2 + (p[1] - my) ** 2, 0) / pts.length) || 1;
  // A x^2 + B xy + C y^2 + D x + E y = 1, in centred and scaled coordinates.
  const N = 5, AtA = Array.from({ length: N }, () => new Array(N).fill(0)), Atb = new Array(N).fill(0);
  for (const p of pts) {
    const x = (p[0] - mx) / sc, y = (p[1] - my) / sc, row = [x * x, x * y, y * y, x, y];
    for (let a = 0; a < N; a++) { Atb[a] += row[a]; for (let b = 0; b < N; b++) AtA[a][b] += row[a] * row[b]; }
  }
  const q = solve(AtA, Atb); if (!q) return null;
  const [A, B, C, D, E] = q;
  const det = 4 * A * C - B * B; if (det <= 0) return null; // not an ellipse
  const x0 = (B * E - 2 * C * D) / det, y0 = (B * D - 2 * A * E) / det;
  const k = 1 + A * x0 * x0 + B * x0 * y0 + C * y0 * y0 + D * x0 + E * y0; if (k <= 0) return null;
  // Points satisfy [x y] Q [x y]^T = k with Q = [[A, B/2], [B/2, C]]: M = Q^-1/2 * sqrt(k).
  const t = 0.5 * Math.atan2(B, A - C), c = Math.cos(t), s = Math.sin(t);
  const l1 = A * c * c + B * c * s + C * s * s, l2 = A * s * s - B * c * s + C * c * c; if (l1 <= 0 || l2 <= 0) return null;
  const a1 = Math.sqrt(k / l1) * sc, a2 = Math.sqrt(k / l2) * sc;
  return { cx: mx + x0 * sc, cy: my + y0 * sc, M: [c * a1, -s * a2, s * a1, c * a2] };
}

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/**
 * Red/green changes going clockwise round a curve. at(a) gives the picture point for angle a (degrees).
 * Returns each change's angle and direction (true = red to green).
 */
function changes(img: Rgba, at: (a: number) => [number, number] | null, step = 0.25): { a: number; rg: boolean; uv: [number, number] }[] {
  const n = Math.round(360 / step), vals: (number | null)[] = [];
  for (let k = 0; k < n; k++) { const p = at(k * step); vals.push(p ? signed(img, p[0], p[1]) : null); }
  const out: { a: number; rg: boolean; uv: [number, number] }[] = [];
  // Walk round; remember the last clearly coloured sample, and mark a change when the colour flips within 6 degrees.
  let last = -1;
  const strong = (x: number | null) => x !== null && Math.abs(x) > 15;
  let start = vals.findIndex(strong); if (start < 0) return out;
  last = start;
  for (let s = 1; s <= n; s++) {
    const k = (start + s) % n, x = vals[k];
    if (!strong(x)) continue;
    const y = vals[last]!;
    if (Math.sign(x!) !== Math.sign(y)) {
      const gap = ((k - last + n) % n) * step;
      if (gap < 6) {
        // Sub-sample: the wire is midway between the last sample of one colour and the first of the other.
        const a = (last * step + gap / 2) % 360, uv = at(a);
        if (uv) out.push({ a, rg: y > 0, uv });
      }
    }
    last = k;
  }
  return out.sort((p, q) => p.a - q.a);
}

/** Find where a radial line crosses the edge of a coloured ring (r0 inside the ring, r1 outside). Returns the crossing radius. */
function edge(img: Rgba, at: (r: number) => [number, number] | null, r0: number, r1: number): number | null {
  const n = 60, vals: number[] = [];
  for (let k = 0; k <= n; k++) { const p = at(r0 + ((r1 - r0) * k) / n); if (!p) return null; vals.push(strength(img, p[0], p[1])); }
  const inside = vals[0], outside = Math.min(...vals.slice(n - 10));
  if (inside < 30 || inside - outside < 25) return null;
  const half = (inside + outside) / 2;
  for (let k = 1; k <= n; k++) if (vals[k] < half) {
    const f = (vals[k - 1] - half) / (vals[k - 1] - vals[k]);
    return r0 + ((r1 - r0) * (k - 1 + f)) / n;
  }
  return null;
}

/** Label red/green changes with wire numbers (wire i is between segment i and i+1, clockwise from the 20). */
function label(ch: { a: number; rg: boolean }[], base: number): number[] {
  // Red-to-green clockwise happens on even wires. Number the first one 0 (or base), then count on by angle.
  const out: number[] = [];
  let prevA = 0, prevI = 0;
  ch.forEach((c, k) => {
    if (k === 0) { prevI = c.rg ? base : base + 1; prevA = c.a; out.push(prevI); return; }
    let i = prevI + Math.max(1, Math.round((c.a - prevA) / 18));
    if ((i % 2 === 0) !== c.rg) i += (c.a - prevA) / 18 > i - prevI ? 1 : -1; // parity: fix up by one wire
    if (i <= prevI) i = prevI + 2;
    out.push(i); prevI = i; prevA = c.a;
  });
  return out;
}

/** Measure every wire and ring edge through the current fit, in the board's own frame. */
function measure(img: Rgba, p: CamParams): BoardPoint[] {
  const pts: BoardPoint[] = [];
  const pt = (x: number, y: number) => projectUV(p, x, y);
  // Wires, crossing the middle of the double and treble rings.
  for (const r of [(R.doubleIn + R.doubleOut) / 2, (R.tripleIn + R.tripleOut) / 2]) {
    const ch = changes(img, (a) => { const b = polar(a, r); return pt(b.x, b.y); });
    for (const c of ch) {
      // Nearest wire with the right colour order.
      let i = Math.round((c.a - 9) / 18); if ((((i % 2) + 2) % 2 === 0) !== c.rg) i += c.a - 9 - i * 18 > 0 ? 1 : -1;
      const wa = 9 + i * 18; if (Math.abs(wa - c.a) > 6) continue;
      const b = polar(wa, r); pts.push({ x: b.x, y: b.y, u: c.uv[0], v: c.uv[1] });
    }
  }
  // Ring edges, across the middle of each segment.
  for (let i = 0; i < 20; i++) {
    const a = i * 18, ray = (r: number) => { const b = polar(a, r); return pt(b.x, b.y); };
    for (const [mid, to, rr] of [[166, 182, R.doubleOut], [166, 150, R.doubleIn], [103, 115, R.tripleOut], [103, 91, R.tripleIn]] as const) {
      const e = edge(img, ray, mid, to); if (e === null || Math.abs(e - rr) > 5) continue;
      const q = ray(e)!, b = polar(a, rr); pts.push({ x: b.x, y: b.y, u: q[0], v: q[1] });
    }
  }
  return pts;
}

/** Find the board in a picture of the empty board. Throws with a plain message if it can't. */
export function autoCalibrate(img: Rgba): AutoCal {
  const tried: string[] = [];
  let best: AutoCal | null = null;
  for (const blob of blobs(img).slice(0, 4)) {
    if (blob.n < 200) break;
    // The double ring is the biggest red-and-green ring: take its outer edge.
    let mx = 0, my = 0; for (const p of blob.px) { mx += p % img.w; my += (p / img.w) | 0; } mx /= blob.n; my /= blob.n;
    const far = new Float64Array(360).fill(-1), farP: [number, number][] = new Array(360);
    for (const p of blob.px) {
      const x = p % img.w, y = (p / img.w) | 0, a = Math.floor(((Math.atan2(y - my, x - mx) / deg) + 360) % 360), d = Math.hypot(x - mx, y - my);
      if (d > far[a]) { far[a] = d; farP[a] = [x + 0.5, y + 0.5]; }
    }
    let edgePts = farP.filter((_, a) => far[a] > 0);
    if (edgePts.length < 200) { tried.push('ring only partly seen'); continue; }
    let el = fitEllipse(edgePts);
    // Drop points well off the ellipse (a dart, a logo touching the ring), then fit again.
    for (let round = 0; round < 2 && el; round++) {
      const e = el, inv = invert(e.M); if (!inv) { el = null; break; }
      const res = edgePts.map((q) => { const x = q[0] - e.cx, y = q[1] - e.cy; return Math.abs(Math.hypot(inv[0] * x + inv[1] * y, inv[2] * x + inv[3] * y) - 1); });
      const med = [...res].sort((a, b) => a - b)[res.length >> 1];
      edgePts = edgePts.filter((_, k) => res[k] < Math.max(0.02, 3 * med));
      el = fitEllipse(edgePts);
    }
    if (!el) { tried.push('no ellipse'); continue; }
    const e = el;
    // Unit circle -> picture. Board y is up, picture y down: board (x, y) on the outer double wire is (x, -y)/170.
    const onEllipse = (a: number, r: number): [number, number] => {
      const b = polar(a, r / R.doubleOut), X = b.x, Y = -b.y;
      return [e.cx + e.M[0] * X + e.M[1] * Y, e.cy + e.M[2] * X + e.M[3] * Y];
    };
    // A camera in front of the board never sees it mirrored, so clockwise on the board is clockwise in the picture.
    let start: BoardPoint[] = [], wires = 0;
    {
      // The ellipse is only roughly the ring (the near side looks bigger): look a little in and out for the colour.
      const at = (a: number): [number, number] => {
        let best: [number, number] = onEllipse(a, 166), bs = -1;
        for (let r = 140; r <= 176; r += 2) { const q = onEllipse(a, r), st = strength(img, q[0], q[1]); if (st > bs) { bs = st; best = q; } }
        return best;
      };
      const ch = changes(img, at);
      if (ch.length >= 8) {
        const lab = label(ch, 0);
        start = ch.map((c, k) => { const b = polar(9 + lab[k] * 18, 166); return { x: b.x, y: b.y, u: c.uv[0], v: c.uv[1] }; });
        wires = ch.length;
      }
    }
    if (start.length < 8) { tried.push('wires not found'); continue; }
    let fit: ReturnType<typeof calibrateFromBoard>, pts = start;
    try { fit = calibrateFromBoard(start, img.w, img.h); } catch { tried.push('wires out of order'); continue; }
    // Measure through the fit, refit, and repeat: each round the curves sit closer to the real rings.
    for (let round = 0; round < 4; round++) {
      const m = measure(img, fit.params); if (m.length < 12) break;
      try { const f = calibrateFromBoard(m, img.w, img.h); pts = m; fit = f; } catch { break; }
    }
    // Drop points far from the fit (a wire hidden by a dart, a reflection) and fit once more.
    const med = [...fit.err].sort((a, b) => a - b)[fit.err.length >> 1];
    const keep = pts.filter((_, k) => fit.err[k] < Math.max(1.5, 3 * med));
    if (keep.length >= 12 && keep.length < pts.length) { pts = keep; fit = calibrateFromBoard(pts, img.w, img.h); }
    const dw = pts.filter((p) => Math.abs(Math.hypot(p.x, p.y) - 166) < 0.5).length;
    const res: AutoCal = { pts, params: fit.params, rmsPx: fit.rmsPx, wires: Math.max(dw, wires) };
    if (!best || res.pts.length > best.pts.length * 1.2 || (res.pts.length >= best.pts.length * 0.8 && res.rmsPx < best.rmsPx)) best = res;
    if (res.pts.length >= 80 && res.rmsPx < 1.5) break;
  }
  if (!best || best.pts.length < 20) throw new Error("Couldn't find the board's red and green rings in this picture. Take the darts out, make sure the whole board is in view and lit, then try again.");
  return best;
}

function invert(M: number[]): number[] | null {
  const d = M[0] * M[3] - M[1] * M[2]; if (Math.abs(d) < 1e-12) return null;
  return [M[3] / d, -M[1] / d, -M[2] / d, M[0] / d];
}

/** Turn the measured points so segment `seg` (counted clockwise in the measured frame, even only) becomes the 20, and refit. */
export function orient(cal: AutoCal, seg: number, w: number, h: number): AutoCal {
  const t = -seg * 18 * deg, c = Math.cos(t), s = Math.sin(t);
  const pts = cal.pts.map((p) => ({ ...p, x: p.x * c + p.y * s, y: -p.x * s + p.y * c }));
  const f = calibrateFromBoard(pts, w, h);
  return { ...cal, pts, params: f.params, rmsPx: f.rmsPx };
}

/** Which segment (0-19 clockwise from the measured frame's top) a picture point is in, or null off the board. */
export function segmentAt(p: CamParams, u: number, v: number): number | null {
  const b = boardPointAt(p, u, v); if (!b) return null;
  const r = Math.hypot(b.x, b.y); if (r < R.outerBull || r > R.doubleOut + 20) return null;
  return Math.floor((((Math.atan2(b.x, b.y) / deg) + 360 + 9) % 360) / 18);
}

/** The even segment nearest to a tap: the 20 is black, so it is always an even turn of the measured frame. */
export function twentyFromTap(cal: AutoCal, u: number, v: number): number | null {
  const s = segmentAt(cal.params, u, v); if (s === null) return null;
  return s % 2 === 0 ? s : null;
}

/** Guess the 20 from an older calibration of the same camera: where the old fit put the 20. */
export function twentyFromOld(cal: AutoCal, old: CamParams | undefined): number | null {
  if (!old?.hv) return null;
  const q = projectUV(old, 0, 135); if (!q) return null;
  const s = segmentAt(cal.params, q[0], q[1]); if (s === null) return null;
  return s % 2 === 0 ? s : (s + 1) % 20;
}
