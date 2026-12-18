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
  // Of the big blobs, take the one that reaches nearest the board line: a dart's point and barrel,
  // rather than a flight that has come apart from it in the picture.
  const biggest = Math.max(...sizes);
  if (biggest < 6) return null;
  const end = sizes.map(() => (s.up ? -Infinity : Infinity));
  for (let i = 0; i < xs.length; i++) { const c = comp[i]; end[c] = s.up ? Math.max(end[c], ys[i]) : Math.min(end[c], ys[i]); }
  let pick = sizes.indexOf(biggest);
  sizes.forEach((n, c) => { if (n >= Math.max(6, biggest * 0.3) && (s.up ? end[c] > end[pick] : end[c] < end[pick])) pick = c; });
  const keep: number[] = [];
  for (let i = 0; i < xs.length; i++) if (comp[i] === pick) keep.push(i);
  // The tip end is the end nearest the board; the flight is the far end. Fit the line through the
  // part nearest the tip (point and barrel) only, so a big flight doesn't pull it sideways.
  const dir = s.up ? 1 : -1; // +1: tip is the largest y
  const tipY = keep.reduce((m, i) => (dir * ys[i] > dir * m ? ys[i] : m), dir > 0 ? -Infinity : Infinity);
  const farY = keep.reduce((m, i) => (dir * ys[i] < dir * m ? ys[i] : m), tipY);
  const rows = Math.abs(tipY - farY) + 1;
  const span = Math.max(6, Math.round(rows * 0.4));
  const near = keep.filter((i) => Math.abs(ys[i] - tipY) < span);
  // Robust line x = a + b*y: least squares, then once more without the worst outliers.
  const fit = (idx: number[]) => {
    let my = 0, mx = 0; for (const i of idx) { my += ys[i]; mx += xs[i]; } my /= idx.length; mx /= idx.length;
    let syy = 0, sxy = 0; for (const i of idx) { syy += (ys[i] - my) ** 2; sxy += (ys[i] - my) * (xs[i] - mx); }
    const b = syy > 4 * idx.length ? Math.max(-1.2, Math.min(1.2, sxy / syy)) : 0;
    return { a: mx - b * my, b };
  };
  let line = fit(near);
  const resid = near.map((i) => Math.abs(xs[i] - (line.a + line.b * ys[i])));
  const cut = [...resid].sort((p, q) => p - q)[Math.floor(resid.length * 0.8)] + 1;
  const inl = near.filter((_, k) => resid[k] <= cut);
  if (inl.length >= 6) line = fit(inl);
  // Where the dart meets the board: the visible tip, or the surface line if the thin steel point
  // faded out just short of it. Only a short way: cameras that look down on the board see darts go in
  // well above the line, and stretching to it would move them sideways.
  const reach = Math.max(4, Math.round(cur.h * 0.03));
  const gap = dir * (sy - tipY);
  const v = gap > 0 ? tipY + dir * Math.min(gap, reach) : tipY;
  const u = line.a + line.b * v;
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
