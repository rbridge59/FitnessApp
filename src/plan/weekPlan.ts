// "My week": a training plan fitted around the days and time you have. Original generator:
// 3 build weeks then an easier week, the longest session on your longest day, hard days never back to back,
// and targets from your zones (FTP, run threshold, 2K row split), which update as you get fitter.
import { BIKE_WORKOUTS, type BikeWorkout, type Interval } from '../sim/bikeWorkouts';
import type { Step, Workout } from '../sim/workouts';
import type { RowStep, RowWorkout } from '../sim/rowWorkouts';
import type { SessionType } from '../coach/tips';

export type Goal = 'fitness' | 'endurance' | 'bike' | 'run' | 'weight';
export type Level = 'new' | 'regular' | 'keen';
export type Machine = 'bike' | 'run' | 'row' | 'strength';
export interface PlanSetup {
  goal: Goal; level: Level; weeks: number; start: string; // Monday, YYYY-MM-DD
  minutes: number[]; // Mon..Sun, 0 = not available
  machines: Record<Machine, boolean>;
  thrKmh?: number;
}
export interface Planned {
  id: string; date: string; week: number; machine: Machine; type: SessionType; title: string; description: string; minutes: number;
  bike?: BikeWorkout; run?: Workout; row?: RowWorkout;
  /** Set when the session was changed from the original plan (by your recovery, a typed request or by hand). */
  changed?: { by: ChangeBy; note: string; was?: string };
  skipped?: boolean;
  added?: boolean;
}
export type ChangeBy = 'recovery' | 'text' | 'you';
/** A change to one planned session. The workout is rebuilt from the new type and length. */
export interface Change { type?: SessionType; minutes?: number; machine?: Machine; skip?: boolean; by: ChangeBy; note: string; at: string }
/** A session added on top of the generated plan. */
export interface Added { id: string; date: string; machine: Machine; type: SessionType; minutes: number; note?: string }
/** What the server sees of each session (it can't build workouts itself), for recovery checks and the weekly report. */
export interface CacheItem { id: string; date: string; machine: Machine; type: SessionType; title: string; minutes: number; skipped?: boolean }
export interface StoredPlan {
  setup: PlanSetup; moves: Record<string, string>; created: string;
  changes?: Record<string, Change>; added?: Added[];
  /** Ease off or swap sessions when recovery is poor (on unless turned off). */
  autoAdapt?: boolean;
  /** Day (YYYY-MM-DD) the recovery check last ran. */
  adaptedOn?: string;
  cache?: CacheItem[];
  /** The last recovery check that changed something (set by the server). */
  lastAdapt?: { date: string; ids: string[]; addedIds: string[]; message: string; recovery: number; undone?: boolean };
}

export const GOALS: { id: Goal; label: string; text: string }[] = [
  { id: 'fitness', label: 'All-round fitness', text: 'A mix of everything you have, with some strength.' },
  { id: 'endurance', label: 'Stamina', text: 'More long, steady sessions to go for longer.' },
  { id: 'bike', label: 'Stronger on the bike', text: 'Bike-focused, raising your FTP.' },
  { id: 'run', label: 'Faster running', text: 'Run-focused, building speed and distance.' },
  { id: 'weight', label: 'Lose weight', text: 'More frequent moderate sessions plus strength.' },
];
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => iso(new Date());
export function mondayOf(d = new Date()) { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x); }
export const addDays = (s: string, n: number) => { const d = new Date(`${s}T12:00:00`); d.setDate(d.getDate() + n); return iso(d); };

// ---------- Workout builders ----------
const clampN = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
/** Fit repeats of (work + rest) into `main` minutes. */
const fit = (main: number, work: number, rest: number, max = 8) => clampN(Math.floor((main + rest) / (work + rest)), 1, max);

