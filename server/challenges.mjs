// Challenges between accounts: pure logic (no I/O), so it is easy to test.
// Only totals for the challenge's own measure are shared, and only by people who joined.

export const METRICS = {
  bike_km: { label: 'Cycling distance', unit: 'km', kinds: ['bike'], value: (w) => (w.distanceM ?? 0) / 1000 },
  run_km: { label: 'Running and walking distance', unit: 'km', kinds: ['run'], value: (w) => (w.distanceM ?? 0) / 1000 },
  row_km: { label: 'Rowing distance', unit: 'km', kinds: ['row'], value: (w) => (w.distanceM ?? 0) / 1000 },
  any_km: { label: 'Distance (bike, run and row)', unit: 'km', kinds: ['bike', 'run', 'row'], value: (w) => (w.distanceM ?? 0) / 1000 },
  active_min: { label: 'Training time', unit: 'min', value: (w) => (w.durationS ?? 0) / 60 },
  sessions: { label: 'Workouts', unit: 'workouts', value: () => 1 },
  strength_kg: { label: 'Weight lifted', unit: 'kg', kinds: ['strength'], value: (w) => w.volumeKg ?? 0 },
  climb_m: { label: 'Climbing', unit: 'm', kinds: ['bike', 'run'], value: (w) => w.climbM ?? 0 },
};

const DAY = 86400_000;
const round = (v) => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
/** Start of the start day to the end of the end day (dates as YYYY-MM-DD, local time). */
export const span = (c) => [new Date(`${c.start}T00:00:00`).getTime(), new Date(`${c.end}T00:00:00`).getTime() + DAY];

/** One person's total for a challenge from their workouts. */
export function total(c, workouts = []) {
  const m = METRICS[c.metric];
  if (!m) return 0;
  const [a, b] = span(c);
  return round(workouts.filter((w) => { const t = Date.parse(w.start); return t >= a && t < b && (!m.kinds || m.kinds.includes(w.kind)); }).reduce((s, w) => s + m.value(w), 0));
}

/** Leaderboard: highest first, ties share a place. entries: [{ id, name, total }]. */
export function standings(c, entries) {
  const sorted = [...entries].sort((x, y) => y.total - x.total || x.name.localeCompare(y.name));
  let place = 0, prev = null;
  return sorted.map((e, i) => {
    if (e.total !== prev) { place = i + 1; prev = e.total; }
    return { ...e, place, pct: c.target ? Math.min(100, Math.round((100 * e.total) / c.target)) : null, done: !!c.target && e.total >= c.target };
  });
}

export function status(c, now = Date.now()) {
  const [a, b] = span(c);
  return now < a ? 'upcoming' : now >= b ? 'finished' : 'live';
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Check and tidy a new challenge from the browser. Throws with status 400 on bad input. */
export function cleanChallenge(b, by, now = Date.now()) {
  const bad = (m) => Object.assign(new Error(m), { status: 400 });
  if (!METRICS[b.metric]) throw bad('Pick what the challenge measures');
  if (!isDate(b.start) || !isDate(b.end)) throw bad('Pick a start and end date');
  const c = { start: b.start, end: b.end };
  const [a, e] = span(c);
  if (e <= a) throw bad('The end date must be on or after the start date');
  if (e - a > 366 * DAY) throw bad('Challenges can last up to a year');
  if (e < now) throw bad('That challenge would already be over');
  const name = String(b.name ?? '').trim().slice(0, 60) || `${METRICS[b.metric].label} challenge`;
  const target = Number(b.target) > 0 ? Math.min(1e6, Number(b.target)) : null;
  return { id: `ch-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name, metric: b.metric, target, start: b.start, end: b.end,
    note: b.note ? String(b.note).slice(0, 200) : undefined, createdBy: { id: by.id, name: by.name }, at: new Date(now).toISOString(), members: [by.id], cheers: [] };
}

/** Add a cheer from one member to another (at most one per pair per day). */
export function cheer(c, from, to, now = Date.now()) {
  if (from === to) throw Object.assign(new Error("You can't cheer yourself"), { status: 400 });
  if (!c.members.includes(from) || !c.members.includes(to)) throw Object.assign(new Error('Only people in the challenge can cheer each other'), { status: 400 });
  const day = new Date(now).toISOString().slice(0, 10);
  if ((c.cheers ?? []).some((x) => x.from === from && x.to === to && x.at.slice(0, 10) === day)) return c;
  return { ...c, cheers: [...(c.cheers ?? []), { from, to, at: new Date(now).toISOString() }].slice(-500) };
}
