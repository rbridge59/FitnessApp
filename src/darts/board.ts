// Standard steel-tip dartboard geometry (mm, from the centre). x to the right, y up.
export const SEGMENTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]; // clockwise from top
export const R = { bull: 6.35, outerBull: 15.9, tripleIn: 99, tripleOut: 107, doubleIn: 162, doubleOut: 170 };

export type Ring = 'miss' | 'bull' | 'outerBull' | 'single' | 'triple' | 'double';
export interface Hit { segment: number; ring: Ring; multiplier: 0 | 1 | 2 | 3; score: number; label: string }

export function makeHit(segment: number, ring: Ring): Hit {
  if (ring === 'miss') return { segment: 0, ring, multiplier: 0, score: 0, label: 'Miss' };
  if (ring === 'bull') return { segment: 25, ring, multiplier: 2, score: 50, label: 'Bull' };
  if (ring === 'outerBull') return { segment: 25, ring, multiplier: 1, score: 25, label: '25' };
  const m = ring === 'triple' ? 3 : ring === 'double' ? 2 : 1;
  return { segment, ring, multiplier: m, score: segment * m, label: `${m === 3 ? 'T' : m === 2 ? 'D' : 'S'}${segment}` };
}

/** Score a dart at board position (x, y) in mm. */
export function scoreAt(x: number, y: number): Hit {
  const r = Math.hypot(x, y);
  if (r <= R.bull) return makeHit(25, 'bull');
  if (r <= R.outerBull) return makeHit(25, 'outerBull');
  if (r > R.doubleOut) return makeHit(0, 'miss');
  // Angle clockwise from straight up, shifted half a segment so 20 spans -9..+9 degrees.
  const deg = ((Math.atan2(x, y) * 180) / Math.PI + 360 + 9) % 360;
  const segment = SEGMENTS[Math.floor(deg / 18)];
  const ring: Ring = r >= R.doubleIn ? 'double' : r >= R.tripleIn && r <= R.tripleOut ? 'triple' : 'single';
  return makeHit(segment, ring);
}

/** Centre-ish board position of a target, used for calibration marks and drawing. */
export function positionOf(segment: number, ring: Ring): { x: number; y: number } {
  if (segment === 25 || ring === 'bull') return { x: 0, y: 0 };
  const i = SEGMENTS.indexOf(segment);
  const a = (i * 18 * Math.PI) / 180;
  const r = ring === 'double' ? (R.doubleIn + R.doubleOut) / 2 : ring === 'triple' ? (R.tripleIn + R.tripleOut) / 2 : 135;
  return { x: Math.sin(a) * r, y: Math.cos(a) * r };
}

/** Where to put darts during calibration: spread round the board so every camera sees them at different angles. */
export const CAL_MARKS: { segment: number; ring: Ring; label: string }[] = ([
  [25, 'bull'], [20, 'double'], [6, 'double'], [3, 'double'], [11, 'double'], [5, 'triple'], [15, 'triple'], [17, 'triple'], [9, 'triple'], [10, 'double'], [14, 'double'],
] as const).map(([segment, ring]) => ({ segment, ring, label: makeHit(segment, ring).label }));
