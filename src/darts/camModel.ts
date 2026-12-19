// Side-on camera model. Each camera sits roughly in the plane of the board face and looks across it,
// so a dart tip shows up at one horizontal pixel position u. That u fixes a line on the board;
// two or more cameras' lines cross at the dart.
// k: lens barrel/pincushion term. h: when set, a general camera at any angle (e.g. in front of the board
// looking at it), where u = (h0 x + h1 y + h2) / (h3 x + h4 y + 1); the side-on numbers are then unused.
// dk: wide-angle lens bend, removed from the tip's (u, v) before the general model is used; iw/ih: picture size.
// hv: set by board-point calibration, the row part of the camera's full view of the board, so with h it maps
// a board point to (u, v): v = (hv0 x + hv1 y + hv2) / (h3 x + h4 y + 1). One camera can then place a dart alone.
export interface CamParams { cx: number; cy: number; phi: number; f: number; u0: number; k?: number; h?: number[]; hv?: number[]; dk?: number; iw?: number; ih?: number }
export interface CalPoint { x: number; y: number; u: number; v?: number }

/** Straighten a tip's pixel column for a bent (wide-angle) lens. Needs the tip's row v too. */
export function straighten(dk: number, iw: number, ih: number, u: number, v: number): number {
  const half = iw / 2, x = (u - half) / half, y = (v - ih / 2) / half;
  return half + (u - half) * (1 + dk * (x * x + y * y));
}
/** The ray for a tip seen at (u, v), allowing for the lens. */
export function rayAt(c: CamParams, u: number, v: number | null | undefined) {
  return ray(c, c.dk && c.iw && c.ih && v !== null && v !== undefined ? straighten(c.dk, c.iw, c.ih, u, v) : u);
}

/** Pixel column where a board point (mm) appears. */
export function project(c: CamParams, x: number, y: number): number {
  if (c.h) { const h = c.h; return (h[0] * x + h[1] * y + h[2]) / (h[3] * x + h[4] * y + 1); }
  const a = Math.atan2(y - c.cy, x - c.cx) - c.phi;
  const w = Math.atan2(Math.sin(a), Math.cos(a));
  const t = Math.tan(w);
  return c.u0 + c.f * t * (1 + (c.k ?? 0) * t * t);
}

