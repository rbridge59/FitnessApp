// Picks the real ground out of Google's 3D tiles. The tiles are one draped surface: in woods the top surface is the
// tree canopy (and on bridges or under buildings, the roof), not the path. Taking the top hit stood the runner on the
// treetops and filled the view with lumpy green blobs. Instead we keep a steady "baseline" (how far the tiles sit
// above the route's own heights, mostly the geoid, ~50 m in the UK) learned from open ground, and ignore hits that
// sit well above it.

/** How far above the baseline a hit can be and still count as ground (kerbs, banks, route height errors). */
export const COVER_M = 4;

/** The most the tiles' ground can sit above the route's heights (geoid and height-data error). Trees are taller. */
export const MAX_BASE_M = 6;

export interface GroundState { samples: number[]; base: number | null; covered: number; total: number }
export const groundState = (): GroundState => ({ samples: [], base: null, covered: 0, total: 0 });

/**
 * Given every surface the downward ray hit (scene Y, any order) and where the route says the ground is,
 * return the offset to add to the route height, and whether trees or a roof hide the ground here.
 */
export function pickGround(st: GroundState, hits: number[], expected: number): { offset: number; covered: boolean } {
  if (!hits.length) return { offset: st.base ?? 0, covered: false };
  const offs = hits.map((h) => h - expected).sort((a, b) => a - b);
  // Learn the baseline from the lowest surface seen at each point: open ground pulls it to the truth, canopy can't
  // drag it up because we take a low percentile of recent samples.
  st.samples.push(offs[0]); if (st.samples.length > 60) st.samples.shift();
  const sorted = [...st.samples].sort((a, b) => a - b);
  // Route height + geoid is never far out, so cap the baseline: a run that starts in the woods can't learn the
  // canopy as the ground.
  st.base = Math.min(MAX_BASE_M, Math.max(-MAX_BASE_M * 2, sorted[Math.floor((sorted.length - 1) * 0.2)]));
  const ground = offs.find((o) => Math.abs(o - st.base!) <= COVER_M);
  const covered = ground === undefined && offs[0] > st.base + COVER_M;
  st.total++; if (covered) st.covered++;
  if (st.total > 200) { st.total /= 2; st.covered /= 2; }
  return { offset: ground ?? st.base, covered };
}

/** True once enough of the recent route has been hidden under trees or roofs to be worth suggesting another view. */
export const mostlyCovered = (st: GroundState) => st.total >= 40 && st.covered / st.total > 0.4;
