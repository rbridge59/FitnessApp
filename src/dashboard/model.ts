// Dashboard data (the DATA object from /api/dashboard) and pure helpers that turn it into what the
// screens show. Nothing here invents numbers: a missing input gives undefined and the card is left out.
import type { ColourName, StyleName } from './theme';

export type MetricKey = 'weight' | 'fatPct' | 'hrv' | 'hrvBaseline' | 'rhr' | 'sleepH' | 'sleepScore' | 'deep' | 'light' | 'rem' | 'awake' | 'stress' | 'battery'
  | 'steps' | 'stepsToday' | 'stepGoal' | 'weightGoal' | 'bpSys' | 'bpDia' | 'vo2' | 'spo2' | 'resp' | 'recoveryH' | 'ftp' | 'fitnessAge';
export type Source = 'garmin' | 'withings' | 'apple' | string;
export interface Metric { id: string; source: Source; unit: string; value: number; updated?: string; series?: [string, number][] }
export interface GarminActivity { id: string; start: string; name: string; type: string; durationS?: number; distanceM?: number; avgHr?: number; maxHr?: number; kcal?: number; load?: number; aerobicTE?: number; elevationM?: number }
export interface AppWorkout { start: string; kind: 'bike' | 'run' | 'row' | 'strength'; name: string; durationS: number; distanceM: number; avgHr?: number; maxHr?: number; kcal?: number; volumeKg?: number; reps?: number; source?: string; outdoor?: string }
export interface FoodDay { day: string; entries: number; kcal: number; protein: number; carbs: number; fat: number }
export interface ChecklistItem { id: string; label: string; auto?: 'steps' | 'protein' | 'food' | 'weigh' | 'bp'; target?: number }
export interface Note { kind: 'plan' | 'note' | 'workout'; text: string }
export interface Prefs {
  style: StyleName; accent: ColourName; accent2: ColourName | null; photo: string;
  goal: { title: string; date: string; detail: string } | null; trainingDays: number[];
  targets: { kcal?: number; protein?: number; carbs?: number; fat?: number } | null;
  checklist: ChecklistItem[]; notes: Note[];
}
export interface ReadinessPart { key: string; label: string; score: number; note: string }
export interface DashData {
  pulledAt: string;
  person: { name: string; initials: string; heightCm?: number; birthYear?: number; maxHr?: number; ftp?: number; thresholdKmh?: number };
  prefs: Prefs; photos: Record<string, { url: string; by: string; link: string; place: string }>;
  metrics: Partial<Record<MetricKey, Metric>>;
  garmin: { device: string; activities: GarminActivity[] };
  workouts: AppWorkout[]; food: FoodDay[];
  goals: { type: string; label?: string; target: number; unit?: string }[];
  readiness: { score: number | null; parts: ReadinessPart[]; suggestion?: { title: string; text: string } } | null;
}

const DAY = 86400_000;
export const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const parseDay = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
/** Garmin's "2026-12-13 13:09:43+00:00" and ISO strings. */
export const parseTime = (s: string) => Date.parse(String(s).replace(' ', 'T'));
export const weekStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };

export const SOURCE_NAME: Record<string, string> = { garmin: 'Garmin', withings: 'Withings', apple: 'Apple Health', app: 'Pulse app', phone: 'Pulse app', watch: 'Apple Watch', file: 'Imported file' };
export const sourceName = (s?: string) => SOURCE_NAME[s ?? 'app'] ?? s ?? 'Pulse app';

// ---------- Sessions ----------
export type Sport = 'run' | 'walk' | 'bike' | 'strength' | 'row' | 'other';
export interface Session { t: number; name: string; sport: Sport; durationS: number; distanceM?: number; avgHr?: number; kcal?: number; load?: number; volumeKg?: number; source: 'garmin' | 'app' }
export const SPORT_LABEL: Record<Sport, string> = { run: 'Run', walk: 'Walk', bike: 'Ride', strength: 'Strength', row: 'Row', other: 'Other' };

