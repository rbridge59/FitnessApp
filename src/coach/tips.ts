// Coach tips for every workout: what the session is for, how to pace it, fuelling, and feedback afterwards.
// Rules-based and written for this app.
import type { BikeWorkout } from '../sim/bikeWorkouts';
import type { Workout } from '../sim/workouts';
import type { RowWorkout } from '../sim/rowWorkouts';

export type Machine = 'bike' | 'run' | 'row' | 'strength';
export type SessionType = 'recovery' | 'endurance' | 'long' | 'tempo' | 'sweetspot' | 'threshold' | 'vo2' | 'sprint' | 'test' | 'walk' | 'strength';
export interface Shape { machine: Machine; minutes: number; type: SessionType; hardMinutes: number }

const typeFromPct = (top: number, hard: number, minutes: number): SessionType =>
  top >= 140 ? 'sprint' : top >= 105 ? 'vo2' : top >= 95 ? 'threshold' : top >= 86 ? 'sweetspot' : top >= 76 ? 'tempo' : top <= 56 ? 'recovery' : minutes >= 75 ? 'long' : hard > 0 ? 'tempo' : 'endurance';

export function shapeBike(w: BikeWorkout): Shape {
  if (w.ramp) return { machine: 'bike', minutes: 20, type: 'test', hardMinutes: 10 };
  const minutes = w.intervals.reduce((a, i) => a + i.seconds, 0) / 60;
  const top = Math.max(...w.intervals.map((i) => Math.max(i.pct, i.pctEnd ?? 0)));
  const hard = w.intervals.filter((i) => i.pct >= 76).reduce((a, i) => a + i.seconds, 0) / 60;
  return { machine: 'bike', minutes, type: typeFromPct(top, hard, minutes), hardMinutes: hard };
}
export function shapeRun(w: Workout, thrKmh = 12): Shape {
  const minutes = w.steps.reduce((a, s) => a + s.minutes, 0);
  if (w.kind === 'walk') return { machine: 'run', minutes, type: 'walk', hardMinutes: 0 };
  if (/time trial|test/i.test(w.name)) return { machine: 'run', minutes, type: 'test', hardMinutes: minutes * 0.8 };
  const pct = (s: { speedKmh: number }) => (s.speedKmh / thrKmh) * 100;
  const top = Math.max(...w.steps.map(pct));
  const hard = w.steps.filter((s) => pct(s) >= 88).reduce((a, s) => a + s.minutes, 0);
  const t: SessionType = top >= 104 ? 'vo2' : top >= 96 ? 'threshold' : top >= 88 ? 'tempo' : minutes >= 45 ? 'long' : 'endurance';
  return { machine: 'run', minutes, type: t, hardMinutes: hard };
}
export function shapeRow(w: RowWorkout): Shape {
  const minutes = w.steps.reduce((a, s) => a + s.seconds, 0) / 60;
  if (/test/i.test(w.name)) return { machine: 'row', minutes, type: 'test', hardMinutes: 8 };
  const fastest = Math.min(...w.steps.map((s) => s.splitPct));
  const hard = w.steps.filter((s) => s.splitPct <= 110).reduce((a, s) => a + s.seconds, 0) / 60;
  const t: SessionType = fastest <= 100 ? 'vo2' : fastest <= 107 ? 'threshold' : fastest <= 112 ? 'tempo' : fastest >= 124 ? 'recovery' : 'endurance';
  return { machine: 'row', minutes, type: t, hardMinutes: hard };
}

const FOCUS: Record<SessionType, string> = {
  recovery: 'Recovery: help your body absorb the hard work. Easy is the whole point.',
  endurance: 'Aerobic base: the foundation everything else is built on.',
  long: 'Long and steady: builds stamina and teaches your body to use fat for fuel.',
  tempo: 'Tempo: raises the pace you can hold for a long time without blowing up.',
  sweetspot: 'Sweet spot: a lot of fitness for the time spent, just under threshold.',
  threshold: 'Threshold: lifts the effort you can hold for about an hour.',
  vo2: 'VO2 max: raises your aerobic ceiling. Short, very hard, with proper recovery.',
  sprint: 'Sprints: power and speed. Quality over quantity.',
  test: 'Test day: an honest effort now sets your zones for the next few weeks.',
  walk: 'Walking: low impact, burns calories and builds the habit.',
  strength: 'Strength: stronger muscles protect joints and make every other session easier.',
};