function bikeW(id: string, name: string, desc: string, M: number, type: SessionType, p: number): BikeWorkout {
  const warm: Interval = { label: 'Warm up', seconds: 600, pct: 45, pctEnd: 68 }, cool: Interval = { label: 'Cool down', seconds: 300, pct: 60, pctEnd: 40 };
  const z2 = (min: number): Interval => ({ label: 'Endurance', seconds: Math.round(min * 60), pct: 67 });
  const main = Math.max(10, M - 15);
  const reps = (label: string, work: number, pct: number, rest: number, max?: number) => {
    const n = fit(main, work, rest, max), used = n * work + (n - 1) * rest, pad = Math.max(0, main - used);
    const out: Interval[] = []; if (pad >= 2) out.push(z2(pad / 2));
    for (let i = 0; i < n; i++) { out.push({ label, seconds: Math.round(work * 60), pct }); if (i < n - 1) out.push({ label: 'Recover', seconds: rest * 60, pct: 52 }); }
    if (pad >= 2) out.push(z2(pad / 2));
    return out;
  };
  let ivs: Interval[];
  switch (type) {
    case 'recovery': ivs = [{ label: 'Easy spin', seconds: M * 60, pct: 50 }]; return { id, name, description: desc, intervals: ivs };
    case 'tempo': ivs = reps('Tempo', Math.round(8 * p), 80, 4); break;
    case 'sweetspot': ivs = reps('Sweet spot', Math.round(10 * p), 90, 5); break;
    case 'threshold': ivs = reps('Threshold', Math.min(20, Math.round(9 * p)), 97, 5, 4); break;
    case 'vo2': ivs = reps('VO2 max', 3, 112, 3, 6); break;
    case 'sprint': ivs = reps('Sprint', 0.5, 160, 3, 8); break;
    default: ivs = [z2(main)];
  }
  return { id, name, description: desc, intervals: [warm, ...ivs, cool] };
}

function runW(id: string, name: string, desc: string, M: number, type: SessionType, p: number, thr: number, level: Level): Workout {
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const easy = r1(thr * 0.78), walk = 5.5;
  const warm: Step = { label: 'Walk then jog', minutes: 5, speedKmh: r1(thr * 0.65), inclinePct: 1 }, cool: Step = { label: 'Cool down walk', minutes: 4, speedKmh: walk, inclinePct: 0 };
  const main = Math.max(10, M - 9);
  const reps = (label: string, work: number, kmh: number, rest: number, max?: number): Step[] => {
    const n = fit(main, work, rest, max), pad = Math.max(0, main - n * work - (n - 1) * rest), out: Step[] = [];
    if (pad >= 2) out.push({ label: 'Easy', minutes: Math.round(pad / 2), speedKmh: easy, inclinePct: 1 });
    for (let i = 0; i < n; i++) { out.push({ label, minutes: work, speedKmh: r1(kmh), inclinePct: 1 }); if (i < n - 1) out.push({ label: 'Jog', minutes: rest, speedKmh: r1(thr * 0.7), inclinePct: 1 }); }
    if (pad >= 2) out.push({ label: 'Easy', minutes: Math.round(pad / 2), speedKmh: easy, inclinePct: 1 });
    return out;
  };
  let steps: Step[];
  if (level === 'new' && type !== 'recovery') steps = reps('Jog', Math.min(8, Math.round(2 * p + 1)), easy, 2, 10).map((s) => (s.label === 'Jog' && s.minutes === 2 ? { ...s, label: 'Walk', speedKmh: walk } : s));
  else switch (type) {
    case 'tempo': case 'sweetspot': steps = reps('Tempo', Math.round(6 * p), thr * 0.92, 2); break;
    case 'threshold': steps = reps('Threshold', Math.round(7 * p), thr, 3, 4); break;
    case 'vo2': case 'sprint': steps = reps('Fast', 3, thr * 1.08, 2, 6); break;
    case 'test': steps = [{ label: 'Time trial', minutes: 30, speedKmh: r1(thr), inclinePct: 1 }]; break;
    case 'recovery': steps = [{ label: 'Easy', minutes: main, speedKmh: r1(thr * 0.72), inclinePct: 1 }]; break;
    default: steps = [{ label: 'Easy', minutes: main, speedKmh: easy, inclinePct: 1 }];
  }
  return { id, name, kind: 'run', description: desc, steps: [warm, ...steps, cool] };
}

