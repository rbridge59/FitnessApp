// Progression and lifting stats: what to lift next time and why, deloads after a stall,
// estimated 1-rep max curves, records, and a running total of everything lifted.
import { bottomReps, topReps, type ExerciseLog, type PtExercise, type SessionLog, type SetLog } from './programme';
import { guessEquip, nextUp, roundToGym, type Gym } from './plates';

export interface Target { kg: number | null; reps: number | null; why: string; deload?: boolean }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const working = (sets: SetLog[]) => sets.filter((s) => !s.warmup);

/** Every time this exercise was logged, oldest first. */
export function historyFor(name: string, logs: SessionLog[]): { at: string; log: ExerciseLog }[] {
  const n = norm(name);
  const out: { at: string; log: ExerciseLog }[] = [];
  for (const l of logs) for (const e of l.exercises) if (norm(e.name) === n && working(e.sets).length) out.push({ at: l.at, log: e });
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** Estimated 1-rep max (Epley). Sets over 12 reps say little about a max, so they're left out. */
export function e1rm(kg: number | null | undefined, reps: number | null | undefined): number | null {
  if (!kg || !reps || reps < 1 || reps > 12) return null;
  return reps === 1 ? kg : Math.round(kg * (1 + reps / 30) * 10) / 10;
}
export const bestE1rm = (sets: SetLog[]) => working(sets).filter((s) => !s.missed).reduce<number | null>((b, s) => { const v = e1rm(s.kg, s.reps); return v != null && (b == null || v > b) ? v : b; }, null);

const topKg = (sets: SetLog[]) => { const k = working(sets).filter((s) => !s.missed && s.kg != null).map((s) => s.kg!); return k.length ? Math.max(...k) : null; };
const r = (v: number) => Math.round(v * 2) / 2;

/**
 * Next session's target for one exercise, with the reason in plain English.
 * - Double progression (rep range, the default): add reps until every set reaches the top, then add load and drop back to the bottom.
 * - Linear (a fixed number of reps): add load each time every set is completed.
 * - Reps only (bodyweight / timed): add reps (or 5 s) until the top of the range.
 * Missed reps never add load. Three sessions stuck at the same weight → a 10% deload.
 */
export function targetFor(ex: PtExercise, logs: SessionLog[], gym: Gym | null = null): Target {
  const hist = historyFor(ex.name, logs);
  const lo = bottomReps(ex.reps), hi = topReps(ex.reps);
  const timed = /\d\s*(s|m)$/.test(ex.reps);
  const equip = ex.equip ?? guessEquip(ex.name);
  if (!hist.length) {
    if (ex.kg) return { kg: roundToGym(ex.kg, equip, gym, ex.name), reps: lo, why: 'First time: the weight from your plan.' };
    return { kg: null, reps: lo, why: timed ? 'First time: hold with good form.' : 'First time: pick a weight you could lift for two more reps than the target.' };
  }
  const last = hist[hist.length - 1].log;
  const sets = working(last.sets);
  const kg = topKg(sets);
  const missed = sets.some((s) => s.missed);
  const minReps = Math.min(...sets.map((s) => s.reps ?? 0));
  const allTop = hi != null && sets.length > 0 && !missed && sets.every((s) => (s.reps ?? 0) >= hi);
  const mode = ex.prog ?? (timed || !kg ? 'reps' : lo != null && hi != null && hi > lo ? 'double' : 'linear');

  if (timed) {
    const secs = Number(ex.reps.match(/\d+/)?.[0] ?? 0) * (/m$/.test(ex.reps) ? 60 : 1);
    return allTop || sets.every((s) => (s.reps ?? 0) >= secs) ? { kg, reps: null, why: `Every hold reached ${ex.reps} last time: add 5 seconds, or a harder version.` } : { kg, reps: null, why: `Aim to hold ${ex.reps} on every set.` };
  }

  // Stall: the last three sessions at the same weight and the target still not reached.
  if (kg && hist.length >= 3) {
    const last3 = hist.slice(-3).map((h) => h.log);
    const sameKg = last3.every((l) => topKg(l.sets) === kg);
    const reached = last3.some((l) => { const w = working(l.sets); return !w.some((s) => s.missed) && hi != null && w.every((s) => (s.reps ?? 0) >= hi); });
    const improving = mode === 'double' && last3.length === 3 && Math.min(...working(last3[2].sets).map((s) => s.reps ?? 0)) > Math.min(...working(last3[0].sets).map((s) => s.reps ?? 0));
    if (sameKg && !reached && !improving) {
      const d = roundToGym(r(kg * 0.9), equip, gym, ex.name);
      return { kg: d, reps: lo, deload: true, why: `Stuck at ${kg} kg for three sessions, so this is a 10% deload to ${d} kg. Build back up from here; you'll usually pass the old best within a few weeks.` };
    }
  }

  if (mode === 'reps' || !kg) {
    if (hi != null && minReps >= hi && !missed) return { kg, reps: hi, why: `Every set reached ${hi} reps. Time for a harder version${kg ? ' or more weight' : ' or added weight (a dip belt or vest)'}.` };
    const t = Math.min(hi ?? minReps + 1, minReps + 1);
    return { kg, reps: Math.max(lo ?? 1, t), why: `Last time your lowest set was ${minReps}. Aim for ${Math.max(lo ?? 1, t)} on every set.` };
  }

  if (missed) return { kg, reps: lo, why: `You missed a set at ${kg} kg last time, so the weight stays the same. Missed reps never add load.` };

  if (mode === 'linear') {
    const want = hi ?? lo ?? 5;
    if (sets.every((s) => (s.reps ?? 0) >= want)) { const n = nextUp(kg, equip, gym, ex.name); return { kg: n, reps: want, why: `Every set of ${want} done at ${kg} kg, so add ${r(n - kg)} kg.` }; }
    return { kg, reps: want, why: `Not every set reached ${want} reps at ${kg} kg yet, so stay here until they do.` };
  }

  // Double progression
  if (allTop) { const n = nextUp(kg, equip, gym, ex.name); return { kg: n, reps: lo, why: `Every set hit ${hi} reps at ${kg} kg, so add ${r(n - kg)} kg and start back at ${lo} reps.` }; }
  const aim = Math.min(hi ?? minReps + 1, Math.max(lo ?? 1, minReps + 1));
  return { kg, reps: aim, why: `Same ${kg} kg: aim for ${aim} reps on every set (your lowest last time was ${minReps}). Weight goes up once every set reaches ${hi}.` };
}

export interface LiftSummary { name: string; sessions: number; best: number | null; bestAt: string | null; last: number | null; curve: [number, number][]; topKg: number | null }

/** One row per exercise ever logged: estimated 1RM curve, best and latest. */
export function liftSummaries(logs: SessionLog[]): LiftSummary[] {
  const by = new Map<string, { name: string; pts: [number, number][]; tops: number[] }>();
  for (const l of [...logs].sort((a, b) => a.at.localeCompare(b.at))) for (const e of l.exercises) {
    const k = norm(e.name); if (!k) continue;
    const v = bestE1rm(e.sets); const t = topKg(e.sets);
    const row = by.get(k) ?? { name: e.name, pts: [], tops: [] };
    if (v != null) row.pts.push([Date.parse(l.at), v]);
    if (t != null) row.tops.push(t);
    by.set(k, row);
  }
  return [...by.values()].map((x) => {
    const best = x.pts.reduce<[number, number] | null>((b, p) => (!b || p[1] > b[1] ? p : b), null);
    return { name: x.name, sessions: Math.max(x.pts.length, x.tops.length), best: best?.[1] ?? null, bestAt: best ? new Date(best[0]).toISOString() : null, last: x.pts.at(-1)?.[1] ?? null, curve: x.pts, topKg: x.tops.length ? Math.max(...x.tops) : null };
  }).sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
}

/** Everything ever lifted (kg × reps over working sets). */
export const totalLifted = (logs: SessionLog[]) => Math.round(logs.reduce((a, l) => a + l.exercises.reduce((b, e) => b + working(e.sets).reduce((c, s) => c + (!s.missed ? (s.kg ?? 0) * (s.reps ?? 0) : 0), 0), 0), 0));

/** Is this set a new record (best estimated 1RM, or most weight) for the exercise? */
export function isRecord(name: string, set: { kg: number | null; reps: number | null }, logs: SessionLog[]): 'e1rm' | 'kg' | null {
  const h = historyFor(name, logs);
  if (!h.length || !set.kg) return null;
  const v = e1rm(set.kg, set.reps);
  const prevBest = Math.max(0, ...h.map((x) => bestE1rm(x.log.sets) ?? 0));
  const prevKg = Math.max(0, ...h.map((x) => topKg(x.log.sets) ?? 0));
  if (set.kg > prevKg) return 'kg';
  if (v != null && v > prevBest) return 'e1rm';
  return null;
}
