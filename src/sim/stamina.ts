// "Stamina 10": an original 10-week plan alternating bike and treadmill, 4 sessions a week.
// Base (weeks 1-3) -> recovery (4) -> build: tempo and threshold (5-7) -> recovery (8)
// -> peak: longer hard intervals (9) -> taper and tests (10).
import { BIKE_WORKOUTS, type BikeWorkout, type Interval } from './bikeWorkouts';
import type { Step, Workout } from './workouts';

export const STAMINA_PLAN = 'stamina10';
export interface StaminaSession { id: string; week: number; n: number; machine: 'bike' | 'run'; name: string; description: string; bike?: BikeWorkout; run?: Workout }

// ---- bike helpers (targets as % of FTP) ----
const m = (min: number) => min * 60;
const bWarm: Interval = { label: 'Warm up', seconds: m(10), pct: 45, pctEnd: 68 };
const bCool: Interval = { label: 'Cool down', seconds: m(5), pct: 60, pctEnd: 40 };
const z2 = (min: number): Interval => ({ label: 'Endurance', seconds: m(min), pct: 67 });
const rec = (min: number): Interval => ({ label: 'Recover', seconds: m(min), pct: 52 });
const effort = (label: string, n: number, min: number, pct: number, restMin: number): Interval[] =>
  Array.from({ length: n }, (_, i) => [{ label, seconds: m(min), pct }, ...(i < n - 1 ? [rec(restMin)] : [])]).flat();
const bike = (main: Interval[]) => [bWarm, ...main, bCool];

// ---- treadmill helpers (km/h, scaled by the Intensity setting on the Treadmill page) ----
const EASY = 9, STEADY = 10, TEMPO = 11, THRESH = 12, FAST = 13, WALK = 5.5;
const rWarm: Step = { label: 'Walk then jog warm up', minutes: 6, speedKmh: 7, inclinePct: 1 };
const rCool: Step = { label: 'Cool down', minutes: 5, speedKmh: WALK, inclinePct: 0 };
const run = (label: string, minutes: number, speedKmh: number, inclinePct = 1): Step => ({ label, minutes, speedKmh, inclinePct });
const reps = (n: number, hard: Step, easy: Step) => Array.from({ length: n }, (_, i) => (i < n - 1 ? [hard, easy] : [hard])).flat();
const treadmill = (main: Step[]) => [rWarm, ...main, rCool];

type Def = { machine: 'bike' | 'run'; name: string; what: string; bike?: Interval[]; run?: Step[]; ramp?: boolean };
const B = (name: string, what: string, main: Interval[]): Def => ({ machine: 'bike', name, what, bike: bike(main) });
const R = (name: string, what: string, main: Step[]): Def => ({ machine: 'run', name, what, run: treadmill(main) });