function rowW(id: string, name: string, desc: string, M: number, type: SessionType, p: number): RowWorkout {
  const warm: RowStep = { label: 'Warm up', seconds: 360, splitPct: 122, spm: 20 }, cool: RowStep = { label: 'Cool down', seconds: 240, splitPct: 128, spm: 18 };
  const main = Math.max(8, M - 10);
  const reps = (label: string, work: number, pct: number, spm: number, rest: number, max?: number): RowStep[] => {
    const n = fit(main, work, rest, max), out: RowStep[] = [];
    for (let i = 0; i < n; i++) { out.push({ label, seconds: Math.round(work * 60), splitPct: pct, spm }); if (i < n - 1) out.push({ label: 'Easy', seconds: rest * 60, splitPct: 126, spm: 18 }); }
    return out;
  };
  let steps: RowStep[];
  switch (type) {
    case 'tempo': case 'sweetspot': steps = reps('Steady-hard', Math.round(7 * p), 110, 22, 3); break;
    case 'threshold': steps = reps('Threshold', Math.round(7 * p), 105, 24, 3, 4); break;
    case 'vo2': case 'sprint': steps = reps('Hard', 1.5, 99, 28, 1.5, 8); break;
    case 'test': steps = [{ label: '2K test', seconds: 720, splitPct: 100, spm: 30 }]; break;
    case 'recovery': steps = [{ label: 'Easy', seconds: main * 60, splitPct: 126, spm: 18 }]; break;
    default: steps = [{ label: 'Steady', seconds: main * 60, splitPct: 116, spm: 20 }];
  }
  return { id, name, description: desc, steps: [warm, ...steps, cool] };
}

const TYPE_NAME: Record<SessionType, string> = { recovery: 'Recovery', endurance: 'Endurance', long: 'Long steady', tempo: 'Tempo', sweetspot: 'Sweet spot', threshold: 'Threshold', vo2: 'Hard intervals', sprint: 'Sprints', test: 'Fitness test', walk: 'Walk', strength: 'Strength' };
const MACHINE_NAME: Record<Machine, string> = { bike: 'Bike', run: 'Run', row: 'Row', strength: 'Strength' };

// ---------- The plan ----------
type Role = 'long' | 'key' | 'key2' | 'easy' | 'strength' | 'recovery';

function roles(n: number, strength: boolean, goal: Goal): Role[] {
  const base: Role[] = (['long', 'key', 'easy', 'key2', 'easy', 'easy', 'recovery'] as Role[]).slice(0, n);
  if (strength && n >= 3) { const i = base.lastIndexOf('easy'); if (i > 0) base[i] = 'strength'; if (goal === 'weight' || goal === 'fitness') { const j = base.lastIndexOf('easy'); if (j > 0 && n >= 5) base[j] = 'strength'; } }
  if (goal === 'endurance' && n >= 4) base[base.indexOf('key2')] = 'easy';
  if (goal === 'weight' && n >= 4) base[base.indexOf('key2')] = 'easy';
  return base;
}

/** Days for each role: longest day gets the long session, key days spread out (not next to each other). */
function assign(minutes: number[], rs: Role[]): Map<number, Role> {
  const days = minutes.map((m, i) => ({ i, m })).filter((d) => d.m >= 20).sort((a, b) => b.m - a.m || b.i - a.i);
  const out = new Map<number, Role>(), hard = new Set<number>();
  const near = (i: number) => [...hard].some((h) => Math.abs(h - i) === 1 || Math.abs(h - i) === 6);
  for (const r of rs) {
    const free = days.filter((d) => !out.has(d.i));
    if (!free.length) break;
    const isHard = r === 'long' || r === 'key' || r === 'key2';
    const pick = (isHard ? free.find((d) => !near(d.i)) : r === 'strength' ? [...free].reverse().find((d) => !hard.has(d.i)) : undefined) ?? (r === 'easy' || r === 'recovery' ? [...free].sort((a, b) => a.m - b.m)[0] : free[0]);
    out.set(pick.i, r); if (isHard) hard.add(pick.i);
  }
  return out;
}

