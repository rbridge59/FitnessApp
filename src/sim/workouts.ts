// Treadmill workouts: a list of steps, each with a target speed and incline.
export interface Step { label: string; minutes: number; speedKmh: number; inclinePct: number }
export interface Workout { id: string; name: string; kind: 'walk' | 'run'; description: string; steps: Step[] }

const rep = (n: number, steps: Step[]) => Array.from({ length: n }, () => steps).flat();

export const WORKOUTS: Workout[] = [
  { id: 'walk-easy', name: 'Easy walk', kind: 'walk', description: '30 minutes at a steady, comfortable pace.', steps: [
    { label: 'Warm up', minutes: 5, speedKmh: 4, inclinePct: 0 },
    { label: 'Steady', minutes: 20, speedKmh: 5.2, inclinePct: 1 },
    { label: 'Cool down', minutes: 5, speedKmh: 4, inclinePct: 0 },
  ] },
  { id: 'walk-hills', name: 'Hill walk', kind: 'walk', description: '35 minutes with the incline climbing to 10% and back down.', steps: [
    { label: 'Warm up', minutes: 5, speedKmh: 4.5, inclinePct: 1 },
    ...[3, 5, 7, 9, 10, 9, 7, 5, 3].map((i) => ({ label: `Climb ${i}%`, minutes: 3, speedKmh: 5, inclinePct: i })),
    { label: 'Cool down', minutes: 3, speedKmh: 4, inclinePct: 0 },
  ] },
  { id: 'walk-steep', name: 'Steep incline walk', kind: 'walk', description: '30 minutes walking at 12% incline. Hard on the legs, easy on the joints.', steps: [
    { label: 'Warm up', minutes: 3, speedKmh: 4.5, inclinePct: 3 },
    { label: 'Steep walk', minutes: 24, speedKmh: 4.8, inclinePct: 12 },
    { label: 'Cool down', minutes: 3, speedKmh: 4, inclinePct: 0 },
  ] },
  { id: 'run-easy', name: 'Easy run', kind: 'run', description: '30 minutes conversational pace with a 1% incline to mimic outdoors.', steps: [
    { label: 'Walk warm up', minutes: 3, speedKmh: 5.5, inclinePct: 1 },
    { label: 'Jog', minutes: 2, speedKmh: 8, inclinePct: 1 },
    { label: 'Easy run', minutes: 20, speedKmh: 9.5, inclinePct: 1 },
    { label: 'Cool down', minutes: 5, speedKmh: 5.5, inclinePct: 0 },
  ] },
  { id: 'run-walk', name: 'Run-walk', kind: 'run', description: '1 minute run, 2 minutes walk, 8 times. A good way to start running.', steps: [
    { label: 'Warm up', minutes: 5, speedKmh: 5.5, inclinePct: 1 },
    ...rep(8, [{ label: 'Run', minutes: 1, speedKmh: 8.5, inclinePct: 1 }, { label: 'Walk', minutes: 2, speedKmh: 5.5, inclinePct: 1 }]),
    { label: 'Cool down', minutes: 3, speedKmh: 4.5, inclinePct: 0 },
  ] },
  { id: 'run-intervals', name: 'Intervals', kind: 'run', description: '6 x 2 minutes fast with 90 second recoveries.', steps: [
    { label: 'Warm up', minutes: 8, speedKmh: 9, inclinePct: 1 },
    ...rep(6, [{ label: 'Fast', minutes: 2, speedKmh: 12.5, inclinePct: 1 }, { label: 'Recover', minutes: 1.5, speedKmh: 7, inclinePct: 1 }]),
    { label: 'Cool down', minutes: 5, speedKmh: 6, inclinePct: 0 },
  ] },
  { id: 'run-hills', name: 'Hill repeats', kind: 'run', description: '5 x 2 minute climbs at 6% with easy flat recoveries.', steps: [
    { label: 'Warm up', minutes: 8, speedKmh: 9, inclinePct: 1 },
    ...rep(5, [{ label: 'Climb', minutes: 2, speedKmh: 10, inclinePct: 6 }, { label: 'Recover', minutes: 2, speedKmh: 7.5, inclinePct: 0 }]),
    { label: 'Cool down', minutes: 5, speedKmh: 6, inclinePct: 0 },
  ] },
  { id: 'run-tempo', name: 'Tempo run', kind: 'run', description: '20 minutes comfortably hard, between warm up and cool down.', steps: [
    { label: 'Warm up', minutes: 10, speedKmh: 9, inclinePct: 1 },
    { label: 'Tempo', minutes: 20, speedKmh: 11.5, inclinePct: 1 },
    { label: 'Cool down', minutes: 5, speedKmh: 6.5, inclinePct: 0 },
  ] },
];

export const totalSeconds = (w: Workout) => w.steps.reduce((a, s) => a + s.minutes * 60, 0);

/** Which step is active `t` seconds in, and how long until it ends. Undefined once finished. */
export function stepAt(w: Workout, t: number): { index: number; step: Step; remaining: number } | undefined {
  let acc = 0;
  for (let i = 0; i < w.steps.length; i++) {
    acc += w.steps[i].minutes * 60;
    if (t < acc) return { index: i, step: w.steps[i], remaining: acc - t };
  }
  return undefined;
}

/** Scale a step's speed by the user's intensity (100 = as written), capped at their max speed. */
export const targetSpeed = (s: Step, intensityPct: number, maxKmh: number) =>
  Math.min(maxKmh, Math.round(s.speedKmh * (intensityPct / 100) * 10) / 10);
