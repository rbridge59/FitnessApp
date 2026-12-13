// Side-on camera model. Each camera sits roughly in the plane of the board face and looks across it,
// so a dart tip shows up at one horizontal pixel position u. That u fixes a line on the board;
// two or more cameras' lines cross at the dart.
export interface CamParams { cx: number; cy: number; phi: number; f: number; u0: number }
export interface CalPoint { x: number; y: number; u: number }

/** Pixel column where a board point (mm) appears. */
export function project(c: CamParams, x: number, y: number): number {
  const a = Math.atan2(y - c.cy, x - c.cx) - c.phi;
  const w = Math.atan2(Math.sin(a), Math.cos(a));
  return c.u0 + c.f * Math.tan(w);
}

/** The ray on the board for pixel column u: origin and unit direction. */
export function ray(c: CamParams, u: number) {
  const a = c.phi + Math.atan((u - c.u0) / c.f);
  return { ox: c.cx, oy: c.cy, dx: Math.cos(a), dy: Math.sin(a) };
}

/** Least-squares crossing point of 2+ rays. */
export function intersect(rays: { ox: number; oy: number; dx: number; dy: number }[]): { x: number; y: number; spread: number } | null {
  if (rays.length < 2) return null;
  let a = 0, b = 0, d = 0, e = 0, f = 0;
  for (const r of rays) {
    // (I - d d^T)
    const m11 = 1 - r.dx * r.dx, m12 = -r.dx * r.dy, m22 = 1 - r.dy * r.dy;
    a += m11; b += m12; d += m22;
    e += m11 * r.ox + m12 * r.oy; f += m12 * r.ox + m22 * r.oy;
  }
  const det = a * d - b * b;
  if (Math.abs(det) < 1e-9) return null;
  const x = (e * d - b * f) / det, y = (a * f - b * e) / det;
  // Spread: largest perpendicular distance of the point from any ray (mm). Big = cameras disagree.
  const spread = Math.max(...rays.map((r) => Math.abs((x - r.ox) * r.dy - (y - r.oy) * r.dx)));
  return { x, y, spread };
}

function residuals(c: CamParams, pts: CalPoint[]) { return pts.map((p) => project(c, p.x, p.y) - p.u); }
const sse = (r: number[]) => r.reduce((s, v) => s + v * v, 0);
const vec = (c: CamParams) => [c.cx, c.cy, c.phi, c.f, c.u0];
const cam = (v: number[]): CamParams => ({ cx: v[0], cy: v[1], phi: v[2], f: v[3], u0: v[4] });

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    if (Math.abs(M[p][i]) < 1e-12) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let k = i + 1; k < n; k++) { const t = M[k][i] / M[i][i]; for (let j = i; j <= n; j++) M[k][j] -= t * M[i][j]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
  return x;
}

/** Levenberg–Marquardt fit of one camera from a start guess. */
function lm(start: CamParams, pts: CalPoint[], fixU0: boolean): { c: CamParams; err: number } {
  let v = vec(start), lambda = 1e-2, r = residuals(cam(v), pts), cost = sse(r);
  const steps = [1e-3, 1e-3, 1e-6, 1e-3, 1e-3];
  const n = fixU0 ? 4 : 5;
  for (let it = 0; it < 200; it++) {
    const J = pts.map(() => new Array(n).fill(0));
    for (let k = 0; k < n; k++) {
      const v2 = [...v]; v2[k] += steps[k] * Math.max(1, Math.abs(v[k]));
      const r2 = residuals(cam(v2), pts);
      for (let i = 0; i < pts.length; i++) J[i][k] = (r2[i] - r[i]) / (v2[k] - v[k]);
    }
    const JtJ = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => J.reduce((s, row) => s + row[a] * row[b], 0)));
    const Jtr = Array.from({ length: n }, (_, a) => J.reduce((s, row, i) => s + row[a] * r[i], 0));
    let improved = false;
    for (let tries = 0; tries < 8 && !improved; tries++) {
      const A = JtJ.map((row, a) => row.map((x, b) => (a === b ? x * (1 + lambda) + 1e-9 : x)));
      const delta = solve(A, Jtr.map((x) => -x));
      if (!delta) { lambda *= 10; continue; }
      const v2 = [...v]; for (let k = 0; k < n; k++) v2[k] += delta[k];
      if (v2[3] <= 10) { lambda *= 10; continue; }
      const r2 = residuals(cam(v2), pts), c2 = sse(r2);
      if (c2 < cost) { const gain = cost - c2; v = v2; r = r2; cost = c2; lambda = Math.max(1e-7, lambda / 3); improved = true; if (gain < 1e-10) return { c: cam(v), err: Math.sqrt(cost / pts.length) }; }
      else lambda *= 10;
    }
    if (!improved) break;
  }
  return { c: cam(v), err: Math.sqrt(cost / pts.length) };
}

/** Fit a camera from calibration darts. Tries starting guesses all round the board and keeps the best. */
export function calibrateCamera(pts: CalPoint[], imageWidth: number): { params: CamParams; rmsPx: number } {
  if (pts.length < 4) throw new Error('Need at least 4 calibration darts seen by this camera');
  let best: { c: CamParams; err: number } | null = null;
  for (let deg = 0; deg < 360; deg += 20) {
    for (const dist of [350, 550]) {
      const a = (deg * Math.PI) / 180;
      const cx = Math.cos(a) * dist, cy = Math.sin(a) * dist;
      for (const flip of [1, -1]) {
        const start: CamParams = { cx, cy, phi: Math.atan2(-cy, -cx), f: flip * imageWidth * 0.9, u0: imageWidth / 2 };
        const pre = lm(start, pts, true);
        const fit = pts.length >= 5 ? lm(pre.c, pts, false) : pre;
        if (!best || fit.err < best.err) best = fit;
      }
    }
  }
  return { params: best!.c, rmsPx: best!.err };
}
