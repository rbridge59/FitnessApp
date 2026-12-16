// Rowing workouts. Targets are a split (time per 500 m) relative to your 2K split, plus a stroke rate.
// The library is generated from a few families (steady, tempo, threshold, intervals, sprints, pyramids,
// rate work, technique, tests) so there is plenty of variety. All names and sessions are our own.
export interface RowStep { label: string; seconds: number; splitPct: number; spm: number }
export interface RowWorkout { id: string; name: string; description: string; steps: RowStep[]; category?: RowCategory; custom?: boolean }
export type RowCategory = 'Steady' | 'Tempo' | 'Threshold' | 'Intervals' | 'Sprints' | 'Pyramids' | 'Rate work' | 'Technique' | 'Tests' | 'Recovery' | 'Beginner' | 'Long' | 'Mixed' | 'My workouts';
export const ROW_CATEGORIES: RowCategory[] = ['Beginner', 'Steady', 'Long', 'Tempo', 'Threshold', 'Intervals', 'Sprints', 'Pyramids', 'Rate work', 'Mixed', 'Technique', 'Recovery', 'Tests'];

const m = (n: number) => Math.round(n * 60);
const rep = (n: number, s: RowStep[]) => Array.from({ length: n }, () => s).flat();
/** n pieces with rest between (no rest after the last). */
const pieces = (n: number, work: RowStep, rest: RowStep) => Array.from({ length: n }, (_x, i) => (i < n - 1 ? [work, rest] : [work])).flat();
/** n rounds of several steps, with rest between rounds. */
const rounds = (n: number, work: RowStep[], rest: RowStep) => Array.from({ length: n }, (_x, i) => (i < n - 1 ? [...work, rest] : work)).flat();
const warm: RowStep = { label: 'Warm up', seconds: m(6), splitPct: 122, spm: 20 };
const cool: RowStep = { label: 'Cool down', seconds: m(4), splitPct: 128, spm: 18 };
const easy = (min: number, spm = 18): RowStep => ({ label: 'Easy', seconds: m(min), splitPct: 126, spm });
const st = (label: string, min: number, splitPct: number, spm: number): RowStep => ({ label, seconds: m(min), splitPct, spm });
const wc = (steps: RowStep[]) => [warm, ...steps, cool];
const mmss = (s: number) => (s >= 60 ? (s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s / 60} min`) : `${s} s`);

function build(): RowWorkout[] {
  const out: RowWorkout[] = [];
  const add = (category: RowCategory, id: string, name: string, description: string, steps: RowStep[]) => out.push({ id: `row-${id}`, name, description, steps, category });

  // Beginner: short pieces with breaks, building to continuous rowing.
  add('Beginner', 'first-strokes', 'First strokes', 'Five 3-minute pieces with a minute off. Focus on legs, then body, then arms.', [st('Easy', 3, 128, 18), ...pieces(5, st('Row', 3, 122, 20), easy(1, 16)), easy(2)]);
  add('Beginner', 'build-10', 'Building up 4×5', 'Four 5-minute pieces with a short break. Keep it smooth and relaxed.', [easy(3), ...pieces(4, st('Row', 5, 120, 20), easy(1.5, 16))]);
  add('Beginner', 'continuous-15', 'Continuous 15', 'Your first non-stop row. 15 minutes at a pace you could chat at.', [easy(3), st('Steady', 15, 120, 20), easy(2)]);
  add('Beginner', 'continuous-20', 'Continuous 20', '20 minutes non-stop, a little firmer in the middle 10.', [easy(3), st('Steady', 5, 120, 20), st('Firmer', 10, 116, 21), st('Steady', 5, 120, 20), easy(2)]);
  add('Beginner', 'ladder-intro', 'Intro ladder', '2-4-6-4-2 minutes with a minute off between. A gentle step up in time.', wc([2, 4, 6, 4, 2].flatMap((t, i, a) => [st(`${t} min`, t, 118, 21), ...(i < a.length - 1 ? [easy(1, 16)] : [])])));

  // Steady state at low rates.
  for (const [min, rate] of [[20, 20], [30, 20], [30, 18], [40, 20], [45, 20], [45, 22], [50, 20], [60, 20]] as const) {
    add('Steady', `steady-${min}-r${rate}`, `Steady ${min} r${rate}`, `${min} minutes at a steady split, ${rate} strokes a minute. Builds the engine.`, [st('Easy', 4, 122, 18), st('Steady', min - 6, rate <= 18 ? 116 : rate >= 22 ? 112 : 114, rate), st('Easy', 2, 126, 18)]);
  }
  add('Steady', 'steady-30r20', 'Thirty at twenty', '30 minutes at exactly 20 strokes a minute. Hold the rate, chase the split.', [warm, st('Steady r20', 30, 112, 20), cool]);
  add('Steady', 'negative-split-30', 'Negative split 30', '3 blocks of 10 minutes, each a little quicker than the last.', wc([st('Block 1', 10, 116, 20), st('Block 2', 10, 113, 21), st('Block 3', 10, 110, 22)]));
  add('Steady', 'rate-steps-40', 'Rate steps 40', '4 × 10 minutes at 18, 20, 22, 24 strokes a minute without stopping.', wc([18, 20, 22, 24].map((r) => st(`r${r}`, 10, 124 - (r - 18) * 2, r))));

  // Long rows.
  add('Long', 'long-75', 'Long 75', '75 minutes steady. Drink and keep the technique tidy when tired.', [st('Easy', 5, 122, 18), st('Steady', 65, 116, 20), st('Easy', 5, 126, 18)]);
  add('Long', 'long-90', 'Long 90', '90 minutes, broken into three 30-minute blocks with no stop.', [st('Easy', 5, 122, 18), st('Block 1', 25, 117, 19), st('Block 2', 30, 116, 20), st('Block 3', 25, 115, 20), st('Easy', 5, 126, 18)]);
  add('Long', 'long-2x30', 'Two by thirty', '2 × 30 minutes steady with 3 minutes easy between.', wc(pieces(2, st('Steady', 30, 114, 20), easy(3))));
  add('Long', 'long-3x20', 'Three by twenty', '3 × 20 minutes at 20, 22 and 24 strokes a minute, 3 minutes easy between.', wc([20, 22, 24].flatMap((r, i) => [st(`r${r}`, 20, 116 - (r - 20), r), ...(i < 2 ? [easy(3)] : [])])));
  add('Long', 'long-hour-mix', 'The mixed hour', '60 minutes: steady with a 1-minute surge every 10 minutes.', [warm, ...rep(5, [st('Steady', 9, 114, 20), st('Surge', 1, 104, 26)]), st('Steady', 6, 116, 20), cool]);

  // Tempo: long pieces a bit quicker than steady.
  for (const [n, t] of [[2, 10], [3, 10], [2, 15], [2, 20], [4, 8], [3, 12], [5, 6], [3, 15]] as const) {
    add('Tempo', `tempo-${n}x${t}`, `Tempo ${n}×${t}`, `${n} × ${t} minutes at a strong, steady pace (22 strokes a minute), ${t >= 12 ? 3 : 2} minutes easy between.`, wc(pieces(n, st('Tempo', t, 109, 22), easy(t >= 12 ? 3 : 2))));
  }

  // Threshold: just slower than 2K pace.
  for (const [n, t, r] of [[3, 8, 3], [4, 6, 2], [5, 5, 2], [2, 12, 4], [3, 10, 3], [4, 10, 3], [6, 5, 1.5], [4, 7, 2], [3, 12, 4], [2, 15, 4]] as const) {
    add('Threshold', `thr-${n}x${t}`, `Threshold ${n}×${t}`, `${n} × ${t} minutes just slower than 2K pace at 24-26 strokes a minute, ${r} minutes easy between.`, wc(pieces(n, st('Threshold', t, t <= 6 ? 104 : 106, t <= 6 ? 26 : 24), easy(r))));
  }
  add('Threshold', 'thr-over-under', 'Over-unders', '4 × 8 minutes switching each minute between just under and just over threshold.', wc(rounds(4, rep(4, [st('Under', 1, 108, 24), st('Over', 1, 102, 28)]), easy(3))));
  add('Threshold', 'thr-build', 'Threshold build', '3 × 10 minutes where each piece is 2 seconds quicker than the last.', wc([108, 106, 104].flatMap((p, i) => [st(`Piece ${i + 1}`, 10, p, 24 + i), ...(i < 2 ? [easy(3)] : [])])));

  // Intervals: VO2 max work around 2K pace.
  for (const [n, workS, restS, pct, r] of [
    [8, 60, 60, 99, 28], [10, 60, 60, 100, 28], [6, 120, 120, 100, 28], [5, 180, 180, 101, 27], [4, 240, 240, 102, 27], [4, 300, 240, 103, 26], [3, 360, 300, 103, 26],
    [8, 90, 90, 100, 28], [6, 150, 120, 101, 28], [5, 120, 60, 101, 28], [12, 45, 45, 98, 30], [6, 210, 150, 102, 27],
  ] as const) {
    add('Intervals', `int-${n}x${workS}`, `Intervals ${n}×${mmss(workS)}`, `${n} × ${mmss(workS)} hard at about 2K pace, ${mmss(restS)} easy between.`, wc(pieces(n, { label: 'Hard', seconds: workS, splitPct: pct, spm: r }, { label: 'Easy', seconds: restS, splitPct: 130, spm: 18 })));
  }
  for (const [on, off, n] of [[30, 30, 20], [40, 20, 15], [20, 40, 20], [30, 15, 16]] as const) {
    add('Intervals', `int-${on}-${off}`, `${on}/${off} × ${n}`, `${n} rounds of ${on} seconds hard, ${off} seconds easy. Keep the hard part at the same split all the way.`, wc(rep(n, [{ label: 'On', seconds: on, splitPct: 96, spm: 30 }, { label: 'Off', seconds: off, splitPct: 135, spm: 18 }])));
  }

  // Sprints and power.
  for (const [n, s, rest] of [[10, 20, 100], [15, 15, 45], [8, 30, 90], [6, 45, 135], [10, 10, 50], [5, 60, 180]] as const) {
    add('Sprints', `spr-${n}x${s}`, `Sprints ${n}×${s} s`, `${n} all-out ${s}-second sprints with ${mmss(rest)} easy. Quality over quantity.`, wc(pieces(n, { label: 'Sprint', seconds: s, splitPct: s <= 20 ? 88 : s <= 30 ? 91 : 94, spm: 34 }, { label: 'Easy', seconds: rest, splitPct: 132, spm: 18 })));
  }
  add('Sprints', 'spr-power-tens', 'Power tens', 'Steady 20 minutes with 10 big strokes every 2 minutes.', wc(rep(10, [st('Steady', 1.7, 116, 20), { label: '10 power strokes', seconds: 20, splitPct: 90, spm: 32 }])));
  add('Sprints', 'spr-start-practice', 'Race starts', '8 race starts: 5 short, 10 long-ish, then 15 strokes at race rate, 2 minutes easy between.', wc(pieces(8, { label: 'Start', seconds: 45, splitPct: 92, spm: 34 }, easy(2))));
  add('Sprints', 'spr-500-finish', 'Finishing kick', '6 × (2 minutes at 2K pace, then 30 seconds sprint), 2 minutes easy between.', wc(rounds(6, [st('2K pace', 2, 100, 28), { label: 'Sprint', seconds: 30, splitPct: 92, spm: 34 }], easy(2))));

  // Pyramids and ladders.
  add('Pyramids', 'pyr-rate', 'Rate pyramid', 'Stroke rate steps 20-22-24-26-24-22-20, 3 minutes each, split getting quicker with the rate.', wc([20, 22, 24, 26, 24, 22, 20].map((r) => st(`${r} spm`, 3, 124 - (r - 18) * 2, r))));
  const ladder = (id: string, name: string, desc: string, mins: number[], pct: (t: number) => number) =>
    add('Pyramids', id, name, desc, wc(mins.flatMap((t, i) => [st(`${t} min`, t, pct(t), t <= 2 ? 28 : t <= 4 ? 26 : 24), ...(i < mins.length - 1 ? [easy(Math.max(1, t / 2))] : [])])));
  ladder('pyr-1234321', '1-2-3-4-3-2-1', 'Pyramid of hard minutes, half the time easy between.', [1, 2, 3, 4, 3, 2, 1], (t) => 98 + t);
  ladder('pyr-246842', '2-4-6-8-4-2', 'Build to 8 minutes, then come back down quicker.', [2, 4, 6, 8, 4, 2], (t) => 99 + t * 0.8);
  ladder('pyr-12345', 'Up the ladder', '1 to 5 minutes, getting longer and a little slower.', [1, 2, 3, 4, 5], (t) => 98 + t);
  ladder('pyr-54321', 'Down the ladder', '5 to 1 minutes, getting shorter and quicker.', [5, 4, 3, 2, 1], (t) => 98 + t);
  ladder('pyr-big', 'Big pyramid', '1-2-3-4-5-4-3-2-1 minutes. A long, honest session.', [1, 2, 3, 4, 5, 4, 3, 2, 1], (t) => 99 + t);
  add('Pyramids', 'pyr-rate-ladder', 'Rate ladder', '4 rounds of 1 minute each at 20, 24, 28 and 32 strokes a minute, 2 minutes easy between rounds.', wc(rounds(4, [20, 24, 28, 32].map((r) => st(`r${r}`, 1, 122 - (r - 20) * 1.6, r)), easy(2))));

  // Rate work: learn to change gear.
  add('Rate work', 'rate-capped-30', 'Rate cap 30', '30 minutes as hard as you like, but never above 20 strokes a minute. Power per stroke.', wc([st('Capped r20', 30, 110, 20)]));
  add('Rate work', 'rate-capped-3x10', 'Rate cap 3×10', '3 × 10 minutes capped at 18, 20 and 22 strokes a minute, 2 minutes easy.', wc([18, 20, 22].flatMap((r, i) => [st(`Cap r${r}`, 10, 116 - (r - 18) * 2, r), ...(i < 2 ? [easy(2)] : [])])));
  add('Rate work', 'rate-changes', 'Gear changes', '20 minutes changing every minute: 20, 24, 28 strokes a minute.', wc(rep(7, [st('r20', 1, 116, 20), st('r24', 1, 110, 24), st('r28', 1, 104, 28)])));
  add('Rate work', 'rate-same-split', 'Same split, different rate', '4 × 5 minutes at the same split, rating 18, 20, 22, 24. Feel the difference.', wc([18, 20, 22, 24].flatMap((r, i) => [st(`r${r}`, 5, 112, r), ...(i < 3 ? [easy(2)] : [])])));
  add('Rate work', 'rate-low-high', 'Low and high', '6 × (3 minutes at 18 strokes a minute, 1 minute at 28).', wc(rep(6, [st('Low r18', 3, 116, 18), st('High r28', 1, 103, 28)])));
  add('Rate work', 'rate-race-rhythm', 'Race rhythm', '5 × 4 minutes at race rate (30+) with long rests. Settle the rhythm.', wc(pieces(5, st('Race rhythm', 4, 101, 30), easy(3))));

  // Mixed / classic sessions.
  add('Mixed', 'mix-minute-by-minute', 'Minute by minute', '20 minutes: odd minutes steady, even minutes hard.', wc(rep(10, [st('Steady', 1, 116, 20), st('Hard', 1, 102, 26)])));
  add('Mixed', 'mix-fartlek', 'Fartlek', '30 minutes of play: varied surges from 20 seconds to 3 minutes.', wc([st('Steady', 4, 116, 20), st('Surge', 1, 102, 26), st('Steady', 3, 116, 20), { label: 'Sprint', seconds: 20, splitPct: 92, spm: 32 }, st('Steady', 3.7, 118, 20), st('Surge', 3, 104, 26), st('Steady', 4, 116, 20), st('Surge', 2, 102, 28), st('Steady', 3, 116, 20), st('Surge', 1, 100, 30), st('Steady', 5, 118, 20)]));
  add('Mixed', 'mix-ladder-30', 'Rolling 30', '30 minutes: 4 minutes steady, 2 tempo, repeated with a hard final 6.', wc([...rep(4, [st('Steady', 4, 116, 20), st('Tempo', 2, 108, 24)]), st('Hard', 6, 103, 27)]));
  add('Mixed', 'mix-descending', 'Descending 25', '25 minutes getting quicker every 5 minutes.', wc([118, 114, 110, 106, 102].map((p, i) => st(`Block ${i + 1}`, 5, p, 20 + i * 2))));
  add('Mixed', 'mix-2k-pieces', '2K broken', 'Your 2K in 4 chunks of about 2 minutes, 1 minute easy between. Hold race pace.', wc(pieces(4, st('Race pace', 2, 100, 30), easy(1))));
  add('Mixed', 'mix-race-sim', 'Race simulation', 'A 2K race shape: fast start, settle, push through the middle, sprint the end.', wc([{ label: 'Start', seconds: 40, splitPct: 95, spm: 34 }, st('Settle', 2, 101, 30), st('Middle', 2.5, 101, 30), st('Push', 1.5, 99, 32), { label: 'Sprint', seconds: 50, splitPct: 94, spm: 36 }]));
  add('Mixed', 'mix-steady-sprint', 'Steady with stingers', '25 minutes steady with a 15-second sprint every 5 minutes.', wc(rep(5, [st('Steady', 4.75, 114, 20), { label: 'Sprint', seconds: 15, splitPct: 90, spm: 34 }])));
  add('Mixed', 'mix-hour-power', 'Power hour', '60 minutes: 15 steady, 3 × 8 at threshold, 15 steady.', [warm, st('Steady', 15, 114, 20), ...pieces(3, st('Threshold', 8, 105, 25), easy(2)), st('Steady', 11, 116, 20), cool]);

  // Technique drills: slow and controlled.
  add('Technique', 'tech-pick', 'Pick drill', 'Arms only, then arms and body, then half slide, then full slide. 3 minutes each, twice through.', rep(2, ['Arms only', 'Arms and body', 'Half slide', 'Full slide'].map((l) => st(l, 3, l === 'Full slide' ? 120 : 130, l === 'Arms only' ? 26 : 20))));
  add('Technique', 'tech-pause', 'Pause drill', '20 minutes with a pause at the finish (hands away), then a pause at body over.', [easy(4), st('Pause at finish', 6, 126, 16), st('Pause at body over', 6, 124, 16), st('Normal', 6, 118, 20), easy(2)]);
  add('Technique', 'tech-legs', 'Legs only', 'Legs-only rowing to feel the drive, then full strokes keeping that feeling.', [easy(4), ...rep(3, [st('Legs only', 2, 134, 22), st('Full strokes', 3, 120, 20)]), easy(2)]);
  add('Technique', 'tech-ratio', 'Slow recovery', 'Quick drive, slow return. Keep the rate at 16-18 while the split stays honest.', [easy(4), st('Rate 16', 8, 120, 16), st('Rate 18', 8, 116, 18), easy(4)]);
  add('Technique', 'tech-feet-out', 'Feet out', 'Feet out of the straps for control at the finish. 4 × 4 minutes.', [easy(4), ...pieces(4, st('Feet out', 4, 122, 18), easy(1)), easy(2)]);

  // Recovery.
  add('Recovery', 'rec-15', 'Recovery 15', '15 minutes very easy. Loosen up.', [st('Easy', 15, 128, 18)]);
  add('Recovery', 'rec-20', 'Recovery row', '20 minutes easy with focus on long, smooth strokes.', [st('Easy', 20, 125, 18)]);
  add('Recovery', 'rec-30', 'Recovery 30', '30 minutes easy at 18 strokes a minute.', [st('Easy', 30, 124, 18)]);
  add('Recovery', 'rec-flush', 'Flush', '10 minutes easy, 5 × 20 seconds light pick-ups, 10 minutes easy.', [st('Easy', 10, 126, 18), ...rep(5, [{ label: 'Pick-up', seconds: 20, splitPct: 110, spm: 24 }, { label: 'Easy', seconds: 100, splitPct: 128, spm: 18 }]), st('Easy', 10, 126, 18)]);

  // Tests (time based; distance tests are on the Race your best and course options).
  add('Tests', '2k-test', '2K test (about 8 min)', 'Row 2,000 m as fast as you can. Your average split sets your row zones.', wc([st('2K test', 12, 100, 30)]));
  add('Tests', '30min-test', '30-minute test', '30 minutes as far as you can at a rate of 20. A classic fitness check.', wc([st('30 min r20', 30, 108, 20)]));
  add('Tests', '20min-test', '20-minute test', '20 minutes as far as you can, any rate.', wc([st('20 min test', 20, 106, 26)]));
  add('Tests', '6min-test', '6-minute test', '6 minutes all out. Shows your top-end aerobic power.', wc([st('6 min test', 6, 99, 30)]));
  add('Tests', '1min-test', '1-minute test', 'One minute flat out after a good warm up.', [warm, st('Build', 2, 110, 24), easy(2), st('1 min test', 1, 90, 36), cool]);
  return out;
}

export const ROW_WORKOUTS: RowWorkout[] = build();
// Old ids still used in saved plans and history.
const ALIASES: Record<string, string> = { 'row-steady': 'row-steady-30-r20', 'row-pyramid': 'row-pyr-rate', 'row-threshold': 'row-thr-3x8', 'row-intervals': 'row-int-8x60', 'row-2k-test': 'row-2k-test', 'row-easy': 'row-rec-20' };
export const findRowWorkout = (id: string, extra: RowWorkout[] = []) => extra.find((w) => w.id === id) ?? ROW_WORKOUTS.find((w) => w.id === (ALIASES[id] ?? id));

export const rowLength = (w: RowWorkout) => w.steps.reduce((a, s) => a + s.seconds, 0);
export function rowStepAt(w: RowWorkout, t: number) {
  let acc = 0;
  for (let i = 0; i < w.steps.length; i++) { const s = w.steps[i]; if (t < acc + s.seconds) return { index: i, step: s, remaining: acc + s.seconds - t, next: w.steps[i + 1] }; acc += s.seconds; }
  return null;
}
