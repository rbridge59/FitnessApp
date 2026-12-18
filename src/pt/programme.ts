// PT programmes: built-in ones, a coach's tailored plans, the paste-in parser and progression.
export type Progression = 'double' | 'linear' | 'reps';
export type Equip = 'barbell' | 'dumbbell' | 'ez' | 'trap' | 'smith' | 'machine' | 'body' | 'other';
/**
 * One exercise in a plan. `alt` is a planned backup (machine taken? swap with one tap, same sets and reps),
 * `prog` the progression rule (default: double progression for a rep range, linear for a fixed number),
 * `equip` what it's loaded with (guessed from the name when missing; used for plate maths).
 */
export interface PtExercise { name: string; sets: number; reps: string; kg?: number; restSec: number; note?: string; alt?: string; prog?: Progression; equip?: Equip }
export interface PtDay { name: string; exercises: PtExercise[] }
export interface PtPlan { id: string; name: string; text?: string; days: PtDay[]; by?: string; at?: string }

const ex = (name: string, sets: number, reps: string, restSec = 90, note?: string): PtExercise => ({ name, sets, reps, restSec, ...(note ? { note } : {}) });

/** Three original starter programmes. */
export const BUILT_IN: PtPlan[] = [
  {
    id: 'foundations', name: 'Full-body foundations', text: '3 days a week. Learn the main movement patterns with moderate weights.',
    days: [
      { name: 'Day A', exercises: [ex('Goblet squat', 3, '10-12'), ex('Dumbbell bench press', 3, '8-10'), ex('One-arm dumbbell row', 3, '10-12', 75, 'Each side'), ex('Glute bridge', 3, '12-15', 60), ex('Plank', 3, '30-45s', 45)] },
      { name: 'Day B', exercises: [ex('Romanian deadlift (dumbbells)', 3, '8-10'), ex('Dumbbell shoulder press', 3, '8-10'), ex('Reverse lunge', 3, '8-10', 75, 'Each leg'), ex('Incline push-up', 3, '8-12', 60), ex('Dead bug', 3, '10', 45, 'Each side')] },
      { name: 'Day C', exercises: [ex('Split squat', 3, '8-10', 75, 'Each leg'), ex('Incline dumbbell press', 3, '10-12'), ex('Chest-supported row', 3, '10-12'), ex('Lateral raise', 2, '12-15', 60), ex('Side plank', 2, '20-30s', 45, 'Each side')] },
    ],
  },
  {
    id: 'upper-lower', name: 'Upper / lower strength', text: '4 days a week. Heavier compound work with longer rests.',
    days: [
      { name: 'Upper 1', exercises: [ex('Dumbbell bench press', 4, '6-8', 120), ex('One-arm dumbbell row', 4, '6-8', 120, 'Each side'), ex('Seated dumbbell shoulder press', 3, '8-10'), ex('Hammer curl', 3, '10-12', 60), ex('Overhead triceps extension', 3, '10-12', 60)] },
      { name: 'Lower 1', exercises: [ex('Goblet squat', 4, '6-8', 120), ex('Romanian deadlift (dumbbells)', 4, '8', 120), ex('Walking lunge', 3, '10', 90, 'Each leg'), ex('Calf raise', 3, '12-15', 60), ex('Plank', 3, '45s', 45)] },
      { name: 'Upper 2', exercises: [ex('Incline dumbbell press', 4, '8-10', 120), ex('Chest-supported row', 4, '8-10', 120), ex('Arnold press', 3, '10'), ex('Rear-delt fly', 3, '12-15', 60), ex('Push-up', 2, 'max', 90)] },
      { name: 'Lower 2', exercises: [ex('Bulgarian split squat', 4, '8', 120, 'Each leg'), ex('Hip thrust (bench)', 4, '10', 90), ex('Step-up (bench)', 3, '10', 90, 'Each leg'), ex('Single-leg calf raise', 3, '12', 60), ex('Dead bug', 3, '12', 45)] },
    ],
  },
  {
    id: 'home-db', name: 'Dumbbell & bench at home', text: '3 days a week with adjustable dumbbells and a bench.',
    days: [
      { name: 'Push', exercises: [ex('Dumbbell bench press', 4, '8-10'), ex('Incline dumbbell fly', 3, '10-12', 75), ex('Seated shoulder press', 3, '8-10'), ex('Lateral raise', 3, '12-15', 60), ex('Bench dip', 3, '10-12', 60)] },
      { name: 'Pull', exercises: [ex('One-arm dumbbell row', 4, '8-10', 90, 'Each side'), ex('Dumbbell pullover', 3, '10-12', 75), ex('Rear-delt fly', 3, '12-15', 60), ex('Dumbbell curl', 3, '10-12', 60), ex('Dumbbell shrug', 3, '12-15', 60)] },
      { name: 'Legs', exercises: [ex('Goblet squat', 4, '8-10'), ex('Romanian deadlift (dumbbells)', 4, '8-10'), ex('Bulgarian split squat', 3, '8-10', 90, 'Each leg'), ex('Hip thrust (bench)', 3, '10-12', 75), ex('Calf raise', 3, '15', 45)] },
    ],
  },
];

/**
 * Turn pasted text into a plan. Understands lines like
 *   Day 1 - Push            (or "Monday:", "Upper A:", "## Legs")
 *   Bench press 4x8 @ 60kg rest 90
 *   Squat: 3 sets of 10-12, 40 kg, 2 min rest
 *   Plank 3 x 45s
 * Anything it can't read is returned in `skipped`.
 */