const titleOf = (machine: Machine, type: SessionType) => type === 'test' ? (machine === 'bike' ? 'FTP ramp test' : machine === 'run' ? '30-minute run test' : machine === 'row' ? '2K row test' : 'Strength') : machine === 'strength' ? 'Strength session' : `${TYPE_NAME[type]} ${MACHINE_NAME[machine].toLowerCase()}`;
export const thrOf = (s: PlanSetup) => s.thrKmh ?? (s.level === 'new' ? 9 : s.level === 'regular' ? 11 : 12.5);
/** Progression factor for a week (1-based): intervals get longer through each block. */
export const progressOf = (week: number) => { const w = Math.max(0, week - 1); return Math.min(1.4, 1 + 0.07 * (w - Math.floor(w / 4))); };

/** One session with its workout built for the machine, type and length. */
export function makeSession(s: PlanSetup, o: { id: string; date: string; week: number; machine: Machine; type: SessionType; minutes: number; p?: number; thr?: number; phase?: string }): Planned {
  const { id, date, week, machine } = o;
  let type = o.type;
  if (machine === 'strength') type = 'strength';
  else if (type === 'strength') type = 'endurance';
  const M = Math.max(15, Math.round(o.minutes));
  const p = o.p ?? progressOf(week), thr = o.thr ?? thrOf(s);
  const title = titleOf(machine, type);
  const desc = `Week ${week}${o.phase ? ` (${o.phase})` : ''}. ${type === 'strength' ? 'Follow your PT programme or the Trainer full-body plan.' : `About ${M} minutes.`}`;
  const pl: Planned = { id, date, week, machine, type, title, description: desc, minutes: M };
  if (machine === 'bike') pl.bike = type === 'test' ? { ...BIKE_WORKOUTS[0], id } : bikeW(id, title, desc, M, type, p);
  if (machine === 'run') pl.run = runW(id, title, desc, type === 'test' ? 39 : M, type, p, thr, s.level);
  if (machine === 'row') pl.row = rowW(id, title, desc, M, type, p);
  if (pl.bike && !pl.bike.ramp) pl.minutes = Math.round(pl.bike.intervals.reduce((a, i) => a + i.seconds, 0) / 60);
  if (pl.run) pl.minutes = Math.round(pl.run.steps.reduce((a, x) => a + x.minutes, 0));
  if (pl.row) pl.minutes = Math.round(pl.row.steps.reduce((a, x) => a + x.seconds, 0) / 60);
  return pl;
}

