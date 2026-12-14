// "Walk to 5K": an original 9-week plan, 3 sessions a week, building from short
// jog/walk intervals to 30+ minutes of continuous running.
import type { Step, Workout } from './workouts';

const WALK = 5.5, BRISK = 6, JOG = 8;
const warm: Step = { label: 'Brisk walk warm up', minutes: 5, speedKmh: BRISK, inclinePct: 1 };
const cool: Step = { label: 'Walk cool down', minutes: 5, speedKmh: 5, inclinePct: 0 };
const jog = (m: number): Step => ({ label: 'Jog', minutes: m, speedKmh: JOG, inclinePct: 1 });
const walk = (m: number): Step => ({ label: 'Walk', minutes: m, speedKmh: WALK, inclinePct: 1 });
const reps = (n: number, j: number, w: number) => Array.from({ length: n }, (_, i) => (i < n - 1 ? [jog(j), walk(w)] : [jog(j)])).flat();

// Each session is the main set (warm up and cool down are added).
const SESSIONS: Step[][][] = [
  /* 1 */ [reps(8, 1, 1.5), reps(8, 1, 1.5), reps(9, 1, 1.5)],
  /* 2 */ [reps(6, 1.5, 2), reps(7, 1.5, 2), reps(6, 2, 2)],
  /* 3 */ [reps(5, 2.5, 2), reps(5, 3, 2), reps(4, 3.5, 2)],
  /* 4 */ [reps(4, 4, 2), reps(4, 4.5, 2), reps(3, 6, 2)],
  /* 5 */ [reps(3, 7, 2), reps(2, 10, 2.5), [jog(16)]],
  /* 6 */ [reps(2, 11, 2), [jog(12), walk(1.5), jog(10)], [jog(20)]],
  /* 7 */ [[jog(22)], [jog(24)], [jog(25)]],
  /* 8 */ [[jog(26)], [jog(27)], [jog(28)]],
  /* 9 */ [[jog(29)], [jog(30)], [{ label: 'Run your 5K', minutes: 40, speedKmh: JOG, inclinePct: 1 }]],
];

const mins = (steps: Step[]) => steps.reduce((a, s) => a + s.minutes, 0);
const describe = (main: Step[]) => {
  const jogs = main.filter((s) => s.label !== 'Walk');
  if (jogs.length === 1) return `${jogs[0].minutes} minutes of steady jogging.`;
  const walks = main.filter((s) => s.label === 'Walk');
  return `${jogs.length} jogs of ${jogs[0].minutes} min${walks.length ? ` with ${walks[0].minutes} min walks between` : ''} (${mins(jogs)} min jogging in all).`;
};

export const PLAN_5K: (Workout & { week: number; day: number })[] = SESSIONS.flatMap((week, wi) =>
  week.map((main, di) => ({
    id: `p5k-${wi + 1}-${di + 1}`, week: wi + 1, day: di + 1, kind: 'run' as const,
    name: `5K plan · Week ${wi + 1}, run ${di + 1}`,
    description: (wi === 8 && di === 2 ? 'Graduation: run 5 km at your own pace. The plan stops when you choose Finish, so stop once the distance shows 5.00 km. ' : describe(main)) +
      ' Five minutes of walking before and after. Rest a day between runs; repeat a run if it felt too hard.',
    steps: [warm, ...main, cool],
  })));

const KEY = 'p5k.done';
export const plan5kDone = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };
export function markPlan5k(id: string) {
  const d = new Set(plan5kDone()); d.add(id);
  localStorage.setItem(KEY, JSON.stringify([...d]));
}
export const resetPlan5k = () => localStorage.removeItem(KEY);
/** The first session not yet done (or undefined when the plan is complete). */
export const nextPlan5k = () => { const d = new Set(plan5kDone()); return PLAN_5K.find((s) => !d.has(s.id)); };
