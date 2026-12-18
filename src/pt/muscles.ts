// Where your training went: sets per muscle this week, what is still recovering, and what has
// gone untrained. Main muscle counts a full set, helpers half a set.
import type { Muscle } from '../library/exercises';
import { musclesFor, type DbExercise } from '../library/bigdb';
import type { SessionLog } from './programme';

export const MAP_MUSCLES: Muscle[] = ['Chest', 'Shoulders', 'Biceps', 'Triceps', 'Forearms', 'Core', 'Quads', 'Adductors', 'Calves', 'Traps', 'Back', 'Lower back', 'Glutes', 'Hamstrings'];

export interface MuscleState { muscle: Muscle; sets7d: number; lastAt: number | null; hoursSince: number | null; recovery: number /* 0 just trained … 1 fresh */ }

/** Hours a muscle needs after a hard session before it's fresh again. */
export const RECOVERY_H = 72;

export function muscleStates(logs: SessionLog[], db: DbExercise[] | null, now = Date.now()): MuscleState[] {
  const sets = new Map<Muscle, number>(), last = new Map<Muscle, number>();
  const cache = new Map<string, ReturnType<typeof musclesFor>>();
  for (const l of logs) {
    const t = Date.parse(l.at); if (!Number.isFinite(t) || t > now) continue;
    for (const e of l.exercises) {
      const n = e.sets.filter((s) => s.done && !s.missed && !s.warmup).length; if (!n) continue;
      const m = cache.get(e.name) ?? musclesFor(e.name, db); cache.set(e.name, m);
      for (const [list, w] of [[m.primary, 1], [m.secondary, 0.5]] as const) for (const mu of list) {
        if (now - t < 7 * 86400_000) sets.set(mu, (sets.get(mu) ?? 0) + n * w);
        if (w === 1 || n >= 3) last.set(mu, Math.max(last.get(mu) ?? 0, t));
      }
    }
  }
  return MAP_MUSCLES.map((muscle) => {
    const lt = last.get(muscle) ?? null, h = lt ? (now - lt) / 3600_000 : null;
    return { muscle, sets7d: Math.round((sets.get(muscle) ?? 0) * 2) / 2, lastAt: lt, hoursSince: h, recovery: h == null ? 1 : Math.min(1, h / RECOVERY_H) };
  });
}

/** A short line per mode for under the map. */
export function muscleSummary(states: MuscleState[], mode: 'volume' | 'recovery' | 'untrained'): string {
  if (mode === 'volume') { const top = [...states].filter((s) => s.sets7d > 0).sort((a, b) => b.sets7d - a.sets7d); return top.length ? `Most work this week: ${top.slice(0, 3).map((s) => `${s.muscle.toLowerCase()} (${s.sets7d} sets)`).join(', ')}. Around 10 to 20 hard sets a week per muscle suits most people.` : 'No sets logged in the last 7 days.'; }
  if (mode === 'recovery') { const rec = states.filter((s) => s.recovery < 1).sort((a, b) => a.recovery - b.recovery); return rec.length ? `Still recovering: ${rec.map((s) => `${s.muscle.toLowerCase()} (${Math.round(RECOVERY_H - (s.hoursSince ?? 0))} h to go)`).join(', ')}.` : 'Everything is fresh.'; }
  const un = states.filter((s) => s.hoursSince == null || s.hoursSince > 10 * 24);
  return un.length ? `Not trained in 10+ days: ${un.map((s) => s.muscle.toLowerCase()).join(', ')}.` : 'Every muscle group has had work in the last 10 days.';
}
