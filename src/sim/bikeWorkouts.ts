// Structured bike workouts. Targets are % of FTP; in ERG mode the trainer holds the power for you.
export interface Interval { label: string; seconds: number; pct: number; pctEnd?: number }
export interface BikeWorkout { id: string; name: string; description: string; intervals: Interval[]; ramp?: boolean }

const rep = (n: number, ivs: Interval[]) => Array.from({ length: n }, () => ivs).flat();
const warm: Interval = { label: 'Warm up', seconds: 600, pct: 45, pctEnd: 70 };
const cool: Interval = { label: 'Cool down', seconds: 300, pct: 60, pctEnd: 40 };

/** Ramp test: start at 100 W (as % of FTP), +20 W each minute until you can't hold it. */
export const RAMP_START_W = 100;
export const RAMP_STEP_W = 20;

export const BIKE_WORKOUTS: BikeWorkout[] = [
  { id: 'ftp-ramp', ramp: true, name: 'FTP ramp test', description: 'Power goes up 20 W every minute until you stop. Your FTP is 75% of your best minute. About 15-25 minutes.', intervals: [] },
  { id: 'endurance', name: 'Endurance 45', description: '45 minutes steady in zone 2. Builds your aerobic base.', intervals: [warm, { label: 'Zone 2', seconds: 1800, pct: 68 }, cool] },
  { id: 'sweet-spot', name: 'Sweet spot 3×10', description: 'Three 10-minute blocks at 90% FTP. The best value workout for building FTP.', intervals: [warm, ...rep(3, [{ label: 'Sweet spot', seconds: 600, pct: 90 }, { label: 'Recover', seconds: 300, pct: 55 }]), cool] },
  { id: 'threshold', name: 'Threshold 2×20', description: 'Two 20-minute efforts at FTP. Hard but steady.', intervals: [warm, { label: 'Threshold', seconds: 1200, pct: 98 }, { label: 'Recover', seconds: 300, pct: 55 }, { label: 'Threshold', seconds: 1200, pct: 98 }, cool] },
  { id: 'vo2', name: 'VO2 max 5×3', description: 'Five 3-minute efforts at 115%. Raises your top end.', intervals: [warm, ...rep(5, [{ label: 'VO2 max', seconds: 180, pct: 115 }, { label: 'Recover', seconds: 180, pct: 50 }]), cool] },
  { id: 'over-under', name: 'Over-unders', description: 'Alternate 2 minutes just under and 1 minute just over FTP, three blocks.', intervals: [warm, ...rep(3, [...rep(3, [{ label: 'Under', seconds: 120, pct: 92 }, { label: 'Over', seconds: 60, pct: 108 }]), { label: 'Recover', seconds: 240, pct: 50 }]), cool] },
  { id: 'sprints', name: 'Sprints 8×20s', description: 'Eight all-out 20-second sprints with full recovery.', intervals: [warm, ...rep(8, [{ label: 'Sprint', seconds: 20, pct: 170 }, { label: 'Recover', seconds: 160, pct: 50 }]), cool] },
  { id: 'recovery', name: 'Recovery spin', description: '30 easy minutes to flush the legs.', intervals: [{ label: 'Easy spin', seconds: 1800, pct: 50 }] },
];

export const workoutLength = (w: BikeWorkout) => w.intervals.reduce((s, i) => s + i.seconds, 0);

export interface TargetNow { index: number; interval: Interval; watts: number; remaining: number; next?: Interval; done: boolean }

/** What the workout asks for at time t (seconds). */
export function targetAt(w: BikeWorkout, t: number, ftp: number): TargetNow {
  if (w.ramp) {
    const step = Math.floor(t / 60);
    const watts = RAMP_START_W + step * RAMP_STEP_W;
    const iv = { label: `Ramp step ${step + 1}`, seconds: 60, pct: Math.round((watts / ftp) * 100) };
    return { index: step, interval: iv, watts, remaining: 60 - (t % 60), next: { label: `Step ${step + 2}`, seconds: 60, pct: Math.round(((watts + RAMP_STEP_W) / ftp) * 100) }, done: false };
  }
  let start = 0;
  for (let i = 0; i < w.intervals.length; i++) {
    const iv = w.intervals[i];
    if (t < start + iv.seconds) {
      const f = (t - start) / iv.seconds;
      const pct = iv.pctEnd === undefined ? iv.pct : iv.pct + (iv.pctEnd - iv.pct) * f;
      return { index: i, interval: iv, watts: Math.round((ftp * pct) / 100), remaining: start + iv.seconds - t, next: w.intervals[i + 1], done: false };
    }
    start += iv.seconds;
  }
  const last = w.intervals[w.intervals.length - 1];
  return { index: w.intervals.length, interval: last, watts: Math.round((ftp * (last.pctEnd ?? last.pct)) / 100), remaining: 0, done: true };
}

/** Best average power over any `window` seconds, from 1 Hz power samples. */
export function bestAverage(powers: number[], window: number): number {
  if (powers.length < window) return 0;
  let sum = 0, best = 0;
  for (let i = 0; i < powers.length; i++) {
    sum += powers[i];
    if (i >= window) sum -= powers[i - window];
    if (i >= window - 1) best = Math.max(best, sum / window);
  }
  return best;
}

/** FTP from a ramp test: 75% of the best 1-minute power. */
export const ftpFromRamp = (powers: number[]) => Math.round(bestAverage(powers, 60) * 0.75);

/** Training zone for a % of FTP (Coggan-style 1-7). */
export function zoneFor(pct: number): { n: number; name: string } {
  const z = [[55, 'Recovery'], [75, 'Endurance'], [90, 'Tempo'], [105, 'Threshold'], [120, 'VO2 max'], [150, 'Anaerobic'], [Infinity, 'Sprint']] as const;
  const i = z.findIndex(([max]) => pct < max);
  return { n: i + 1, name: z[i][1] };
}
