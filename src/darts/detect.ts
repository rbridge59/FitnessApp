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
export function findTip(ref: Gray, cur: Gray, s: CamSetup, thr = 28): { u: number; pixels: number } | null {
  const sy = Math.round(s.surfaceY * cur.h), bh = Math.round(s.band * cur.h);
  const y0 = s.up ? sy - bh : sy - 2, y1 = s.up ? sy + 2 : sy + bh;
  let n = 0, mx = 0, my = 0;
  const xs: number[] = [], ys: number[] = [];
  for (let y = Math.max(0, y0); y < Math.min(cur.h, y1); y++) for (let x = 0, i = y * cur.w; x < cur.w; x++, i++) {
    if (Math.abs(cur.data[i] - ref.data[i]) > thr) { xs.push(x); ys.push(y); mx += x; my += y; n++; }
  }
  if (n < 6) return null;
  mx /= n; my /= n;
  // Ignore stray specks: keep pixels near the median column cluster.
  const sorted = [...xs].sort((a, b) => a - b), med = sorted[sorted.length >> 1];
  const spreadX = Math.max(6, cur.w * 0.08);
  let sxx = 0, sxy = 0, syy = 0, k = 0; mx = 0; my = 0;
  for (let i = 0; i < n; i++) if (Math.abs(xs[i] - med) < spreadX) { mx += xs[i]; my += ys[i]; k++; }
  if (k < 6) return null;
  mx /= k; my /= k;
  for (let i = 0; i < n; i++) if (Math.abs(xs[i] - med) < spreadX) { const dx = xs[i] - mx, dy = ys[i] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
  // Principal direction of the blob; if it's mostly vertical, follow it down to the surface line.
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const dx = Math.cos(ang), dy = Math.sin(ang);
  let u = mx;
  if (Math.abs(dy) > 0.35) u = mx + ((sy - my) / dy) * dx;
  else { // a blob with no clear direction: use the pixels nearest the surface
    let best = Infinity; for (let i = 0; i < n; i++) if (Math.abs(xs[i] - med) < spreadX) { const d = Math.abs(ys[i] - sy); if (d < best) { best = d; u = xs[i]; } }
  }
  return { u: Math.max(0, Math.min(cur.w - 1, u)), pixels: k };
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