export function parsePlanText(text: string, name = 'My plan'): { plan: PtPlan; skipped: string[] } {
  const days: PtDay[] = []; const skipped: string[] = [];
  let day: PtDay | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^(?:[-*•]|\d{1,2}[.)])\s+/, '');
    if (!line) continue;
    const ex = parseExercise(line);
    if (ex) { if (!day) { day = { name: 'Day 1', exercises: [] }; days.push(day); } day.exercises.push(ex); continue; }
    const head = line.replace(/^#+\s*/, '').replace(/[:\-–—]+\s*$/, '').trim();
    if (/^(day|week|session|workout|mon|tue|wed|thu|fri|sat|sun|upper|lower|push|pull|legs|full|core|arms|chest|back)/i.test(head) || /[:]$/.test(line) || /^#/.test(line)) {
      day = { name: head.slice(0, 40) || `Day ${days.length + 1}`, exercises: [] }; days.push(day); continue;
    }
    skipped.push(raw.trim());
  }
  return { plan: { id: `custom-${Date.now().toString(36)}`, name, days: days.filter((d) => d.exercises.length) }, skipped };
}

export function parseExercise(line: string): PtExercise | null {
  const l = line.replace(/×/g, 'x');
  // "4x8", "4 x 8-10", "3 sets of 12", "3 sets x 10", "3x45s"
  const m = l.match(/(\d{1,2})\s*(?:x|sets?\s*(?:of|x)?)\s*(\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*(?:s|sec|secs|seconds|m|min|reps?)?|max|amrap)\b/i);
  if (!m) return null;
  const name = l.slice(0, m.index).replace(/[:\-–—,(]+\s*$/, '').trim();
  if (!name || name.length > 60) return null;
  const rest = l.slice((m.index ?? 0) + m[0].length);
  let reps = m[2].replace(/\s+/g, '').replace(/reps?$/i, '').replace(/–/g, '-');
  reps = reps.replace(/(sec|secs|seconds)$/i, 's').replace(/(min)$/i, 'm');
  const kg = rest.match(/(\d+(?:\.\d+)?)\s*kg/i);
  const lb = rest.match(/(\d+(?:\.\d+)?)\s*(?:lb|lbs)\b/i);
  const restM = rest.match(/(?:rest|r)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds|m|min|mins|minutes)?|(\d+(?:\.\d+)?)\s*(s|sec|secs|m|min|mins|minutes)\s*rest/i);
  let restSec = 90;
  if (restM) { const v = Number(restM[1] ?? restM[3]); const u = (restM[2] ?? restM[4] ?? 's').toLowerCase(); restSec = Math.round(u.startsWith('m') ? v * 60 : v); }
  const note = rest.match(/\b(each (?:side|leg|arm)|per side)\b/i)?.[1];
  return { name: name[0].toUpperCase() + name.slice(1), sets: Math.min(10, Math.max(1, Number(m[1]))), reps, restSec: Math.min(600, Math.max(0, restSec)), ...(kg ? { kg: Number(kg[1]) } : lb ? { kg: Math.round(Number(lb[1]) * 0.4536 * 2) / 2 } : {}), ...(note ? { note: note[0].toUpperCase() + note.slice(1) } : {}) };
}

/** Top of a rep range ("8-10" → 10, "12" → 12, "45s" → null). */
export function topReps(reps: string): number | null { const m = reps.match(/^(\d+)(?:-(\d+))?$/); return m ? Number(m[2] ?? m[1]) : null; }
export function bottomReps(reps: string): number | null { const m = reps.match(/^(\d+)/); return m && !/s$|m$/.test(reps) ? Number(m[1]) : null; }

export interface SetLog { reps: number | null; kg: number | null; done: boolean; missed?: boolean; warmup?: boolean; rpe?: number; hr?: number }
export interface ExerciseLog { name: string; target: string; sets: SetLog[]; swappedFrom?: string }
export interface SessionLog { at: string; planId: string; planName: string; day: string; exercises: ExerciseLog[]; note?: string; minutes: number; source?: 'web' | 'watch' | 'phone' | 'strong' | 'hevy'; gym?: string; avgHr?: number }

/** Next weight: every set hit the top of the range → add 2.5 kg (1 kg for light lifts); a missed set → keep it. */
export function nextKg(target: string, log: ExerciseLog | undefined): number | null {
  if (!log) return null;
  const kgs = log.sets.map((s) => s.kg).filter((k): k is number => k != null);
  if (!kgs.length) return null;
  const kg = Math.max(...kgs), top = topReps(target);
  const allTop = top != null && log.sets.length > 0 && log.sets.every((s) => s.done && !s.missed && (s.reps ?? 0) >= top);
  if (allTop) return kg + (kg < 10 ? 1 : 2.5);
  return kg;
}

/** Rest after a set: normal, or longer after a missed set so they recover before the next one. */
export const restAfter = (restSec: number, missed: boolean) => (missed ? Math.round(restSec * 1.5 + 30) : restSec);

export function sessionStats(s: SessionLog) {
  const sets = s.exercises.flatMap((e) => e.sets).filter((x) => !x.warmup);
  const done = sets.filter((x) => x.done && !x.missed).length, missed = sets.filter((x) => x.missed).length;
  const volumeKg = Math.round(sets.reduce((a, x) => a + (x.done && !x.missed ? (x.kg ?? 0) * (x.reps ?? 0) : 0), 0));
  return { done, missed, total: sets.length, volumeKg };
}
