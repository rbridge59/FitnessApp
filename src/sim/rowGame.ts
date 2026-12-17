// The rower's game layer: your saved state (custom workouts, boat, personal bests with ghost traces),
// rowing levels, badges, daily/weekly/monthly challenges and boats you unlock. Original names and rules.
import type { WorkoutSummary } from '../activity';
import type { RowWorkout } from './rowWorkouts';
import { ROW_COURSES } from './rowCourses';

// ---------------------------------------------------------------- saved state
export interface RowBest { key: string; seconds: number; at: string; trace: [number, number][] /* [s, m] */ }
export interface RowState { custom: RowWorkout[]; boat: string; bests: Record<string, RowBest>; courses: Record<string, number> /* id -> times finished */; ghostWins: number; updatedAt: number }
const KEY = 'row.state';
const empty = (): RowState => ({ custom: [], boat: 'classic', bests: {}, courses: {}, ghostWins: 0, updatedAt: 0 });

export function loadRowState(): RowState {
  try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return empty(); }
}
let pushTimer: ReturnType<typeof setTimeout> | undefined;
export function saveRowState(s: RowState, sync = true): RowState {
  const next = { ...s, updatedAt: Date.now() };
  localStorage.setItem(KEY, JSON.stringify(next));
  if (sync) { clearTimeout(pushTimer); pushTimer = setTimeout(() => { void pushRowState(next); }, 800); }
  return next;
}
async function pushRowState(s: RowState) {
  const { api } = await import('../api');
  await api('/api/rowing', { method: 'PUT', body: s }).catch(() => {});
}
/** Merge the server copy (other devices) with this browser's: newest wins, bests keep the faster. */
export async function pullRowState(): Promise<RowState> {
  const local = loadRowState();
  try {
    const { api } = await import('../api');
    const r = await api<{ rowing: RowState | null }>('/api/rowing');
    const remote = r.rowing;
    if (!remote) { if (local.updatedAt) void pushRowState(local); return local; }
    const newer = (remote.updatedAt ?? 0) > local.updatedAt ? remote : local;
    const bests: Record<string, RowBest> = { ...remote.bests };
    for (const [k, b] of Object.entries(local.bests)) if (!bests[k] || b.seconds < bests[k].seconds) bests[k] = b;
    const courses: Record<string, number> = { ...remote.courses };
    for (const [k, n] of Object.entries(local.courses)) courses[k] = Math.max(n, courses[k] ?? 0);
    const merged = { ...empty(), ...newer, bests, courses, ghostWins: Math.max(remote.ghostWins ?? 0, local.ghostWins) };
    localStorage.setItem(KEY, JSON.stringify(merged));
    return merged;
  } catch { return local; }
}

// ---------------------------------------------------------------- personal bests and ghosts
export const PB_DISTANCES = [500, 1000, 2000, 5000, 6000, 10000, 21097];
export const pbLabel = (key: string) => {
  if (key.startsWith('course-')) return ROW_COURSES.find((c) => `course-${c.id}` === key)?.name ?? key;
  const m = +key.slice(1); return m === 21097 ? 'Half marathon' : m >= 1000 ? `${m / 1000}K` : `${m} m`;
};
/** Time (s) at which the samples first reached `m` metres, interpolated. */
export function timeAt(samples: { elapsed: number; distance: number }[], m: number): number | null {
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (b.distance >= m) return a.elapsed + ((b.elapsed - a.elapsed) * (m - a.distance)) / Math.max(1e-6, b.distance - a.distance);
  }
  return null;
}
/**
 * Look at a finished row for new bests: every standard distance it covered from the start, and the course
 * if it was rowed on one. Returns the keys that improved.
 */
export function recordBests(state: RowState, samples: { elapsed: number; distance: number }[], courseId?: string): { state: RowState; improved: { key: string; seconds: number; was?: number }[] } {
  const bests = { ...state.bests }, improved: { key: string; seconds: number; was?: number }[] = [];
  const keys = PB_DISTANCES.map((m) => ({ key: `d${m}`, m }));
  if (courseId) { const c = ROW_COURSES.find((x) => x.id === courseId); if (c) keys.push({ key: `course-${c.id}`, m: c.lengthM }); }
  for (const { key, m } of keys) {
    const t = timeAt(samples, m);
    if (t === null) continue;
    const old = bests[key];
    if (old && old.seconds <= t) continue;
    const upto = samples.filter((s) => s.distance <= m);
    const trace = upto.filter((_s, i) => i % 3 === 0).map((s) => [Math.round(s.elapsed * 10) / 10, Math.round(s.distance * 10) / 10] as [number, number]);
    trace.push([Math.round(t * 10) / 10, m]);
    bests[key] = { key, seconds: Math.round(t * 10) / 10, at: new Date().toISOString(), trace };
    improved.push({ key, seconds: t, was: old?.seconds });
  }
  return { state: { ...state, bests }, improved };
}
/** Where the ghost was after t seconds. */
export function ghostAt(b: RowBest, t: number): number {
  const tr = b.trace;
  if (!tr.length || t <= tr[0][0]) return tr[0]?.[1] ?? 0;
  for (let i = 1; i < tr.length; i++) if (t <= tr[i][0]) { const [t0, d0] = tr[i - 1], [t1, d1] = tr[i]; return d0 + ((d1 - d0) * (t - t0)) / Math.max(1e-6, t1 - t0); }
  return tr[tr.length - 1][1];
}