export function garminSport(type: string): Sport {
  const t = type.toLowerCase();
  if (t.includes('walk') || t.includes('hik')) return 'walk';
  if (t.includes('run')) return 'run';
  if (t.includes('bik') || t.includes('cycl') || t.includes('ride')) return 'bike';
  if (t.includes('strength') || t.includes('weight')) return 'strength';
  if (t.includes('row')) return 'row';
  return 'other';
}
export function appSport(w: AppWorkout): Sport {
  if (w.kind === 'run') return w.outdoor === 'walk' || (/walk/i.test(w.name) && !/run|jog/i.test(w.name)) ? 'walk' : 'run';
  return w.kind;
}

/** Garmin activities and app workouts in one list, newest first. App copies of Garmin imports are dropped. */
export function sessions(d: DashData): Session[] {
  const g: Session[] = d.garmin.activities.map((a) => ({ t: parseTime(a.start), name: a.name, sport: garminSport(a.type), durationS: a.durationS ?? 0, distanceM: a.distanceM, avgHr: a.avgHr, kcal: a.kcal, load: a.load, source: 'garmin' as const })).filter((s) => Number.isFinite(s.t));
  const app: Session[] = d.workouts
    .map((w) => ({ t: Date.parse(w.start), name: w.name, sport: appSport(w), durationS: w.durationS, distanceM: w.distanceM || undefined, avgHr: w.avgHr, kcal: w.kcal, volumeKg: w.volumeKg, source: 'app' as const, from: w.source }))
    .filter((s) => Number.isFinite(s.t) && !(s.from === 'garmin' && g.some((x) => Math.abs(x.t - s.t) < 15 * 60_000)))
    .map(({ from: _f, ...s }) => s);
  return [...g, ...app].sort((a, b) => b.t - a.t);
}

/** Sessions on each day of the week containing `now` (Mon..Sun). */
export function thisWeek(list: Session[], now: number) {
  const ws = weekStart(now);
  return Array.from({ length: 7 }, (_, i) => {
    const from = ws + i * DAY, to = from + DAY;
    const s = list.filter((x) => x.t >= from && x.t < to);
    return { day: dayKey(from), label: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i], count: s.length, minutes: Math.round(s.reduce((a, x) => a + x.durationS / 60, 0)) };
  });
}

/** Minutes and training load per week for the last `weeks` weeks (oldest first). */
export function weekly(list: Session[], now: number, weeks = 12) {
  const ws = weekStart(now);
  return Array.from({ length: weeks }, (_, i) => {
    const from = ws - (weeks - 1 - i) * 7 * DAY, to = from + 7 * DAY;
    const s = list.filter((x) => x.t >= from && x.t < to);
    const load = s.reduce((a, x) => a + (x.load ?? 0), 0);
    return { week: dayKey(from), sessions: s.length, minutes: Math.round(s.reduce((a, x) => a + x.durationS / 60, 0)), load: Math.round(load) };
  });
}

/** Minutes by sport over the last `days` days, biggest first. */
export function sportSplit(list: Session[], now: number, days = 90) {
  const m = new Map<Sport, number>();
  for (const s of list) if (s.t > now - days * DAY) m.set(s.sport, (m.get(s.sport) ?? 0) + s.durationS / 60);
  return [...m.entries()].map(([sport, minutes]) => ({ sport, label: SPORT_LABEL[sport], minutes: Math.round(minutes) })).filter((x) => x.minutes > 0).sort((a, b) => b.minutes - a.minutes);
}

// ---------- Series helpers ----------
export const lastPoint = (m?: Metric) => m?.series?.at(-1);
/** Values from the last `n` days (by day key), oldest first. */
export function lastDays(m: Metric | undefined, n: number, now: number) {
  if (!m?.series) return [];
  const from = dayKey(now - (n - 1) * DAY);
  return m.series.filter(([k]) => k >= from);
}
export const median = (v: number[]) => { if (!v.length) return undefined; const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined);
/**
 * Usual value: median over the 30 days before `now`, with each reading held until the next one
 * (Home Assistant only stores changes, so a quiet week still counts at its last value).
 */
