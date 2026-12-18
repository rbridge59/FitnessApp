// The full exercise library: about 870 exercises from the public-domain Free Exercise DB
// (github.com/yuhonas/free-exercise-db, Unlicense), each with start and end photos that we flip
// between as a demo. Loaded on demand from /exdb/exercises.json; photos come through our server,
// which keeps a copy, so they still load if GitHub is slow.
import { findExercise, type Muscle } from './exercises';

/** Compact shape of public/exdb/exercises.json. */
export interface DbExercise { id: string; name: string; eq: string; p: string[]; s: string[]; lv: 'b' | 'i' | 'e'; c: string; st: string[]; im: string[] }

let cache: Promise<DbExercise[]> | null = null;
export const loadDb = (): Promise<DbExercise[]> => (cache ??= fetch('/exdb/exercises.json').then((r) => { if (!r.ok) throw new Error('Library not available'); return r.json(); }).catch((e) => { cache = null; throw e; }));
export const imgUrl = (x: DbExercise, i: number) => `/api/exdb/img/${encodeURIComponent(x.id)}/${encodeURIComponent(x.im[i] ?? '0.jpg')}`;
export const LEVEL = { b: 'Beginner', i: 'Intermediate', e: 'Expert' } as const;

/** Their muscle names → ours (used by filters and the muscle map). */
export const DB_MUSCLE: Record<string, Muscle> = {
  quadriceps: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', abductors: 'Glutes', adductors: 'Adductors', calves: 'Calves',
  chest: 'Chest', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms', abdominals: 'Core',
  lats: 'Back', 'middle back': 'Back', 'lower back': 'Lower back', traps: 'Traps', neck: 'Traps',
};
export const DB_EQUIPMENT = ['body only', 'dumbbell', 'barbell', 'kettlebells', 'cable', 'machine', 'bands', 'e-z curl bar', 'medicine ball', 'exercise ball', 'foam roll', 'other'];
export const musclesOf = (x: DbExercise) => ({ primary: [...new Set(x.p.map((m) => DB_MUSCLE[m]).filter(Boolean))], secondary: [...new Set(x.s.map((m) => DB_MUSCLE[m]).filter(Boolean))] });

const norm = (s: string) => s.toLowerCase().replace(/\(([^)]*)\)/g, ' $1 ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|with|a|on)\b/g, ' ').replace(/s\b/g, '').replace(/\s+/g, ' ').trim();
const words = (s: string) => new Set(norm(s).split(' ').filter(Boolean));

/** Best library match for a name typed in a plan or imported from another app ("Bench Press (Barbell)"). */
export function findDb(name: string, db: DbExercise[]): DbExercise | undefined {
  const k = norm(name);
  const exact = db.find((x) => norm(x.name) === k);
  if (exact) return exact;
  const w = words(name); if (!w.size) return undefined;
  let best: DbExercise | undefined, score = 0;
  for (const x of db) {
    const v = words(x.name); let both = 0; for (const t of w) if (v.has(t)) both++;
    const s = both / (w.size + v.size - both);
    if (s > score) { score = s; best = x; }
  }
  return score >= 0.5 ? best : undefined;
}

export function filterDb(db: DbExercise[], q: string, muscle: Muscle | '', eq: string): DbExercise[] {
  const t = q.trim().toLowerCase();
  return db.filter((x) => (!eq || x.eq === eq) && (!muscle || x.p.some((m) => DB_MUSCLE[m] === muscle)) && (!t || x.name.toLowerCase().includes(t) || x.p.some((m) => m.includes(t))));
}

/** Muscles an exercise works: our own guides first, then the full library, then a guess from the name. */
export function musclesFor(name: string, db: DbExercise[] | null): { primary: Muscle[]; secondary: Muscle[] } {
  const own = findExercise(name);
  if (own) return { primary: own.muscles.slice(0, 1).filter((m) => m !== 'Whole body'), secondary: own.muscles.slice(1).filter((m) => m !== 'Whole body') };
  const x = db && findDb(name, db);
  if (x) return musclesOf(x);
  const n = name.toLowerCase();
  const g = (p: Muscle[], s: Muscle[] = []) => ({ primary: p, secondary: s });
  if (/deadlift|good morning/.test(n)) return g(['Hamstrings', 'Glutes'], ['Lower back', 'Back']);
  if (/squat|leg press|lunge|step-?up/.test(n)) return g(['Quads', 'Glutes'], ['Hamstrings']);
  if (/leg curl|hamstring/.test(n)) return g(['Hamstrings']);
  if (/hip thrust|bridge|glute/.test(n)) return g(['Glutes'], ['Hamstrings']);
  if (/calf/.test(n)) return g(['Calves']);
  if (/bench|chest|push-?up|press-?up|fly|pec/.test(n)) return g(['Chest'], ['Triceps', 'Shoulders']);
  if (/overhead press|shoulder press|military|lateral|raise|arnold/.test(n)) return g(['Shoulders'], ['Triceps']);
  if (/row|pull-?up|chin-?up|pulldown|pull-down/.test(n)) return g(['Back'], ['Biceps']);
  if (/shrug/.test(n)) return g(['Traps']);
  if (/curl/.test(n)) return g(['Biceps'], ['Forearms']);
  if (/tricep|pushdown|extension|skull|dip/.test(n)) return g(['Triceps']);
  if (/plank|crunch|sit-?up|ab |abs|core|dead bug|twist/.test(n)) return g(['Core']);
  return g([]);
}

/** Exercises that hit the same main muscle with different kit: for "machine taken?". */
export function swapsFor(name: string, db: DbExercise[], limit = 5): DbExercise[] {
  const want = musclesFor(name, db).primary[0];
  if (!want) return [];
  const self = findDb(name, db);
  const n = norm(name);
  return db.filter((x) => x !== self && x.c === 'strength' && x.p.some((m) => DB_MUSCLE[m] === want) && norm(x.name) !== n)
    .sort((a, b) => (a.lv === 'b' ? 0 : 1) - (b.lv === 'b' ? 0 : 1) || (a.eq === self?.eq ? 1 : 0) - (b.eq === self?.eq ? 1 : 0) || a.name.length - b.name.length)
    .slice(0, limit);
}
