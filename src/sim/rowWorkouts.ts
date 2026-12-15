// Rowing workouts. Targets are a split (time per 500 m) relative to your 2K split, plus a stroke rate.
export interface RowStep { label: string; seconds: number; splitPct: number; spm: number }
export interface RowWorkout { id: string; name: string; description: string; steps: RowStep[] }

const m = (n: number) => n * 60;
const rep = (n: number, s: RowStep[]) => Array.from({ length: n }, () => s).flat();
const warm: RowStep = { label: 'Warm up', seconds: m(6), splitPct: 122, spm: 20 };
const cool: RowStep = { label: 'Cool down', seconds: m(4), splitPct: 128, spm: 18 };
const easy = (min: number, spm = 20): RowStep => ({ label: 'Easy', seconds: m(min), splitPct: 120, spm });

export const ROW_WORKOUTS: RowWorkout[] = [
  { id: 'row-steady', name: 'Steady 30', description: '30 minutes at a steady split, 20 strokes a minute. Builds the engine.', steps: [warm, { label: 'Steady', seconds: m(20), splitPct: 114, spm: 20 }, cool] },
  { id: 'row-pyramid', name: 'Rate pyramid', description: 'Stroke rate steps 20-22-24-26-24-22-20, 3 minutes each, split getting quicker with the rate.', steps: [warm, ...[20, 22, 24, 26, 24, 22, 20].map((r) => ({ label: `${r} spm`, seconds: m(3), splitPct: 124 - (r - 18) * 2, spm: r })), cool] },
  { id: 'row-threshold', name: 'Threshold 3×8', description: 'Three 8-minute pieces just slower than 2K pace, 3 minutes easy between.', steps: [warm, ...rep(3, [{ label: 'Threshold', seconds: m(8), splitPct: 106, spm: 24 }, easy(3)]), cool] },
  { id: 'row-intervals', name: 'Intervals 8×1', description: 'Eight 1-minute hard pieces at 2K pace or quicker, 1 minute easy.', steps: [warm, ...rep(8, [{ label: 'Hard', seconds: 60, splitPct: 99, spm: 28 }, { label: 'Easy', seconds: 60, splitPct: 130, spm: 18 }]), cool] },
  { id: 'row-2k-test', name: '2K test (about 8 min)', description: 'Row 2,000 m as fast as you can. Your average split sets your row zones.', steps: [warm, { label: '2K test', seconds: m(12), splitPct: 100, spm: 30 }, cool] },
  { id: 'row-easy', name: 'Recovery row', description: '20 minutes easy with focus on long, smooth strokes.', steps: [{ label: 'Easy', seconds: m(20), splitPct: 125, spm: 18 }] },
];

export const rowLength = (w: RowWorkout) => w.steps.reduce((a, s) => a + s.seconds, 0);
export function rowStepAt(w: RowWorkout, t: number) {
  let acc = 0;
  for (let i = 0; i < w.steps.length; i++) { const s = w.steps[i]; if (t < acc + s.seconds) return { index: i, step: s, remaining: acc + s.seconds - t, next: w.steps[i + 1] }; acc += s.seconds; }
  return null;
}