export function baseline(m: Metric | undefined, now: number) {
  const s = m?.series; if (!s || s.length < 2) return undefined;
  const vals: number[] = [];
  for (let t = parseDay(dayKey(now)) - 30 * DAY; t < parseDay(dayKey(now)); t += DAY) {
    const k = dayKey(t);
    const p = [...s].reverse().find(([d]) => d <= k);
    if (p) vals.push(p[1]);
  }
  return vals.length >= 7 ? median(vals) : undefined;
}
/** Days since the metric last changed (from its daily series, else its update time). */
export function ageDays(m: Metric | undefined, now: number) {
  const p = lastPoint(m);
  const t = p ? parseDay(p[0]) : m?.updated ? Date.parse(m.updated) : NaN;
  return Number.isFinite(t) ? Math.floor((parseDay(dayKey(now)) - parseDay(dayKey(t))) / DAY) : undefined;
}

// ---------- Status ----------
export type Status = 'good' | 'warn' | 'bad';
/** Home blood pressure, using the NHS home-reading thresholds (high is 135/85 or above). */
export function bpStatus(sys: number, dia: number): { status: Status; label: string } {
  if (sys >= 135 || dia >= 85) return { status: 'bad', label: 'Above 135/85' };
  if (sys >= 120 || dia >= 80) return { status: 'warn', label: 'Raised' };
  return { status: 'good', label: 'In range' };
}
export function readinessStatus(score: number): { status: Status; label: string } {
  return score >= 75 ? { status: 'good', label: 'Ready' } : score >= 50 ? { status: 'warn', label: 'Steady' } : { status: 'bad', label: 'Recover' };
}

// ---------- Daily checklist ----------
/** Whether the data already shows an item done today (manual ticks are kept separately in the browser). */
export function autoDone(item: ChecklistItem, d: DashData, now: number): { done: boolean; note?: string } | null {
  const today = dayKey(now);
  const food = d.food.find((f) => f.day === today);
  switch (item.auto) {
    case 'steps': {
      const m = d.metrics.stepsToday;
      if (!m || ageDays(m, now) !== 0) return null;
      return { done: m.value >= (item.target ?? 6000), note: `${Math.round(m.value).toLocaleString('en-GB')} so far (${sourceName(m.source)})` };
    }
    case 'protein': return food ? { done: food.protein >= (item.target ?? 140), note: `${Math.round(food.protein)} g logged` } : null;
    case 'food': return food ? { done: food.entries > 0, note: food.entries ? `${food.entries} logged today` : undefined } : null;
    case 'weigh': return d.metrics.weight ? { done: lastPoint(d.metrics.weight)?.[0] === today } : null;
    case 'bp': return d.metrics.bpSys ? { done: lastPoint(d.metrics.bpSys)?.[0] === today } : null;
    default: return null;
  }
}

// ---------- 5K plan ----------
export interface Phase { name: string; from: number; to: number; text: string }
/**
 * Phases from the first training day in January (or now, if later) to the goal date:
 * a walking base, the app's 9-week Walk to 5K plan (27 sessions, 3 a week), building, then hold and test.
 */
export function phases(goalDate: string, now: number): Phase[] {
  const end = parseDay(goalDate);
  const start = Math.max(parseDay('2027-01-01'), parseDay(dayKey(now)));
  const base = start + 4 * 7 * DAY, plan = base + 9 * 7 * DAY, test = end - 6 * 7 * DAY;
  const list: Phase[] = [
    { name: 'Walking base', from: start, to: base, text: 'Brisk 30-minute walks on your three days' },
    { name: 'Walk to 5K', from: base, to: plan, text: 'The 27-session plan in the app, 3 runs a week' },
    { name: 'Build', from: plan, to: test, text: '25 to 35 minutes of easy continuous running' },
    { name: 'Hold and test', from: test, to: end, text: 'Keep it easy, then run 5K without stopping' },
  ];
  return list.filter((p) => p.to > p.from);
}
export const phaseAt = (list: Phase[], t: number) => list.find((p) => t >= p.from && t < p.to);

// ---------- Headlines ----------
export const fmt = (v: number | undefined, dp = 0) => (v === undefined || !Number.isFinite(v) ? '–' : v.toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
export const daysUntil = (date: string, now: number) => Math.round((parseDay(date) - parseDay(dayKey(now))) / DAY);
