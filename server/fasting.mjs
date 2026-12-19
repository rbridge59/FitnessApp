// Fasting timer: one fast at a time, a target length, and a history with streaks.
// Stages are rough guides from the time since your last meal, not measurements.

export const PRESETS = [
  { id: '13', label: '13:11 gentle', hours: 13 },
  { id: '16', label: '16:8', hours: 16 },
  { id: '18', label: '18:6', hours: 18 },
  { id: '20', label: '20:4', hours: 20 },
  { id: '23', label: 'One meal a day', hours: 23 },
  { id: '36', label: '36 hours', hours: 36 },
];
export const STAGES = [
  { from: 0, label: 'Digesting', text: 'Blood sugar rises and falls after your last meal.' },
  { from: 4, label: 'Settling', text: 'Insulin falls back towards its baseline.' },
  { from: 12, label: 'Fat burning', text: 'Your body leans more on stored fat for fuel.' },
  { from: 16, label: 'Deeper fast', text: 'Ketone levels start to climb.' },
  { from: 24, label: 'Long fast', text: 'Drink water and stop if you feel unwell.' },
];
const H = 3600_000;

export const emptyFasting = () => ({ active: null, history: [], targetH: 16 });

export function stageAt(hours) { let s = STAGES[0]; for (const x of STAGES) if (hours >= x.from) s = x; return s; }

export function start(state, { at, targetH } = {}, now = Date.now()) {
  if (state.active) throw Object.assign(new Error('A fast is already running'), { status: 409 });
  const t = Number.isFinite(Date.parse(at)) ? Math.min(Date.parse(at), now) : now;
  const target = Math.min(72, Math.max(1, Number(targetH) || state.targetH || 16));
  state.active = { start: new Date(t).toISOString(), targetH: target };
  state.targetH = target;
  return state.active;
}

export function stop(state, { at } = {}, now = Date.now()) {
  if (!state.active) throw Object.assign(new Error('No fast is running'), { status: 409 });
  const end = Number.isFinite(Date.parse(at)) ? Math.min(Date.parse(at), now) : now;
  const hours = Math.max(0, (end - Date.parse(state.active.start)) / H);
  const done = { start: state.active.start, end: new Date(end).toISOString(), targetH: state.active.targetH, hours: Math.round(hours * 100) / 100, met: hours >= state.active.targetH };
  state.history = [done, ...state.history].slice(0, 1000);
  state.active = null;
  return done;
}

/** Where things stand now: elapsed, remaining, stage, plus streak and averages from history. */
export function status(state, now = Date.now()) {
  const a = state.active;
  let current = null;
  if (a) {
    const hours = (now - Date.parse(a.start)) / H;
    current = { ...a, hours: Math.round(hours * 100) / 100, pct: Math.min(100, Math.round((100 * hours) / a.targetH)), endsAt: new Date(Date.parse(a.start) + a.targetH * H).toISOString(), stage: stageAt(hours) };
  }
  const recent = state.history.filter((f) => Date.parse(f.end) > now - 30 * 24 * H);
  // Streak: consecutive days (back from today or yesterday) with a fast that met its target.
  const metDays = new Set(state.history.filter((f) => f.met).map((f) => new Date(f.end).toDateString()));
  let streak = 0;
  for (let d = new Date(now); ; d.setDate(d.getDate() - 1)) {
    if (metDays.has(d.toDateString())) streak++;
    else if (!(streak === 0 && d.toDateString() === new Date(now).toDateString())) break;
  }
  return { current, targetH: state.targetH, streak, last30: { count: recent.length, met: recent.filter((f) => f.met).length, avgH: recent.length ? Math.round((10 * recent.reduce((s, f) => s + f.hours, 0)) / recent.length) / 10 : null }, history: state.history.slice(0, 30), presets: PRESETS };
}