// ---------------------------------------------------------------- boats
export interface BoatPaint { hull: number; trim: number; blade: number; ghost?: boolean }
export interface Boat { id: string; name: string; paint: BoatPaint; unlock: string; level?: number; badge?: string }
export const BOATS: Boat[] = [
  { id: 'classic', name: 'Club single', paint: { hull: 0xf8fafc, trim: 0xf26b1d, blade: 0xf26b1d }, unlock: 'Yours from the start', level: 1 },
  { id: 'navy', name: 'Midnight', paint: { hull: 0x1e3a8a, trim: 0xf8fafc, blade: 0xf8fafc }, unlock: 'Reach rowing level 2', level: 2 },
  { id: 'racing-red', name: 'Racing red', paint: { hull: 0xdc2626, trim: 0x111827, blade: 0xf8fafc }, unlock: 'Reach rowing level 3', level: 3 },
  { id: 'forest', name: 'Forest', paint: { hull: 0x166534, trim: 0xfacc15, blade: 0xfacc15 }, unlock: 'Reach rowing level 5', level: 5 },
  { id: 'carbon', name: 'Carbon', paint: { hull: 0x1f2937, trim: 0x9ca3af, blade: 0x38bdf8 }, unlock: 'Reach rowing level 8', level: 8 },
  { id: 'sunset', name: 'Sunset', paint: { hull: 0xfb923c, trim: 0x7c3aed, blade: 0x7c3aed }, unlock: 'Reach rowing level 12', level: 12 },
  { id: 'gold', name: 'Gold', paint: { hull: 0xeab308, trim: 0x78350f, blade: 0xfef3c7 }, unlock: 'Reach rowing level 20', level: 20 },
  { id: 'regatta', name: 'Regatta', paint: { hull: 0xfdf6e3, trim: 0xbe185d, blade: 0x15803d }, unlock: 'Finish the Henley Regatta course', badge: 'course-henley' },
  { id: 'two-blues', name: 'Two blues', paint: { hull: 0x0c2340, trim: 0x8fc5ec, blade: 0x8fc5ec }, unlock: 'Finish the Championship Course', badge: 'course-boat-race' },
  { id: 'phantom', name: 'Phantom', paint: { hull: 0xe5e7eb, trim: 0x6366f1, blade: 0x6366f1 }, unlock: 'Beat your own ghost 5 times', badge: 'ghost-5' },
  { id: 'million', name: 'Millionaire', paint: { hull: 0x0f172a, trim: 0xeab308, blade: 0xeab308 }, unlock: 'Row 1,000,000 metres in total', badge: 'million' },
];
export const GHOST_PAINT: BoatPaint = { hull: 0xc7d2fe, trim: 0xa5b4fc, blade: 0xa5b4fc, ghost: true };
export function myBoatPaint(): BoatPaint { const id = loadRowState().boat; return (BOATS.find((b) => b.id === id) ?? BOATS[0]).paint; }

// ---------------------------------------------------------------- badges, levels, challenges
export interface RowBadge { id: string; name: string; text: string; earned: boolean; progress?: string }
export interface Challenge { id: string; period: 'Daily' | 'Weekly' | 'Monthly'; text: string; target: number; value: number; unit: string; xp: number; done: boolean }

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const mondayOf = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const hash = (s: string) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const km = (m: number) => Math.round(m / 100) / 10;