const PACING: Record<SessionType, string[]> = {
  recovery: ["If it feels like training, it's too hard. Keep it light the whole way.", 'Spin or stride smoothly; this is about blood flow, not fitness.'],
  endurance: ["You should be able to talk in full sentences. If you can't, ease off.", 'Hold the effort steady; avoid surges on little hills.'],
  long: ['Start slower than you think: the last 20 minutes should feel like the first.', 'Break it into chunks of 15 minutes and check form at each one.'],
  tempo: ['Settle into a rhythm in the first minute rather than charging the start.', 'Breathing deep and steady, short sentences only.'],
  sweetspot: ['Hold the target, not above it. The gains come from the time spent, not the peak.', 'Stay seated and smooth; relax your shoulders and grip.'],
  threshold: ['The first rep should feel controlled. If it feels hard straight away, drop 5%.', 'Count down in 5-minute blocks; focus only on the block you are in.'],
  vo2: ['Get to the target in the first 30 seconds, then hold it. Breathing will be heavy; that is right.', 'Use the full recovery. Going too hard in the rests ruins the next rep.'],
  sprint: ['Fully recover between sprints. Each one should be as good as the first.', 'Explosive start, then hold the form to the end of the sprint.'],
  test: ['Pace evenly: start a little conservative and build. A blown first half wrecks the result.', "Be fresh: easy day before, and don't test on a low readiness score."],
  walk: ['Tall posture, relaxed shoulders, short quick steps rather than long ones.', 'Swing your arms; it lifts the heart rate and keeps you upright.'],
  strength: ['Control the lowering phase; 2 to 3 seconds down.', 'Stop a set when form slips. A clean rep beats an extra rep.'],
};

const MACHINE: Record<Machine, Partial<Record<SessionType | 'any', string[]>>> = {
  bike: {
    any: ['Cadence around 85 to 95 rpm keeps the load off your knees.', 'Use ERG mode for intervals so you can focus on holding form.'],
    vo2: ['Shift to an easier gear just before each rep so cadence stays high.'], sprint: ['Turn ERG mode off for sprints so you can go all out.'],
    long: ['Change hand position every 10 minutes and stand for 20 seconds every quarter hour.'],
  },
  run: {
    any: ['A 1% incline makes the treadmill feel closer to running outside.', 'Land with your feet under your hips, not out in front.'],
    vo2: ['Hold the handrails only to step on and off; never during the reps.'], long: ['Sip water every 10 minutes from a bottle within reach.'],
    walk: ['Add incline rather than speed if you want it harder; it is kinder on joints.'],
  },
  row: {
    any: ['Legs, then body, then arms on the drive. Arms, body, then legs on the way back.', 'Recovery should take about twice as long as the drive.'],
    vo2: ['Keep the stroke rate in check: power comes from the legs, not rating up.'], tempo: ['Long strokes: full compression at the catch, finish to the lower ribs.'],
    test: ['First 500 m a second or two slower than target, settle, then empty the tank in the last 500.'],
  },
  strength: { any: ['Breathe out on the effort.', 'Rest 60 to 90 seconds between sets for muscle, 2 to 3 minutes for heavy sets.'] },
};

function fuel(s: Shape): string {
  if (s.minutes >= 90) return 'Over 90 minutes: take 40 to 60 g of carbohydrate an hour (an energy drink or a banana) and drink to thirst.';
  if (s.minutes >= 60 && s.hardMinutes >= 20) return 'Eat a light carb snack 1 to 2 hours before and keep a drink to hand.';
  if (s.type === 'recovery' || s.type === 'walk') return 'Water is all you need. Eat a normal meal afterwards.';
  return 'Have water to hand. A protein-rich meal or snack within an hour afterwards helps recovery.';
}

