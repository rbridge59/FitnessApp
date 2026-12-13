// Ghost racing: your personal best on each route, stored in the browser as (time, distance) points.
export interface Ghost { route: string; at: string; seconds: number; trace: [number, number][] }

const key = (route: string) => `ghost.${route}`;

export function loadGhost(route: string): Ghost | null {
  try { const g = JSON.parse(localStorage.getItem(key(route)) ?? 'null'); return g?.trace?.length ? g : null; } catch { return null; }
}

/** Save the ride as the new ghost if it finished the route faster. Returns true if it's a PB. */
export function offerGhost(route: string, samples: { elapsed: number; distance: number }[], lengthM: number): boolean {
  const end = samples[samples.length - 1];
  if (!end || end.distance < lengthM - 1) return false;
  const old = loadGhost(route);
  if (old && old.seconds <= end.elapsed) return false;
  const trace = samples.filter((_, i) => i % 5 === 0 || i === samples.length - 1).map((s) => [Math.round(s.elapsed), Math.round(s.distance)] as [number, number]);
  localStorage.setItem(key(route), JSON.stringify({ route, at: new Date().toISOString(), seconds: end.elapsed, trace }));
  return true;
}

/** Where the ghost was after t seconds. */
export function ghostDistance(g: Ghost, t: number): number {
  const tr = g.trace;
  if (t <= tr[0][0]) return tr[0][1];
  for (let i = 1; i < tr.length; i++) {
    if (t <= tr[i][0]) { const [t0, d0] = tr[i - 1], [t1, d1] = tr[i]; return d0 + ((d1 - d0) * (t - t0)) / Math.max(1e-6, t1 - t0); }
  }
  return tr[tr.length - 1][1];
}

/** Gap to the ghost in seconds: positive means you're ahead. */
export function ghostGap(g: Ghost, t: number, myDistance: number): number {
  // Find when the ghost reached my distance.
  const tr = g.trace;
  for (let i = 1; i < tr.length; i++) {
    if (tr[i][1] >= myDistance) { const [t0, d0] = tr[i - 1], [t1, d1] = tr[i]; const tg = t0 + ((t1 - t0) * (myDistance - d0)) / Math.max(1e-6, d1 - d0); return tg - t; }
  }
  return tr[tr.length - 1][0] - t;
}