export function buildPlan(s: PlanSetup): Planned[] {
  const cardio = (['bike', 'run', 'row'] as Machine[]).filter((m) => s.machines[m]);
  if (!cardio.length) cardio.push('bike');
  const thr = thrOf(s);
  const avail = s.minutes.filter((m) => m >= 20).length;
  const out: Planned[] = [];
  for (let w = 0; w < s.weeks; w++) {
    const lastWeek = w === s.weeks - 1 && s.weeks >= 4, recovery = !lastWeek && (w + 1) % 4 === 0;
    const p = progressOf(w + 1);
    const vol = recovery ? 0.7 : lastWeek ? 0.8 : Math.min(1, 0.85 + 0.05 * (w % 4));
    const third = w / Math.max(1, s.weeks - 1);
    const keyType: SessionType = s.level === 'new' && third < 0.5 ? 'tempo' : third < 0.34 ? (w % 2 ? 'sweetspot' : 'tempo') : third < 0.67 ? 'threshold' : 'vo2';
    const key2Type: SessionType = s.level === 'new' ? 'tempo' : third < 0.5 ? 'threshold' : 'sweetspot';
    const map = assign(s.minutes, roles(avail, s.machines.strength, s.goal));
    // Main machine for the key sessions follows the goal; easy days rotate through the others.
    const main: Machine = s.goal === 'bike' && s.machines.bike ? 'bike' : s.goal === 'run' && s.machines.run ? 'run' : cardio[w % cardio.length];
    let rot = w;
    const other = () => { const list = cardio.length > 1 ? cardio.filter((m) => m !== main) : cardio; return list[rot++ % list.length]; };
    for (const [day, role] of [...map.entries()].sort((a, b) => a[0] - b[0])) {
      const date = addDays(s.start, w * 7 + day);
      const M = Math.max(20, Math.round((s.minutes[day] * (role === 'long' ? 1 : role === 'strength' ? 0.8 : 0.9) * vol) / 5) * 5);
      let machine: Machine, type: SessionType;
      if (role === 'strength') { machine = 'strength'; type = 'strength'; }
      else if (lastWeek && (role === 'key' || role === 'key2')) { machine = role === 'key' ? main : other(); type = 'test'; }
      else if (role === 'long') { machine = s.goal === 'endurance' ? cardio[w % cardio.length] : main; type = 'long'; }
      else if (role === 'key') { machine = main; type = recovery ? 'tempo' : keyType; }
      else if (role === 'key2') { machine = other(); type = recovery ? 'endurance' : key2Type; }
      else if (role === 'recovery') { machine = other(); type = 'recovery'; }
      else { machine = other(); type = 'endurance'; }
      if (machine === 'run' && s.level === 'new' && type === 'long') type = 'endurance';
      const id = `wk-${date}-${machine}`;
      const phase = recovery ? 'easier week' : lastWeek ? 'test week' : `build ${(w % 4) + 1}`;
      out.push(makeSession(s, { id, date, week: w + 1, machine, type, minutes: M, p, thr, phase }));
    }
  }
  return out;
}

// ---------- Storage (server, with a local copy the Bike/Treadmill/Row pages read) ----------
const KEY = 'weekplan';
export function localPlan(): StoredPlan | null { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } }
export function keepLocal(p: StoredPlan | null) { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY); }
export function sessionsOf(p: StoredPlan | null): Planned[] {
  if (!p) return [];
  const weekOf = (date: string) => Math.max(1, Math.floor((Date.parse(`${date}T12:00:00`) - Date.parse(`${p.setup.start}T12:00:00`)) / (7 * 86400_000)) + 1);
  const base = [...buildPlan(p.setup), ...(p.added ?? []).map((a) => ({ ...makeSession(p.setup, { ...a, week: weekOf(a.date) }), added: true, changed: { by: 'text' as ChangeBy, note: a.note ?? 'Added' } }))];
  return base.map((s0) => {
    let s = p.moves[s0.id] ? { ...s0, date: p.moves[s0.id] } : s0;
    const c = p.changes?.[s.id];
    if (c) {
      if (c.skip) s = { ...s, skipped: true, changed: { by: c.by, note: c.note, was: s.title } };
      else {
        const rebuilt = makeSession(p.setup, { id: s.id, date: s.date, week: s.week, machine: c.machine ?? s.machine, type: c.type ?? s.type, minutes: c.minutes ?? s.minutes });
        s = { ...rebuilt, description: s.description.replace(/About \d+ minutes\./, `About ${rebuilt.minutes} minutes.`), added: s.added, changed: { by: c.by, note: c.note, was: s.title === rebuilt.title && s.minutes === rebuilt.minutes ? undefined : `${s.title}, ${s.minutes} min` } };
      }
    }
    return s;
  }).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
export const cacheOf = (p: StoredPlan | null): CacheItem[] => sessionsOf(p).map((s) => ({ id: s.id, date: s.date, machine: s.machine, type: s.type, title: s.title, minutes: s.minutes, ...(s.skipped ? { skipped: true } : {}) }));
export const findPlanned = (id: string) => sessionsOf(localPlan()).find((s) => s.id === id);
export const WEEK_PLAN = 'week';