type Pick = (rows: WorkoutSummary[]) => number;
interface Template { id: string; text: (n: number) => string; sizes: number[]; unit: string; value: Pick; xp: number }
const metres: Pick = (r) => r.reduce((a, w) => a + w.distanceM, 0);
const minutes: Pick = (r) => Math.round(r.reduce((a, w) => a + w.durationS, 0) / 60);
const sessions: Pick = (r) => r.length;
const strokes: Pick = (r) => r.reduce((a, w) => a + (w.strokes ?? 0), 0);
const longest: Pick = (r) => Math.round(Math.max(0, ...r.map((w) => w.durationS)) / 60);
const hard: Pick = (r) => r.filter((w) => /interval|threshold|sprint|pyramid|tempo|test|race|over-under|ladder/i.test(`${w.name} ${w.plannedId ?? ''}`)).length;
const coursesDone: Pick = (r) => new Set(r.map((w) => w.plannedId).filter((x) => x?.startsWith('course-'))).size;
const DAILY: Template[] = [
  { id: 'd-metres', text: (n) => `Row ${n.toLocaleString()} m today`, sizes: [3000, 5000, 6000], unit: 'm', value: metres, xp: 60 },
  { id: 'd-minutes', text: (n) => `Row for ${n} minutes today`, sizes: [15, 20, 30], unit: 'min', value: minutes, xp: 60 },
  { id: 'd-strokes', text: (n) => `Take ${n} strokes today`, sizes: [400, 600, 800], unit: 'strokes', value: strokes, xp: 60 },
  { id: 'd-hard', text: () => 'Do one hard workout today (intervals, threshold, sprints, a test or a race)', sizes: [1], unit: '', value: hard, xp: 80 },
];
const WEEKLY: Template[] = [
  { id: 'w-km', text: (n) => `Row ${n} km this week`, sizes: [15, 20, 30], unit: 'm', value: metres, xp: 200 },
  { id: 'w-sessions', text: (n) => `Row ${n} times this week`, sizes: [3, 4], unit: 'rows', value: sessions, xp: 200 },
  { id: 'w-long', text: (n) => `One row of ${n} minutes or more this week`, sizes: [40, 45, 60], unit: 'min', value: longest, xp: 150 },
  { id: 'w-course', text: () => 'Row any famous course this week', sizes: [1], unit: '', value: coursesDone, xp: 150 },
];
const MONTHLY: Template[] = [
  { id: 'm-km', text: (n) => `Row ${n} km this month`, sizes: [60, 80, 100], unit: 'm', value: metres, xp: 600 },
  { id: 'm-sessions', text: (n) => `Row ${n} times this month`, sizes: [10, 12, 16], unit: 'rows', value: sessions, xp: 500 },
  { id: 'm-courses', text: (n) => `Row ${n} different famous courses this month`, sizes: [2, 3], unit: 'courses', value: coursesDone, xp: 500 },
  { id: 'm-hard', text: (n) => `Do ${n} hard workouts this month`, sizes: [6, 8], unit: 'workouts', value: hard, xp: 500 },
];

function pickChallenges(period: Challenge['period'], key: string, list: Template[], count: number, rows: WorkoutSummary[]): Challenge[] {
  const h = hash(key), out: Challenge[] = [], used = new Set<number>();
  for (let i = 0; out.length < count && i < 20; i++) {
    const idx = (h + i * 7) % list.length; if (used.has(idx)) continue; used.add(idx);
    const t = list[idx], size = t.sizes[(h >>> (i + 3)) % t.sizes.length];
    const target = t.unit === 'm' && period !== 'Daily' ? size * 1000 : size;
    const value = t.value(rows);
    out.push({ id: `${key}:${t.id}`, period, text: t.text(size), target, value: Math.min(value, target), unit: t.unit, xp: t.xp, done: value >= target });
  }
  return out;
}

/** The current daily (2), weekly (2) and monthly (2) challenges, with progress from your rows. */
export function currentChallenges(rows: WorkoutSummary[], now = new Date()): Challenge[] {
  const row = rows.filter((w) => w.kind === 'row');
  const today = dayKey(now), mon = mondayOf(now), month = today.slice(0, 7);
  const inDay = row.filter((w) => dayKey(new Date(w.start)) === today);
  const inWeek = row.filter((w) => new Date(w.start) >= mon);
  const inMonth = row.filter((w) => dayKey(new Date(w.start)).startsWith(month));
  return [...pickChallenges('Daily', `day-${today}`, DAILY, 2, inDay), ...pickChallenges('Weekly', `week-${dayKey(mon)}`, WEEKLY, 2, inWeek), ...pickChallenges('Monthly', `month-${month}`, MONTHLY, 2, inMonth)];
}

