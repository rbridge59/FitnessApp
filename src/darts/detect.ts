// Image processing for dart detection on small greyscale frames (Uint8Array, width x height).
export interface Gray { w: number; h: number; data: Uint8Array }
export interface CamSetup { surfaceY: number; band: number; up: boolean } // surface line (0-1 of height), band height (0-1), darts stick up from the line?

/** Count pixels that changed by more than `thr` (optionally only inside rows y0..y1). */
export function changed(a: Gray, b: Gray, thr = 28, y0 = 0, y1 = a.h): number {
  let n = 0;
  for (let y = Math.max(0, y0); y < Math.min(a.h, y1); y++) for (let x = 0, i = y * a.w; x < a.w; x++, i++) if (Math.abs(a.data[i] - b.data[i]) > thr) n++;
  return n;
}

/**
 * Find where a new dart meets the board in one camera: take the changed pixels in the band above (or below)
 * the board-surface line, fit a line through them and extend it to the surface. Returns the pixel column.
 */
export interface Tip { u: number; v: number; pixels: number; rows: number }

export function findTip(ref: Gray, cur: Gray, s: CamSetup, thr = 28): Tip | null {
  const sy = Math.round(s.surfaceY * cur.h), bh = Math.round(s.band * cur.h);
  // Look a little past the surface line too: a camera slightly off the board plane sees near darts
  // go in a bit below the line and far ones a bit above it.
  const past = Math.max(4, Math.round(cur.h * 0.06));
  const y0 = s.up ? sy - bh : sy - past, y1 = s.up ? sy + past : sy + bh;
  const xs: number[] = [], ys: number[] = [];
  for (let y = Math.max(0, y0); y < Math.min(cur.h, y1); y++) for (let x = 0, i = y * cur.w; x < cur.w; x++, i++) {
    if (Math.abs(cur.data[i] - ref.data[i]) > thr) { xs.push(x); ys.push(y); }
  }
  if (xs.length < 6) return null;
  // Group the changed pixels into blobs (pixels up to 2 apart count as touching), so light flicker
  // and specks elsewhere in the picture are ignored.
  const W = cur.w, top = Math.max(0, y0), H = Math.min(cur.h, y1) - top;
  const idx = new Int32Array(W * H).fill(-1);
  for (let i = 0; i < xs.length; i++) idx[(ys[i] - top) * W + xs[i]] = i;
  const comp = new Int32Array(xs.length).fill(-1), sizes: number[] = [];
  for (let i = 0; i < xs.length; i++) {
    if (comp[i] >= 0) continue;
    const id = sizes.length; let n = 0; const stack = [i]; comp[i] = id;
    while (stack.length) {
      const j = stack.pop()!; n++;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const x = xs[j] + dx, y = ys[j] - top + dy; if (x < 0 || x >= W || y < 0 || y >= H) continue;
        const q = idx[y * W + x]; if (q >= 0 && comp[q] < 0) { comp[q] = id; stack.push(q); }
      }
    }
    sizes.push(n);
  }
  // The dart is the biggest blob, plus any big piece lying close to it (a flight that has come apart
  // from the barrel in the picture).
  const biggest = Math.max(...sizes);
  if (biggest < 6) return null;
  const main = sizes.indexOf(biggest);
  const box = sizes.map(() => [Infinity, Infinity, -Infinity, -Infinity]);
  for (let i = 0; i < xs.length; i++) { const bx = box[comp[i]]; bx[0] = Math.min(bx[0], xs[i]); bx[1] = Math.min(bx[1], ys[i]); bx[2] = Math.max(bx[2], xs[i]); bx[3] = Math.max(bx[3], ys[i]); }
  const gapTo = (c: number, d: number) => { const p = box[c], q = box[d]; return Math.max(p[0] - q[2], q[0] - p[2], p[1] - q[3], q[1] - p[3]); };
  const use = sizes.map((_, c) => c === main);
  // Grow outwards from the biggest blob, piece by piece (barrel, then point...).
  for (let grew = true; grew;) {
    grew = false;
    sizes.forEach((n, c) => {
      if (use[c] || n < Math.max(6, biggest * 0.1)) return;
      if (use.some((u, d) => u && gapTo(c, d) <= Math.max(8, cur.w * 0.02))) { use[c] = true; grew = true; }
    });
  }
  let keep: number[] = [];
  for (let i = 0; i < xs.length; i++) if (use[comp[i]]) keep.push(i);
  // Its long axis.
  const axisOf = (idx: number[]) => {
    let mx = 0, my = 0; for (const i of idx) { mx += xs[i]; my += ys[i]; } mx /= idx.length; my /= idx.length;
    let sxx = 0, sxy = 0, syy = 0; for (const i of idx) { const dx = xs[i] - mx, dy = ys[i] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
    return { mx, my, sxx, sxy, syy };
  };
  // Parts of the dart that match the board behind them don't show up, so the point can come out as a
  // separate thin piece. Add pieces lying on the dart's line, just beyond its ends.
  {
    const a0 = axisOf(keep), th = 0.5 * Math.atan2(2 * a0.sxy, a0.sxx - a0.syy), ux = Math.cos(th), uy = Math.sin(th);
    const al = keep.map((i) => (xs[i] - a0.mx) * ux + (ys[i] - a0.my) * uy);
    const lo0 = Math.min(...al), hi0 = Math.max(...al), L = hi0 - lo0 + 1;
    const cs = sizes.map(() => ({ n: 0, x: 0, y: 0 }));
    for (let i = 0; i < xs.length; i++) if (!use[comp[i]]) { const c = cs[comp[i]]; c.n++; c.x += xs[i]; c.y += ys[i]; }
    let added = false;
    cs.forEach((c, k) => {
      if (c.n < 2) return;
      const px = c.x / c.n - a0.mx, py = c.y / c.n - a0.my, t = px * ux + py * uy, perp = Math.abs(px * -uy + py * ux);
      const beyond = Math.max(lo0 - t, t - hi0);
      if (perp <= Math.max(3, L * 0.04) + 0.25 * beyond && t > lo0 - L && t < hi0 + L && beyond > 0) { use[k] = true; added = true; }
    });
    if (added) { keep = []; for (let i = 0; i < xs.length; i++) if (use[comp[i]]) keep.push(i); }
  }
  const { mx, my, sxx, sxy, syy } = axisOf(keep);
  // A lamp can throw the dart's shadow on the board: dart and shadow then make a V that meets at the point.
  const vTip = findV(xs, ys, keep);
  if (vTip) return { u: Math.max(0, Math.min(cur.w - 1, vTip.u)), v: vTip.v, pixels: keep.length, rows: vTip.rows };
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let ax = Math.cos(ang), ay = Math.sin(ang);
  const along = keep.map((i) => (xs[i] - mx) * ax + (ys[i] - my) * ay);
  const across = keep.map((i) => (xs[i] - mx) * -ay + (ys[i] - my) * ax);
  const lo = Math.min(...along), hi = Math.max(...along), len = hi - lo + 1;
  // Which end is the point? The thin end (the flight is the wide end). When that's unclear, the
  // "darts point up" setting decides: the point is then the lower end in the picture.
  const spreadAt = (fromLo: boolean) => {
    const sel = across.filter((_, k) => (fromLo ? along[k] - lo : hi - along[k]) < len * 0.25);
    const m = sel.reduce((t, v) => t + v, 0) / Math.max(1, sel.length);
    return Math.sqrt(sel.reduce((t, v) => t + (v - m) ** 2, 0) / Math.max(1, sel.length));
  };
  const wLo = spreadAt(true), wHi = spreadAt(false);
  const elongated = len > 3 * (Math.sqrt(Math.min(sxx, syy) / keep.length) + 1);
  // An end that runs into the edge of the picture (or the far edge of the search area) is cut off, so it can't be
  // the point: the flight is out of view.
  const yTop = Math.max(0, y0), yBot = Math.min(cur.h, y1) - 1;
  const atEdge = (fromLo: boolean) => keep.some((i, k) => (fromLo ? along[k] - lo : hi - along[k]) < Math.max(3, len * 0.1) &&
    (xs[i] <= 1 || xs[i] >= cur.w - 2 || (ys[i] <= yTop + 1 && (s.up || yTop === 0)) || (ys[i] >= yBot - 1 && (!s.up || yBot === cur.h - 1))));
  const eLo = atEdge(true), eHi = atEdge(false);
  let tipAtHi: boolean;
  if (eLo && eHi && keep.length > 30) return null; // runs off the picture at both ends: can't see the point
  if (eLo !== eHi) tipAtHi = eLo;
  else if (elongated && (wLo < wHi * 0.75 || wHi < wLo * 0.75)) tipAtHi = wHi < wLo;
  else tipAtHi = (s.up ? 1 : -1) * ay > 0; // the end further down the picture (or up, for "down")
  if (!tipAtHi) { ax = -ax; ay = -ay; for (let k = 0; k < along.length; k++) along[k] = -along[k]; }
  const tipT = Math.max(...along);
  // Fit a line through the part nearest the point (point and barrel) only.
  const near = keep.filter((_, k) => tipT - along[k] < Math.max(6, len * 0.4));
  const fit = (idx: number[]) => {
    let cx = 0, cy = 0; for (const i of idx) { cx += xs[i]; cy += ys[i]; } cx /= idx.length; cy /= idx.length;
    let a = 0, b = 0, c = 0; for (const i of idx) { const dx = xs[i] - cx, dy = ys[i] - cy; a += dx * dx; b += dx * dy; c += dy * dy; }
    let th = 0.5 * Math.atan2(2 * b, a - c);
    if (Math.cos(th) * ax + Math.sin(th) * ay < 0) th += Math.PI;
    // A short stub can't give a direction: keep the whole dart's.
    if (idx.length < 12 || Math.max(a, c) < 9 * idx.length) th = Math.atan2(ay, ax);
    return { cx, cy, dx: Math.cos(th), dy: Math.sin(th) };
  };
  let line = fit(near);
  const off = (i: number) => Math.abs((xs[i] - line.cx) * line.dy - (ys[i] - line.cy) * line.dx);
  const resid = near.map(off), cut = [...resid].sort((p, q) => p - q)[Math.floor(resid.length * 0.8)] + 1;
  const inl = near.filter((_, k) => resid[k] <= cut);
  if (inl.length >= 6) line = fit(inl);
  // The point: furthest along the line at the tip end.
  const t = Math.max(...near.map((i) => (xs[i] - line.cx) * line.dx + (ys[i] - line.cy) * line.dy));
  let u = line.cx + t * line.dx, v = line.cy + t * line.dy;
  // Side-on cameras: if the thin steel point faded out just short of the surface line, go on to it.
  const reach = Math.max(4, Math.round(cur.h * 0.03)), dir = s.up ? 1 : -1, gap = dir * (sy - v);
  if (gap > 0 && gap <= reach && Math.abs(line.dy) > 0.7) { const k = gap / Math.abs(line.dy); u += line.dx * k; v += line.dy * k; }
  const rows = Math.round(Math.abs(len * ay)) + 1;
  return { u: Math.max(0, Math.min(cur.w - 1, u)), v, pixels: keep.length, rows };
}

