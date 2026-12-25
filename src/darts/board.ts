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

/**
 * Sharp points to click in each camera's picture for board-point calibration: the bull, then where the
 * outer wire of the double ring (and, nearer the middle, of the treble ring) meets the wire between two
 * numbers, spread round the board. Points at two distances from the middle let the lens bend be measured.
 */
const wirePoint = (i: number, ring: 'double' | 'treble') => {
  const a = ((9 + i * 18) * Math.PI) / 180, s1 = SEGMENTS[i], s2 = SEGMENTS[(i + 1) % 20], r = ring === 'double' ? R.doubleOut : R.tripleOut;
  return { x: Math.sin(a) * r, y: Math.cos(a) * r, label: `${ring === 'double' ? 'Double' : 'Treble'} ${s1}/${s2}`, hint: `the outer edge of the ${ring} ring, on the wire between ${s1} and ${s2}` };
};
export const BOARD_POINTS: { x: number; y: number; label: string; hint: string }[] = [
  { x: 0, y: 0, label: 'Bull', hint: 'the centre of the bull' },
  ...[0, 2, 5, 7, 10, 12, 15, 17].map((i) => wirePoint(i, 'double')),
  ...[3, 8, 13, 18].map((i) => wirePoint(i, 'treble')),
];

/** A board point turned clockwise by some segments (18 degrees each): fixes calibration points clicked one wire round. */
export const turned = (b: { x: number; y: number }, turn: number) => {
  const t = (turn * 18 * Math.PI) / 180;
  return { x: b.x * Math.cos(t) + b.y * Math.sin(t), y: -b.x * Math.sin(t) + b.y * Math.cos(t) };
};