export interface Tips { focus: string; tips: string[] }

/** Tips for a session before you start. Readiness is 0-100 from the Health page, if known. */
export function tipsFor(s: Shape, ctx: { readiness?: number | null; hour?: number } = {}): Tips {
  const pick = (a?: string[]) => (a ?? []).slice(0, 2);
  const tips = [...pick(PACING[s.type]), ...pick(MACHINE[s.machine][s.type]), ...(MACHINE[s.machine].any ?? []).slice(0, 1), fuel(s)];
  const r = ctx.readiness;
  if (r != null && r < 40 && s.hardMinutes > 0) tips.unshift(`Your readiness is low (${r}). Consider swapping this for an easy session, or drop the targets by 5 to 10%.`);
  else if (r != null && r >= 75 && s.hardMinutes > 0) tips.unshift(`Readiness ${r}: a good day to hit the targets.`);
  if (ctx.hour !== undefined && ctx.hour < 8 && s.hardMinutes > 0) tips.push('Early start: take a longer warm-up; your body needs more time to wake up in the morning.');
  return { focus: FOCUS[s.type], tips };
}

export interface Done { durationS: number; plannedS?: number; avgPower?: number; targetAvgW?: number; avgHr?: number; maxHr?: number; userMaxHr?: number; hrDriftPct?: number }

/** Feedback after the session. */
export function feedbackFor(s: Shape, d: Done): string[] {
  const out: string[] = [];
  const pct = d.plannedS ? d.durationS / d.plannedS : 1;
  if (pct >= 0.95) out.push('Session completed in full. Nice work.');
  else if (pct >= 0.7) out.push(`You did ${Math.round(pct * 100)}% of the planned time. That still counts; listen to your body.`);
  else if (d.plannedS) out.push('A short one today. If you stopped because it felt too hard, repeat it before moving on in your plan.');
  if (d.avgPower && d.targetAvgW) {
    const r = d.avgPower / d.targetAvgW;
    if (r > 1.06 && (s.type === 'endurance' || s.type === 'recovery' || s.type === 'long')) out.push('You rode above the targets on an easy day. Keeping easy days easy makes the hard days better.');
    else if (r < 0.9 && s.hardMinutes > 0) out.push('Power was under target. If that keeps happening, your FTP may be set too high, or you need more rest.');
    else out.push('Power was right on target.');
  }
  if (d.avgHr && d.userMaxHr) {
    const z = d.avgHr / d.userMaxHr;
    if ((s.type === 'endurance' || s.type === 'long' || s.type === 'recovery' || s.type === 'walk') && z > 0.8) out.push(`Average heart rate was ${Math.round(z * 100)}% of max, high for an easy session. Slow down a touch next time.`);
    if (s.type === 'endurance' && z < 0.65) out.push('Heart rate stayed low: this was nicely aerobic.');
  }
  if (d.hrDriftPct !== undefined && d.hrDriftPct > 6 && s.minutes >= 40) out.push(`Heart rate drifted up ${Math.round(d.hrDriftPct)}% in the second half at the same effort: a sign of heat or low fuel. Drink and fan more next time.`);
  out.push(s.hardMinutes > 15 ? 'Tomorrow: easy or rest. Protein and sleep are where the gains happen.' : 'You should be fresh for a harder session tomorrow.');
  return out;
}

/** Heart-rate drift (%) between the first and second half of a steady session. */
export function hrDrift(hr: (number | undefined)[]): number | undefined {
  const v = hr.filter((x): x is number => !!x);
  if (v.length < 600) return undefined;
  const h = Math.floor(v.length / 2), a = v.slice(60, h), b = v.slice(h);
  const avg = (x: number[]) => x.reduce((p, q) => p + q, 0) / x.length;
  return ((avg(b) - avg(a)) / avg(a)) * 100;
}