/**
 * Of the pixels that changed since `ref`, how many now look like the empty board again?
 * Close to 1 means a dart was pulled out rather than thrown in.
 */
export function restoredFraction(empty: Gray, ref: Gray, cur: Gray, y0: number, y1: number, thr = 28): { changed: number; restored: number } {
  let changed = 0, restored = 0;
  for (let y = Math.max(0, y0); y < Math.min(cur.h, y1); y++) for (let x = 0, i = y * cur.w; x < cur.w; x++, i++) {
    if (Math.abs(cur.data[i] - ref.data[i]) > thr) { changed++; if (Math.abs(cur.data[i] - empty.data[i]) <= thr) restored++; }
  }
  return { changed, restored };
}

/** Best straight line through some of the pixels (RANSAC, then a least-squares tidy-up of its inliers). */
function ransacLine(xs: number[], ys: number[], idx: number[], tol: number) {
  if (idx.length < 10) return null;
  let seed = idx.length * 7919 + 17;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  let best: { cx: number; cy: number; dx: number; dy: number; inl: number[] } | null = null;
  for (let it = 0; it < 200; it++) {
    const a = idx[Math.floor(rnd() * idx.length)], b = idx[Math.floor(rnd() * idx.length)];
    const dx0 = xs[b] - xs[a], dy0 = ys[b] - ys[a], n = Math.hypot(dx0, dy0); if (n < 8) continue;
    const dx = dx0 / n, dy = dy0 / n;
    const inl = idx.filter((i) => Math.abs((xs[i] - xs[a]) * dy - (ys[i] - ys[a]) * dx) <= tol);
    if (!best || inl.length > best.inl.length) best = { cx: xs[a], cy: ys[a], dx, dy, inl };
  }
  if (!best) return null;
  let cx = 0, cy = 0; for (const i of best.inl) { cx += xs[i]; cy += ys[i]; } cx /= best.inl.length; cy /= best.inl.length;
  let a2 = 0, b2 = 0, c2 = 0; for (const i of best.inl) { const dx = xs[i] - cx, dy = ys[i] - cy; a2 += dx * dx; b2 += dx * dy; c2 += dy * dy; }
  const th = 0.5 * Math.atan2(2 * b2, a2 - c2), dx = Math.cos(th), dy = Math.sin(th);
  // The arm is the longest unbroken run of inliers along the line (other parts of the blob can
  // happen to lie on the same line further along).
  const t = best.inl.map((i) => (xs[i] - cx) * dx + (ys[i] - cy) * dy).sort((p, q) => p - q);
  let runLo = t[0], bestLo = t[0], bestHi = t[0], bestN = 0, n0 = 0;
  for (let k = 0; k < t.length; k++) {
    if (k > 0 && t[k] - t[k - 1] > 6) { runLo = t[k]; n0 = k; }
    if (k - n0 + 1 > bestN) { bestN = k - n0 + 1; bestLo = runLo; bestHi = t[k]; }
  }
  const inl = best.inl.filter((i) => { const v = (xs[i] - cx) * dx + (ys[i] - cy) * dy; return v >= bestLo && v <= bestHi; });
  return { cx, cy, dx, dy, inl, lo: bestLo, hi: bestHi };
}