/** The ray on the board for pixel column u: origin and unit direction. */
export function ray(c: CamParams, u: number) {
  if (c.h) {
    // The board points that show up at column u lie on the line a x + b y + d = 0.
    const h = c.h, a = h[0] - u * h[3], b = h[1] - u * h[4], d = h[2] - u, n = Math.hypot(a, b) || 1e-9;
    return { ox: (-d * a) / (n * n), oy: (-d * b) / (n * n), dx: -b / n, dy: a / n };
  }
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

/** Fit a general (any angle) camera: a linear solve, then refined on pixel error. */
export function fitGeneral(pts: CalPoint[]): { c: CamParams; err: number } | null {
  if (pts.length < 5) return null;
  const S = 170; // work in board radii so the numbers stay well scaled
  const rows = pts.map((p) => { const x = p.x / S, y = p.y / S; return [x, y, 1, -p.u * x, -p.u * y]; });
  const AtA = Array.from({ length: 5 }, (_, a) => Array.from({ length: 5 }, (_, b) => rows.reduce((t, r) => t + r[a] * r[b], 0) + (a === b ? 1e-9 : 0)));
  const Atb = Array.from({ length: 5 }, (_, a) => rows.reduce((t, r, i) => t + r[a] * pts[i].u, 0));
  const g0 = solve(AtA, Atb); if (!g0) return null;
  let g: number[] = g0;
  const res = (v: number[]) => pts.map((p) => { const x = p.x / S, y = p.y / S; return (v[0] * x + v[1] * y + v[2]) / (v[3] * x + v[4] * y + 1) - p.u; });
  let r = res(g), cost = sse(r), lambda = 1e-3;
  for (let it = 0; it < 100; it++) {
    const J = pts.map(() => new Array(5).fill(0));
    for (let k = 0; k < 5; k++) { const v2 = [...g]; const st = 1e-6 * Math.max(1, Math.abs(g[k])); v2[k] += st; const r2 = res(v2); for (let i = 0; i < pts.length; i++) J[i][k] = (r2[i] - r[i]) / st; }
    const JtJ = Array.from({ length: 5 }, (_, a) => Array.from({ length: 5 }, (_, b) => J.reduce((t, row) => t + row[a] * row[b], 0)));
    const Jtr = Array.from({ length: 5 }, (_, a) => J.reduce((t, row, i) => t + row[a] * r[i], 0));
    let ok = false;
    for (let tries = 0; tries < 8 && !ok; tries++) {
      const d = solve(JtJ.map((row, a) => row.map((x, b) => (a === b ? x * (1 + lambda) + 1e-12 : x))), Jtr.map((x) => -x));
      if (!d) { lambda *= 10; continue; }
      const v2: number[] = g.map((x, k) => x + d[k]), r2 = res(v2), c2 = sse(r2);
      if (Number.isFinite(c2) && c2 < cost) { const gain = cost - c2; g = v2; r = r2; cost = c2; lambda = Math.max(1e-9, lambda / 3); ok = true; if (gain < 1e-12) it = 1e9; }
      else lambda *= 10;
    }
    if (!ok) break;
  }
  // Every dart must be on the camera's side of its horizon (same sign of the denominator).
  const den = pts.map((p) => g[3] * p.x / S + g[4] * p.y / S + 1);
  if (!den.every((d) => d > 0.05)) return null;
  return { c: { cx: 0, cy: 0, phi: 0, f: 1, u0: 0, h: [g[0] / S, g[1] / S, g[2], g[3] / S, g[4] / S] }, err: Math.sqrt(cost / pts.length) };
}

/** The any-angle model, also trying a range of lens bends when the tips' rows are known. */
function fitGeneralLens(pts: CalPoint[], imageWidth: number, imageHeight?: number, onlyDk?: number): { c: CamParams; err: number } | null {
  let best = onlyDk === undefined ? fitGeneral(pts) : null;
  if (!imageHeight || pts.length < 8 || !pts.every((p) => p.v !== undefined)) return best;
  const plainErr = best?.err ?? Infinity;
  const ks = onlyDk !== undefined ? [onlyDk] : Array.from({ length: 25 }, (_, i) => Math.round((-0.2 + i * 0.05) * 100) / 100).filter((k) => k !== 0);
  let lensBest: { c: CamParams; err: number } | null = null;
  for (const dk of ks) {
    const g = fitGeneral(pts.map((p) => ({ ...p, u: straighten(dk, imageWidth, imageHeight, p.u, p.v!) })));
    if (g && (!lensBest || g.err < lensBest.err)) lensBest = { c: { ...g.c, dk, iw: imageWidth, ih: imageHeight }, err: g.err };
  }
  // Only use a lens bend when it clearly helps (it is one more thing to fit).
  if (lensBest && (onlyDk !== undefined || lensBest.err < plainErr * 0.85)) best = lensBest;
  return best;
}

/** Best of the side-on model and the any-angle model. */
function fitBest(pts: CalPoint[], imageWidth: number, keep?: { c: CamParams; err: number }[], imageHeight?: number): { c: CamParams; err: number } {
  const side = fitAll(pts, imageWidth, keep);
  const gen = fitGeneralLens(pts, imageWidth, imageHeight);
  return gen && gen.err < side.err ? gen : side;
}
const measured = (c: CamParams, p: CalPoint) => (c.dk && c.iw && c.ih && p.v !== undefined ? straighten(c.dk, c.iw, c.ih, p.u, p.v) : p.u);

/**
 * Fit a camera from calibration darts. One badly placed or badly seen dart can wreck the fit,
 * so the worst dart is dropped (and reported) when it is far worse than the rest.
 */
export function calibrateCamera(pts: CalPoint[], imageWidth: number, imageHeight?: number): { params: CamParams; rmsPx: number; dropped: number[] } {
  if (pts.length < 4) throw new Error('Need at least 4 calibration darts seen by this camera');
  let use = pts.map((p, i) => ({ ...p, i }));
  const dropped: number[] = [];
  const starts: { c: CamParams; err: number }[] = [];
  let best = fitBest(use, imageWidth, starts, imageHeight);
  for (let round = 0; round < 2 && use.length > 6 && best.err > 1.5; round++) {
    // Leave-one-out: how far is each dart from the best fit made without it? A bad dart can pull the
    // full fit into the wrong place, so refit from several of the best starting points.
    const n = use.length >= 8 ? 6 : 5;
    const seeds = [best, ...starts.sort((a, b) => a.err - b.err).filter((_, i) => i % 3 === 0).slice(0, 12)];
    const loo = use.map((p, j) => {
      const rest = use.filter((_, q) => q !== j);
      let f: { c: CamParams; err: number } | null = best.c.h ? (best.c.dk ? fitGeneralLens(rest, imageWidth, imageHeight, best.c.dk) : fitGeneral(rest)) : null;
      if (best.c.h && !f) return 0;
      if (!best.c.h) for (const sd of seeds) { const g = lm(lm(sd.c, rest, 5).c, rest, n); if (!f || g.err < f.err) f = g; }
      return Math.abs(project(f!.c, p.x, p.y) - measured(f!.c, p)) / Math.max(0.3, f!.err);
    });
    const worst = loo.indexOf(Math.max(...loo));
    const med = [...loo].sort((a, b) => a - b)[loo.length >> 1];
    if (loo[worst] < Math.max(8, med * 5)) break;
    dropped.push(use[worst].i);
    use = use.filter((_, j) => j !== worst);
    best = fitBest(use, imageWidth, undefined, imageHeight);
  }
  return { params: best.c, rmsPx: best.err, dropped };
}

/** Best guess of a dart from each camera's pixel column: if the cameras disagree, trust the pair that agrees. */
export function locate(cams: { params: CamParams; u: number; v?: number | null }[]): { x: number; y: number; spread: number } | null {
  // Cameras calibrated from board points each place the dart by themselves (from the tip's column and row):
  // average them, leaving out one that disagrees.
  const pts = cams.flatMap((c) => (c.params.hv && c.v !== null && c.v !== undefined ? [boardPointAt(c.params, c.u, c.v)] : [])).filter((p): p is { x: number; y: number } => !!p);
  if (pts.length >= 2 && pts.length === cams.length) {
    const mean = (ps: { x: number; y: number }[]) => ({ x: ps.reduce((t, p) => t + p.x, 0) / ps.length, y: ps.reduce((t, p) => t + p.y, 0) / ps.length });
    const spreadOf = (ps: { x: number; y: number }[], m: { x: number; y: number }) => Math.max(...ps.map((p) => Math.hypot(p.x - m.x, p.y - m.y)));
    let use = pts, m = mean(use);
    if (use.length >= 3 && spreadOf(use, m) > 6) {
      const d = use.map((p) => Math.hypot(p.x - m.x, p.y - m.y));
      use = use.filter((_, i) => i !== d.indexOf(Math.max(...d))); m = mean(use);
    }
    return { ...m, spread: spreadOf(use, m) };
  }
  const rays = cams.map((c) => rayAt(c.params, c.u, c.v));
  const all = intersect(rays);
  if (!all || cams.length < 3 || all.spread < 4) return all;
  let best = all;
  for (let skip = 0; skip < cams.length; skip++) {
    const p = intersect(rays.filter((_, i) => i !== skip));
    if (p && p.spread < best.spread && Math.hypot(p.x, p.y) < 240) best = p;
  }
  return best;
}

// ---------------- Board-point calibration ----------------
// The board is flat, so what a camera sees of it is a 2D homography (board mm -> pixel), once the lens bend
// is taken out. Clicking a few sharp points of the board (wire crossings, the bull) in each camera's picture
// fixes it exactly, with no darts involved.

/** Take the lens bend out of a pixel (u, v): the same correction as straighten(), for both coordinates. */
export function undistort(dk: number, iw: number, ih: number, u: number, v: number): [number, number] {
  const half = iw / 2, x = (u - half) / half, y = (v - ih / 2) / half, s = 1 + dk * (x * x + y * y);
  return [half + (u - half) * s, ih / 2 + (v - ih / 2) * s];
}
/** Put the lens bend back (inverse of undistort), by fixed-point iteration. */
export function distort(dk: number, iw: number, ih: number, U: number, V: number): [number, number] {
  const half = iw / 2;
  let u = U, v = V;
  for (let i = 0; i < 20; i++) { const x = (u - half) / half, y = (v - ih / 2) / half, s = 1 + dk * (x * x + y * y); u = half + (U - half) / s; v = ih / 2 + (V - ih / 2) / s; }
  return [u, v];
}

export interface BoardPoint { x: number; y: number; u: number; v: number }

/** Least-squares homography board (mm) -> pixel from 4+ points, as [h (5), hv (3)] in mm units. */
function fitHomography(pts: BoardPoint[]): { h: number[]; hv: number[] } | null {
  if (pts.length < 4) return null;
  const S = 170;
  let w = pts.map(() => 1);
  let g: number[] | null = null;
  // Linear solve, then reweighted by each point's denominator so it approximates pixel error.
  for (let round = 0; round < 4; round++) {
    const rows: number[][] = [], rhs: number[] = [];
    pts.forEach((p, i) => {
      const x = p.x / S, y = p.y / S, k = 1 / w[i];
      rows.push([x * k, y * k, k, 0, 0, 0, -p.u * x * k, -p.u * y * k]); rhs.push(p.u * k);
      rows.push([0, 0, 0, x * k, y * k, k, -p.v * x * k, -p.v * y * k]); rhs.push(p.v * k);
    });
    const AtA = Array.from({ length: 8 }, (_, a) => Array.from({ length: 8 }, (_, b) => rows.reduce((t, r) => t + r[a] * r[b], 0) + (a === b ? 1e-9 : 0)));
    const Atb = Array.from({ length: 8 }, (_, a) => rows.reduce((t, r, i) => t + r[a] * rhs[i], 0));
    g = solve(AtA, Atb); if (!g) return null;
    w = pts.map((p) => g![6] * p.x / S + g![7] * p.y / S + 1);
    if (!w.every((d) => d > 0.05)) return null; // a point behind the camera: clicks are wrong
  }
  return { h: [g![0] / S, g![1] / S, g![2], g![6] / S, g![7] / S], hv: [g![3] / S, g![4] / S, g![5]] };
}

/** Where a board point (mm) shows up in the picture, lens bend included. */
export function projectUV(c: CamParams, x: number, y: number): [number, number] | null {
  if (!c.h || !c.hv) return null;
  const h = c.h, d = h[3] * x + h[4] * y + 1; if (d <= 0) return null;
  const U = (h[0] * x + h[1] * y + h[2]) / d, V = (c.hv[0] * x + c.hv[1] * y + c.hv[2]) / d;
  return c.dk && c.iw && c.ih ? distort(c.dk, c.iw, c.ih, U, V) : [U, V];
}

/** The board point (mm) at pixel (u, v), for a camera calibrated from board points. */
export function boardPointAt(c: CamParams, u: number, v: number): { x: number; y: number } | null {
  if (!c.h || !c.hv) return null;
  const [U, V] = c.dk && c.iw && c.ih ? undistort(c.dk, c.iw, c.ih, u, v) : [u, v];
  const h = c.h, hv = c.hv;
  // Solve [h0 - U h3, h1 - U h4] [x y]^T = U - h2 (and the same for V).
  const a = h[0] - U * h[3], b = h[1] - U * h[4], e = U - h[2];
  const p = hv[0] - V * h[3], q = hv[1] - V * h[4], r = V - hv[2];
  const det = a * q - b * p; if (Math.abs(det) < 1e-12) return null;
  return { x: (e * q - b * r) / det, y: (a * r - e * p) / det };
}

/**
 * Calibrate a camera from board points clicked in its picture (4 or more; 6+ also lets it find the lens bend).
 * err: each point's distance (px) from where the fitted view puts it.
 */
export function calibrateFromBoard(pts: BoardPoint[], imageWidth: number, imageHeight: number): { params: CamParams; rmsPx: number; err: number[] } {
  if (pts.length < 4) throw new Error('Click at least 4 board points');
  const residuals = (c: CamParams) => pts.map((p) => { const q = projectUV(c, p.x, p.y); return q ? Math.hypot(q[0] - p.u, q[1] - p.v) : 1e3; });
  const rms = (e: number[]) => Math.sqrt(e.reduce((t, x) => t + x * x, 0) / e.length);
  const make = (dk: number): { params: CamParams; err: number[] } | null => {
    const use = dk ? pts.map((p) => { const [u, v] = undistort(dk, imageWidth, imageHeight, p.u, p.v); return { ...p, u, v }; }) : pts;
    const f = fitHomography(use); if (!f) return null;
    const params: CamParams = { cx: 0, cy: 0, phi: 0, f: 1, u0: 0, h: f.h, hv: f.hv, ...(dk ? { dk, iw: imageWidth, ih: imageHeight } : {}) };
    return { params, err: residuals(params) };
  };
  const plain = make(0);
  let best = plain;
  if (pts.length >= 6) {
    for (let i = 0; i <= 30; i++) {
      const dk = Math.round((-0.3 + i * 0.02) * 100) / 100; if (!dk) continue;
      const m = make(dk); if (m && (!best || rms(m.err) < rms(best.err))) best = m;
    }
    // Only bend the picture when it clearly helps.
    if (plain && best !== plain && rms(best!.err) > rms(plain.err) * 0.85) best = plain;
  }
  if (!best) throw new Error("Those points don't make sense together. Check each one is on the right spot.");
  return { params: best.params, rmsPx: rms(best.err), err: best.err };
}
