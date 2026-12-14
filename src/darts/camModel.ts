// Side-on camera model. Each camera sits roughly in the plane of the board face and looks across it,
// so a dart tip shows up at one horizontal pixel position u. That u fixes a line on the board;
// two or more cameras' lines cross at the dart.
export interface CamParams { cx: number; cy: number; phi: number; f: number; u0: number; k?: number } // k: lens barrel/pincushion term
export interface CalPoint { x: number; y: number; u: number }

/** Pixel column where a board point (mm) appears. */
export function project(c: CamParams, x: number, y: number): number {
  const a = Math.atan2(y - c.cy, x - c.cx) - c.phi;
  const w = Math.atan2(Math.sin(a), Math.cos(a));
  const t = Math.tan(w);
  return c.u0 + c.f * t * (1 + (c.k ?? 0) * t * t);
}

/** The ray on the board for pixel column u: origin and unit direction. */
export function ray(c: CamParams, u: number) {
  // Undo the lens term: solve t (1 + k t^2) = (u - u0) / f by Newton's method.
  const m = (u - c.u0) / c.f, k = c.k ?? 0;
  let t = m;
  for (let i = 0; i < 8 && k; i++) t -= (t + k * t * t * t - m) / (1 + 3 * k * t * t);
  const a = c.phi + Math.atan(t);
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
const vec = (c: CamParams) => [c.cx, c.cy, c.phi, c.f, c.u0, c.k ?? 0];
const cam = (v: number[]): CamParams => ({ cx: v[0], cy: v[1], phi: v[2], f: v[3], u0: v[4], k: v[5] });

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
function lm(start: CamParams, pts: CalPoint[], nFree: 4 | 5 | 6): { c: CamParams; err: number } {
  let v = vec(start), lambda = 1e-2, r = residuals(cam(v), pts), cost = sse(r);
  const steps = [1e-3, 1e-3, 1e-6, 1e-3, 1e-3, 1e-4];
  const n = nFree;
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
      if (Math.abs(v2[3]) <= 10 || Math.abs(v2[5]) > 0.6) { lambda *= 10; continue; }
      const r2 = residuals(cam(v2), pts), c2 = sse(r2);
      if (c2 < cost) { const gain = cost - c2; v = v2; r = r2; cost = c2; lambda = Math.max(1e-7, lambda / 3); improved = true; if (gain < 1e-10) return { c: cam(v), err: Math.sqrt(cost / pts.length) }; }
      else lambda *= 10;
    }
    if (!improved) break;
  }
  return { c: cam(v), err: Math.sqrt(cost / pts.length) };
}

/** Fit a camera from calibration darts. Tries starting guesses all round the board and keeps the best. */
function fitAll(pts: CalPoint[], imageWidth: number, keep?: { c: CamParams; err: number }[]): { c: CamParams; err: number } {
  let best: { c: CamParams; err: number } | null = null;
  for (let deg = 0; deg < 360; deg += 15) {
    for (const dist of [300, 450, 650]) {
      const a = (deg * Math.PI) / 180;
      const cx = Math.cos(a) * dist, cy = Math.sin(a) * dist;
      for (const flip of [1, -1]) {
        const start: CamParams = { cx, cy, phi: Math.atan2(-cy, -cx), f: flip * imageWidth * 0.9, u0: imageWidth / 2, k: 0 };
        const pre = lm(start, pts, 4);
        let fit = pts.length >= 6 ? lm(pre.c, pts, 5) : pre;
        if (pts.length >= 8) fit = lm(fit.c, pts, 6); // lens term only with enough darts
        keep?.push(pre);
        if (!best || fit.err < best.err) best = fit;
      }
    }
  }
  return best!;
}

/**
 * Fit a camera from calibration darts. One badly placed or badly seen dart can wreck the fit,
 * so the worst dart is dropped (and reported) when it is far worse than the rest.
 */
export function calibrateCamera(pts: CalPoint[], imageWidth: number): { params: CamParams; rmsPx: number; dropped: number[] } {
  if (pts.length < 4) throw new Error('Need at least 4 calibration darts seen by this camera');
  let use = pts.map((p, i) => ({ ...p, i }));
  const dropped: number[] = [];
  const starts: { c: CamParams; err: number }[] = [];
  let best = fitAll(use, imageWidth, starts);
  for (let round = 0; round < 2 && use.length > 6 && best.err > 1.5; round++) {
    // Leave-one-out: how far is each dart from the best fit made without it? A bad dart can pull the
    // full fit into the wrong place, so refit from several of the best starting points.
    const n = use.length >= 8 ? 6 : 5;
    const seeds = [best, ...starts.sort((a, b) => a.err - b.err).filter((_, i) => i % 3 === 0).slice(0, 12)];
    const loo = use.map((p, j) => {
      const rest = use.filter((_, q) => q !== j);
      let f: { c: CamParams; err: number } | null = null;
      for (const sd of seeds) { const g = lm(lm(sd.c, rest, 5).c, rest, n); if (!f || g.err < f.err) f = g; }
      return Math.abs(project(f!.c, p.x, p.y) - p.u) / Math.max(0.3, f!.err);
    });
    const worst = loo.indexOf(Math.max(...loo));
    const med = [...loo].sort((a, b) => a - b)[loo.length >> 1];
    if (loo[worst] < Math.max(8, med * 5)) break;
    dropped.push(use[worst].i);
    use = use.filter((_, j) => j !== worst);
    best = fitAll(use, imageWidth);
  }
  return { params: best.c, rmsPx: best.err, dropped };
}

/** Best guess of a dart from each camera's pixel column: if the cameras disagree, trust the pair that agrees. */
export function locate(cams: { params: CamParams; u: number }[]): { x: number; y: number; spread: number } | null {
  const all = intersect(cams.map((c) => ray(c.params, c.u)));
  if (!all || cams.length < 3 || all.spread < 4) return all;
  let best = all;
  for (let skip = 0; skip < cams.length; skip++) {
    const p = intersect(cams.filter((_, i) => i !== skip).map((c) => ray(c.params, c.u)));
    if (p && p.spread < best.spread && Math.hypot(p.x, p.y) < 240) best = p;
  }
  return best;
}