/** If the blob is two straight arms meeting at a corner (a dart and its shadow), return the corner. */
function findV(xs: number[], ys: number[], keep: number[]): { u: number; v: number; rows: number } | null {
  const l1 = ransacLine(xs, ys, keep, 2.5); if (!l1) return null;
  const off = (l: NonNullable<typeof l1>, i: number) => Math.abs((xs[i] - l.cx) * l.dy - (ys[i] - l.cy) * l.dx);
  const rest = keep.filter((i) => off(l1, i) > 4);
  if (rest.length < Math.max(15, keep.length * 0.15)) return null;
  const l2 = ransacLine(xs, ys, rest, 2.5);
  if (!l2 || l2.inl.length < Math.max(15, rest.length * 0.25) || l2.hi - l2.lo < 25 || l1.hi - l1.lo < 25) return null;
  const cross = l1.dx * l2.dy - l1.dy * l2.dx;
  if (Math.abs(cross) < Math.sin((20 * Math.PI) / 180)) return null; // nearly parallel: not a V
  // Where the two lines cross, as a distance along each.
  const ex = l2.cx - l1.cx, ey = l2.cy - l1.cy;
  const t1 = (ex * l2.dy - ey * l2.dx) / cross, t2 = (ex * l1.dy - ey * l1.dx) / cross;
  // The corner must be at an end of both arms (not part-way along one: that's a cross, or a flight).
  const nearEnd = (t: number, l: { lo: number; hi: number }) => { const slack = 6 + (l.hi - l.lo) * 0.12; return Math.abs(t - l.lo) <= slack || Math.abs(t - l.hi) <= slack; };
  if (!nearEnd(t1, l1) || !nearEnd(t2, l2)) return null;
  const u = l1.cx + t1 * l1.dx, v = l1.cy + t1 * l1.dy;
  return { u, v, rows: Math.round(Math.max(Math.abs((l1.hi - l1.lo) * l1.dy), Math.abs((l2.hi - l2.lo) * l2.dy))) + 1 };
}