const WEEKS: Def[][] = [
  /* 1 base */ [B('Endurance ride', '40 min steady in zone 2.', [z2(40)]), R('Easy run', '20 min at an easy, chatty pace.', [run('Easy', 20, EASY)]),
    B('Endurance + tempo', 'Zone 2 with three 3-min tempo lifts.', [z2(10), ...effort('Tempo', 3, 3, 80, 4), z2(8)]), R('Run-walk', '6 x (4 min easy, 1 min walk).', reps(6, run('Easy', 4, EASY), run('Walk', 1, WALK)))],
  /* 2 base */ [B('Endurance ride', '50 min in zone 2.', [z2(50)]), R('Easy run', '25 min easy.', [run('Easy', 25, EASY)]),
    B('Endurance + tempo', 'Three 6-min tempo blocks.', [z2(8), ...effort('Tempo', 3, 6, 84, 4), z2(8)]), R('Easy hills', '28 min easy with two 3-min climbs at 4%.', [run('Easy', 10, EASY), run('Climb', 3, EASY - 0.5, 4), run('Easy', 6, EASY), run('Climb', 3, EASY - 0.5, 4), run('Easy', 6, EASY)])],
  /* 3 base */ [B('Long endurance', '60 min in zone 2.', [z2(60)]), R('Easy run', '30 min easy.', [run('Easy', 30, EASY)]),
    B('Sweet spot', 'Three 8-min blocks at 88% FTP.', [z2(5), ...effort('Sweet spot', 3, 8, 88, 4), z2(5)]), R('Tempo taster', '4 x 4 min steady-hard with 2 min easy.', reps(4, run('Tempo', 4, STEADY), run('Easy', 2, EASY - 1)))],
  /* 4 recovery */ [B('Easy endurance', 'Recovery week: 35 min easy.', [z2(35)]), R('Easy run', 'Recovery week: 20 min easy.', [run('Easy', 20, EASY)]),
    B('Spin + openers', '25 min easy spin with four 1-min efforts.', [{ label: 'Easy spin', seconds: m(10), pct: 55 }, ...effort('Opener', 4, 1, 100, 2), { label: 'Easy spin', seconds: m(5), pct: 55 }]), R('Easy run', '20 min easy, legs fresh.', [run('Easy', 20, EASY)])],
  /* 5 build */ [B('Threshold 2x12', 'Two 12-min efforts at 92% FTP.', [z2(5), ...effort('Threshold', 2, 12, 92, 5), z2(5)]), R('Tempo 3x6', '3 x 6 min at tempo pace.', reps(3, run('Tempo', 6, TEMPO), run('Easy', 2, EASY - 1))),
    B('Long endurance', '70 min zone 2.', [z2(70)]), R('Hill repeats', '6 x 2 min at 6% with 2 min flat jog.', reps(6, run('Climb', 2, STEADY, 6), run('Jog', 2, EASY - 1, 0)))],
  /* 6 build */ [B('Threshold 2x15', 'Two 15-min efforts at 95% FTP.', [z2(5), ...effort('Threshold', 2, 15, 95, 5), z2(5)]), R('Tempo 2x10', '2 x 10 min at tempo pace.', reps(2, run('Tempo', 10, TEMPO), run('Easy', 3, EASY - 1))),
    B('Endurance + sweet spot', '75 min with three 5-min sweet spot blocks.', [z2(20), ...effort('Sweet spot', 3, 5, 90, 5), z2(20)]), R('Long run', '40 min easy.', [run('Easy', 40, EASY)])],
  /* 7 build */ [B('Threshold 3x12', 'Three 12-min efforts at 95% FTP.', [z2(5), ...effort('Threshold', 3, 12, 95, 5), z2(5)]), R('Threshold 3x8', '3 x 8 min at threshold pace.', reps(3, run('Threshold', 8, THRESH), run('Easy', 3, EASY - 1))),
    B('Long endurance', '80 min zone 2.', [z2(80)]), R('Long run', '45 min easy, last 5 min steady.', [run('Easy', 40, EASY), run('Steady', 5, STEADY)])],
  /* 8 recovery */ [B('Easy endurance', 'Recovery week: 40 min easy.', [z2(40)]), R('Easy run', 'Recovery week: 25 min easy.', [run('Easy', 25, EASY)]),
    B('Spin + openers', '25 min easy with four 1-min efforts.', [{ label: 'Easy spin', seconds: m(10), pct: 55 }, ...effort('Opener', 4, 1, 105, 2), { label: 'Easy spin', seconds: m(5), pct: 55 }]), R('Easy run', '25 min easy.', [run('Easy', 25, EASY)])],
  /* 9 peak */ [B('VO2 5x4', 'Five 4-min efforts at 110% FTP.', [z2(5), ...effort('VO2', 5, 4, 110, 4), z2(5)]), R('Intervals 5x3', '5 x 3 min fast with 2 min jog.', reps(5, run('Fast', 3, FAST), run('Jog', 2, EASY - 1))),
    B('Threshold 2x20', 'Two 20-min efforts at 95% FTP.', [z2(5), ...effort('Threshold', 2, 20, 95, 5), z2(5)]), R('Long run', '50 min easy.', [run('Easy', 50, EASY)])],
  /* 10 taper */ [B('Sharpener', 'Short and sharp: four 3-min efforts at 110%.', [z2(10), ...effort('VO2', 4, 3, 110, 3), z2(5)]), R('Easy + strides', '25 min easy with six 20-s quick strides.', [run('Easy', 15, EASY), ...reps(6, run('Stride', 1 / 3, FAST + 1), run('Easy', 4 / 3, EASY - 1)), run('Easy', 2, EASY)]),
    { machine: 'bike', name: 'FTP ramp test', what: 'Measure your new FTP and compare with week 1.', ramp: true }, R('30-min time trial', 'Run 30 min at the best steady pace you can hold; note your distance.', [run('Time trial', 30, TEMPO)])],
];

export const STAMINA: StaminaSession[] = WEEKS.flatMap((week, wi) => week.map((d, di) => {
  const id = `st-${wi + 1}-${di + 1}`;
  const phase = wi < 3 ? 'Base' : wi === 3 || wi === 7 ? 'Recovery' : wi < 7 ? 'Build' : wi === 8 ? 'Peak' : 'Taper and test';
  const name = `Stamina · Week ${wi + 1} (${phase}): ${d.name}`;
  const description = `${d.what} ${d.machine === 'bike' ? 'Targets follow your FTP; use ERG mode.' : 'Speeds follow the Intensity setting.'}`;
  if (d.machine === 'bike') {
    const ramp = BIKE_WORKOUTS.find((w) => w.id === 'ftp-ramp')!;
    return { id, week: wi + 1, n: di + 1, machine: 'bike', name, description, bike: d.ramp ? { ...ramp, id, name, description } : { id, name, description, intervals: d.bike! } };
  }
  return { id, week: wi + 1, n: di + 1, machine: 'run', name, description, run: { id, name, kind: 'run', description, steps: d.run! } };
}));

export const STAMINA_BIKE = STAMINA.filter((s) => s.bike).map((s) => s.bike!);
export const STAMINA_RUN = STAMINA.filter((s) => s.run).map((s) => s.run!);
export const sessionMinutes = (s: StaminaSession) => s.bike ? (s.bike.ramp ? 20 : s.bike.intervals.reduce((a, i) => a + i.seconds, 0) / 60) : s.run!.steps.reduce((a, x) => a + x.minutes, 0);