/** XP from every challenge you've completed, worked out again from history (so it never goes out of step). */
function pastChallengeXp(rows: WorkoutSummary[]): number {
  const row = rows.filter((w) => w.kind === 'row');
  if (!row.length) return 0;
  const days = new Set(row.map((w) => dayKey(new Date(w.start))));
  let xp = 0;
  const seenWeeks = new Set<string>(), seenMonths = new Set<string>();
  for (const d of days) {
    const date = new Date(`${d}T12:00:00`);
    xp += pickChallenges('Daily', `day-${d}`, DAILY, 2, row.filter((w) => dayKey(new Date(w.start)) === d)).filter((c) => c.done).reduce((a, c) => a + c.xp, 0);
    const mon = mondayOf(date), wk = dayKey(mon);
    if (!seenWeeks.has(wk)) { seenWeeks.add(wk); const sun = new Date(mon); sun.setDate(sun.getDate() + 7); xp += pickChallenges('Weekly', `week-${wk}`, WEEKLY, 2, row.filter((w) => { const t = new Date(w.start); return t >= mon && t < sun; })).filter((c) => c.done).reduce((a, c) => a + c.xp, 0); }
    const mo = d.slice(0, 7);
    if (!seenMonths.has(mo)) { seenMonths.add(mo); xp += pickChallenges('Monthly', `month-${mo}`, MONTHLY, 2, row.filter((w) => dayKey(new Date(w.start)).startsWith(mo))).filter((c) => c.done).reduce((a, c) => a + c.xp, 0); }
  }
  return xp;
}

export function rowingProgress(rows: WorkoutSummary[], state: RowState) {
  const row = rows.filter((w) => w.kind === 'row');
  const total = row.reduce((a, w) => a + w.distanceM, 0);
  const longestM = Math.max(0, ...row.map((w) => w.distanceM));
  const days = [...new Set(row.map((w) => dayKey(new Date(w.start))))].sort();
  let streak = 0, run = 0;
  for (let i = 0; i < days.length; i++) { run = i && Date.parse(days[i]) - Date.parse(days[i - 1]) === 864e5 ? run + 1 : 1; streak = Math.max(streak, run); }
  const b2k = state.bests.d2000?.seconds;
  const courseCount = ROW_COURSES.filter((c) => state.courses[c.id]).length;
  const b = (id: string, name: string, text: string, earned: boolean, progress?: string): RowBadge => ({ id, name, text, earned, progress: earned ? undefined : progress });
  const badges: RowBadge[] = [
    b('first-row', 'Catch!', 'Finish your first row.', row.length > 0),
    b('ten-rows', 'Regular crew', 'Row 10 times.', row.length >= 10, `${row.length}/10`),
    b('fifty-rows', 'Boat club', 'Row 50 times.', row.length >= 50, `${row.length}/50`),
    b('hundred-k', '100K club', 'Row 100 km in total.', total >= 100_000, `${km(total)}/100 km`),
    b('half', 'Half marathon', 'Row 21,097 m in one go.', longestM >= 21097, `${km(longestM)}/21.1 km`),
    b('2k-done', 'Two thousand', 'Row a 2K (any workout that passes 2,000 m counts).', !!b2k),
    b('sub8', 'Under eight', 'Row 2K in under 8 minutes.', !!b2k && b2k < 480, b2k ? `best ${fmtTime(b2k)}` : undefined),
    b('sub7', 'Under seven', 'Row 2K in under 7 minutes.', !!b2k && b2k < 420, b2k ? `best ${fmtTime(b2k)}` : undefined),
    b('streak5', 'Five in a row', 'Row 5 days running.', streak >= 5, `${streak}/5 days`),
    b('course-henley', 'Temple Island', 'Finish the Henley Regatta course.', !!state.courses.henley),
    b('course-boat-race', 'Putney to Mortlake', 'Finish the Championship Course.', !!state.courses['boat-race']),
    b('all-courses', 'Grand tour', 'Finish every famous course.', courseCount === ROW_COURSES.length, `${courseCount}/${ROW_COURSES.length}`),
    b('ghost-1', 'Ghostbuster', 'Beat your own ghost.', state.ghostWins >= 1),
    b('ghost-5', 'Haunted', 'Beat your own ghost 5 times.', state.ghostWins >= 5, `${state.ghostWins}/5`),
    b('million', 'Millionaire', 'Row 1,000,000 metres in total.', total >= 1_000_000, `${km(total)}/1000 km`),
  ];
  // XP: 1 per 10 m, 100 per badge, plus every challenge completed.
  const xp = Math.round(total / 10 + badges.filter((x) => x.earned).length * 100 + pastChallengeXp(row));
  let level = 1, need = 1000, acc = 0;
  while (xp >= acc + need) { acc += need; level++; need = Math.round(need * 1.2); }
  const earned = new Set(badges.filter((x) => x.earned).map((x) => x.id));
  const boats = BOATS.map((bt) => ({ ...bt, unlocked: bt.level ? level >= bt.level : !!bt.badge && earned.has(bt.badge) }));
  return { totalM: total, badges, xp, level, levelStartXp: acc, nextLevelXp: acc + need, boats };
}

export const fmtTime = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${x.toFixed(1).padStart(4, '0')}`; };
