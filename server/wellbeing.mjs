// Pure logic for goals, readiness, alerts and the weekly summary. No I/O here, so it is easy to test.

/** Home Assistant sensors to use for each signal, best first (same idea as the Health page). */
export const PATTERNS = {
  rhr: [/^sensor\.garmin_connect_resting_heart_rate$/, /^sensor\.apple_resting_heart_rate$/],
  hrv: [/garmin_connect_.*hrv.*(last_night|average)/, /garmin_connect_.*hrv/, /^sensor\.apple_hrv$/],
  sleep: [/garmin_connect_sleep_duration/, /garmin_connect_sleeping_time/, /^sensor\.apple_sleep_hours$/, /withings_total_sleep/],
  sleepScore: [/^sensor\.garmin_connect_sleep_score$/, /withings_sleep_score/],
  steps: [/^sensor\.garmin_connect_steps$/, /^sensor\.apple_steps$/],
  weight: [/^sensor\.withings_weight$/, /^sensor\.apple_weight$/, /^sensor\.garmin_connect_weight$/],
  battery: [/^sensor\.garmin_connect_body_battery$/, /garmin_connect_body_battery_most_recent/],
  kcalIn: [/^sensor\.apple_dietary_energy/, /apple_.*dietary_energy/],
};

export function pickSensors(sensors) {
  const out = {};
  for (const [k, list] of Object.entries(PATTERNS)) {
    for (const re of list) { const s = sensors.find((x) => re.test(x.id) && Number.isFinite(Number(x.state))); if (s) { out[k] = s; break; } }
  }
  return out;
}

const DAY = 86400_000;
export const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Monday 00:00 (local time) of the week containing t. */
export function weekStart(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }

/** Last value of each day from a [time, value][] series. */
export function daily(points = []) {
  const m = new Map();
  for (const [t, v] of points) if (Number.isFinite(v)) m.set(dayKey(t), [t, v]);
  return [...m.values()].sort((a, b) => a[0] - b[0]);
}
const median = (v) => { if (!v.length) return undefined; const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined);
const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
export const sleepHours = (v, unit) => (unit === 'min' ? v / 60 : unit === 's' ? v / 3600 : v > 24 ? v / 60 : v);

/** Today's value vs the median of the 14 days before it. */
export function vsBaseline(series, now = Date.now()) {
  const d = daily(series);
  if (!d.length) return null;
  const last = d[d.length - 1];
  if (now - last[0] > 36 * 3600_000) return null;
  const base = median(d.filter(([t]) => t < last[0] - DAY / 2 && t > last[0] - 15 * DAY).map(([, v]) => v));
  return { today: last[1], baseline: base };
}

const mins = (w) => w.durationS / 60;
export const inRange = (list, from, to, key = 'start') => list.filter((x) => { const t = Date.parse(x[key] ?? x.time); return t >= from && t < to; });

/** Readiness 0–100 from whatever is available: sleep, resting HR, HRV, training load and today's check-in. */
export function readiness({ rhr, hrv, sleep, sleepUnit, sleepScore, workouts = [], mood = [], now = Date.now() }) {
  const parts = [];
  if (sleepScore !== undefined) parts.push({ key: 'sleep', label: 'Sleep', score: clamp(sleepScore), note: `Sleep score ${Math.round(sleepScore)}` });
  else if (sleep !== undefined) { const h = sleepHours(sleep, sleepUnit); parts.push({ key: 'sleep', label: 'Sleep', score: clamp((h / 7.5) * 100), note: `${h.toFixed(1)} h last night` }); }
  const r = rhr && vsBaseline(rhr, now);
  if (r && r.baseline !== undefined) { const diff = r.today - r.baseline; parts.push({ key: 'rhr', label: 'Resting heart rate', score: clamp(100 - Math.max(0, diff) * 12), note: `${Math.round(r.today)} bpm (usual ${Math.round(r.baseline)})` }); }
  const h = hrv && vsBaseline(hrv, now);
  if (h && h.baseline) { const ratio = h.today / h.baseline; parts.push({ key: 'hrv', label: 'HRV', score: clamp(100 - Math.max(0, 1 - ratio) * 300), note: `${Math.round(h.today)} ms (usual ${Math.round(h.baseline)})` }); }
  const acute = inRange(workouts, now - 7 * DAY, now).reduce((a, w) => a + mins(w), 0);
  const chronic = inRange(workouts, now - 28 * DAY, now).reduce((a, w) => a + mins(w), 0) / 4;
  const firstW = Math.min(...workouts.map((w) => Date.parse(w.start)));
  if (chronic > 30 && now - firstW > 21 * DAY) { const ratio = acute / chronic; parts.push({ key: 'load', label: 'Training load', score: ratio > 1.5 ? 45 : ratio > 1.3 ? 70 : 100, note: `${Math.round(acute)} min this week vs ${Math.round(chronic)} usual` }); }
  const today = mood.find((m) => dayKey(Date.parse(m.time)) === dayKey(now));
  if (today?.energy) parts.push({ key: 'energy', label: 'How you feel', score: clamp(today.energy * 20), note: `Energy ${today.energy}/5` });
  const score = parts.length ? Math.round(mean(parts.map((p) => p.score))) : null;
  return { score, parts, suggestion: suggest(score, workouts, now) };
}

/** Today's workout suggestion: intensity from readiness, type from what you've done lately. */
export function suggest(score, workouts = [], now = Date.now()) {
  const recent = inRange(workouts, now - 2 * DAY, now);
  const did = (k) => recent.some((w) => w.kind === k);
  if (score === null) return { level: 'unknown', title: 'Steady session', text: 'Not enough data for a readiness score yet, so go by feel: a steady 30–45 minutes.', link: '#/ride' };
  if (score < 50) return { level: 'rest', title: 'Recovery day', text: 'Your body is asking for rest. An easy walk or a full rest day will pay off tomorrow.', link: '#/run', workout: 'walk-easy' };
  if (score < 75) {
    if (did('strength')) return { level: 'steady', title: 'Steady ride', text: 'Moderate day. An endurance ride at a conversational effort, 40–60 minutes.', link: '#/ride' };
    return { level: 'steady', title: 'Full-body strength', text: 'Moderate day. A controlled strength session suits you today.', link: '#/trainer', workout: 'full' };
  }
  if (did('bike') && !did('strength')) return { level: 'hard', title: 'Push day', text: "You're well recovered. Good day for a heavier dumbbell session.", link: '#/trainer', workout: 'db-push' };
  if (did('strength')) return { level: 'hard', title: 'Intervals', text: "You're well recovered. Make it a hard one: run intervals or a hilly ride.", link: '#/run', workout: 'run-intervals' };
  return { level: 'hard', title: 'Hilly ride', text: "You're well recovered. Pick a hilly route and push the climbs.", link: '#/ride' };
}

// ---------- Goals ----------
export const GOAL_TYPES = {
  bike_km: { label: 'Cycling distance', unit: 'km', period: 'week' },
  run_km: { label: 'Running and walking distance', unit: 'km', period: 'week' },
  sessions: { label: 'Workouts', unit: 'sessions', period: 'week' },
  active_min: { label: 'Training time', unit: 'min', period: 'week' },
  strength_kg: { label: 'Weight lifted', unit: 'kg', period: 'week' },
  steps: { label: 'Daily steps (average)', unit: 'steps', period: 'week' },
  sleep_h: { label: 'Sleep (average)', unit: 'h', period: 'week' },
  weight: { label: 'Body weight', unit: 'kg', period: 'once' },
};

/** Progress for one goal over the week starting `from`. ctx: workouts, steps/sleep daily series, weights. */
export function goalProgress(goal, ctx, from = weekStart(ctx.now ?? Date.now()), to = from + 7 * DAY) {
  const w = inRange(ctx.workouts ?? [], from, to);
  const sumKm = (k) => w.filter((x) => x.kind === k).reduce((a, x) => a + (x.distanceM ?? 0), 0) / 1000;
  const avgDaily = (series) => mean(daily(series).filter(([t]) => t >= from && t < to).map(([, v]) => v));
  let current;
  switch (goal.type) {
    case 'bike_km': current = sumKm('bike'); break;
    case 'run_km': current = sumKm('run'); break;
    case 'sessions': current = w.length; break;
    case 'active_min': current = w.reduce((a, x) => a + mins(x), 0); break;
    case 'strength_kg': current = w.reduce((a, x) => a + (x.volumeKg ?? 0), 0); break;
    case 'steps': current = avgDaily(ctx.steps) ?? 0; break;
    case 'sleep_h': current = (avgDaily(ctx.sleep) !== undefined ? sleepHours(avgDaily(ctx.sleep), ctx.sleepUnit) : 0); break;
    case 'weight': {
      const latest = ctx.weights?.[ctx.weights.length - 1]?.[1];
      const startW = goal.startKg ?? ctx.weights?.[0]?.[1];
      if (latest === undefined || startW === undefined) return { current: latest ?? 0, pct: 0 };
      const total = startW - goal.target;
      return { current: latest, pct: total ? clamp(((startW - latest) / total) * 100) : 100, trendKgPerWeek: weightTrend(ctx.weights, ctx.now) };
    }
    default: current = 0;
  }
  return { current: Math.round(current * 10) / 10, pct: goal.target ? clamp((current / goal.target) * 100, 0, 999) : 0 };
}

/** kg per week from a least-squares fit of the last 28 days of weights. */
export function weightTrend(weights = [], now = Date.now()) {
  const pts = weights.filter(([t]) => t > now - 28 * DAY);
  if (pts.length < 3) return undefined;
  const xs = pts.map(([t]) => t / (7 * DAY)), ys = pts.map(([, v]) => v);
  const mx = mean(xs), my = mean(ys);
  const num = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0), den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return den ? Math.round((num / den) * 100) / 100 : undefined;
}

/**
 * Adaptive weekly goals: once a week has finished, nudge the target up 5% if you beat it,
 * down 5% if you managed under 60%. Returns the updated goal (and the result kept in history).
 */
export function adaptGoal(goal, ctx, now = Date.now()) {
  if (!goal.adaptive || GOAL_TYPES[goal.type]?.period !== 'week') return goal;
  const thisWeek = weekStart(now), lastWeek = thisWeek - 7 * DAY;
  if (goal.adaptedFor === lastWeek || (goal.created && Date.parse(goal.created) > lastWeek)) return goal;
  const { pct } = goalProgress(goal, ctx, lastWeek, thisWeek);
  const factor = pct >= 100 ? 1.05 : pct < 60 ? 0.95 : 1;
  const round = (v) => (v >= 1000 ? Math.round(v / 100) * 100 : v >= 50 ? Math.round(v / 5) * 5 : Math.round(v * 10) / 10);
  return { ...goal, target: round(goal.target * factor), adaptedFor: lastWeek, history: [...(goal.history ?? []), { week: new Date(lastWeek).toISOString(), target: goal.target, pct: Math.round(pct) }].slice(-26) };
}

/** Daily calories to aim for: Mifflin–St Jeor × activity, less a deficit for a weight-loss goal (max 0.5 kg/week). */
export function calorieTarget(profile, weightKg, goal) {
  if (!profile?.heightCm || !weightKg || !profile.birthYear) return undefined;
  const age = new Date().getFullYear() - profile.birthYear;
  const bmr = 10 * weightKg + 6.25 * profile.heightCm - 5 * age + (profile.sex === 'female' ? -161 : 5);
  const tdee = bmr * (profile.activity ?? 1.45);
  if (goal && goal.type === 'weight') {
    const diff = weightKg - goal.target;
    if (diff > 0.5) return Math.round(tdee - 500); // ~0.5 kg/week loss
    if (diff < -0.5) return Math.round(tdee + 300);
  }
  return Math.round(tdee);
}

// ---------- Alerts ----------
export const ALERTS = {
  rhrHigh: 'Resting heart rate well above normal',
  hrvLow: 'HRV well below normal',
  shortSleep: 'Short sleep',
  inactive: 'No workouts for a few days',
  goalBehind: 'Behind on a weekly goal',
  weekly: 'Weekly summary ready (Sunday evening)',
  checkin: 'Daily mood check-in reminder',
};
const hourOf = (t) => new Date(t).getHours();
const inQuiet = (p, now) => { const h = hourOf(now), a = p.quietStart ?? 22, b = p.quietEnd ?? 7; return a > b ? h >= a || h < b : h >= a && h < b; };

/**
 * Which alerts should go out now. `sent` maps alert id -> last day key sent, so each fires at most once a day
 * (once a week for weekly ones). Returns [{ id, title, message }].
 */
export function dueAlerts({ profile = {}, rhr, hrv, sleep, sleepUnit, workouts = [], goals = [], goalCtx, mood = [], sent = {}, now = Date.now() }) {
  const on = (id) => profile.alerts?.[id] !== false;
  if (inQuiet(profile, now)) return [];
  const today = dayKey(now), h = hourOf(now), out = [];
  const once = (id, title, message, key = today) => { if (on(id) && sent[id] !== key) out.push({ id, title, message, key }); };
  const r = rhr && vsBaseline(rhr, now);
  if (r?.baseline !== undefined && r.today - r.baseline >= 7)
    once('rhrHigh', 'Resting heart rate is up', `Your resting heart rate is ${Math.round(r.today)} bpm, ${Math.round(r.today - r.baseline)} above your usual. That can be an early sign of illness, stress or overtraining, so keep today easy.`);
  const v = hrv && vsBaseline(hrv, now);
  if (v?.baseline && v.today < v.baseline * 0.75)
    once('hrvLow', 'HRV is low', `Last night's HRV was ${Math.round(v.today)} ms against your usual ${Math.round(v.baseline)}. Your body is under strain; a recovery day is a good idea.`);
  const s = sleep && daily(sleep).at(-1);
  if (s && h >= 7 && now - s[0] < 18 * 3600_000 && sleepHours(s[1], sleepUnit) < 6)
    once('shortSleep', 'Short night', `You slept ${sleepHours(s[1], sleepUnit).toFixed(1)} hours. Go easier today and aim for an early night.`);
  const days = profile.inactiveDays ?? 3;
  const lastW = workouts.map((w) => Date.parse(w.start)).sort((a, b) => b - a)[0];
  if (h >= 17 && workouts.length && now - lastW > days * DAY)
    once('inactive', 'Time to move', `It's been ${Math.floor((now - lastW) / DAY)} days since your last workout. Even 20 minutes on the bike counts.`);
  const dow = (new Date(now).getDay() + 6) % 7; // Mon = 0
  if (dow >= 3 && h >= 18 && goalCtx) {
    for (const g of goals.filter((x) => GOAL_TYPES[x.type]?.period === 'week' && !['steps', 'sleep_h'].includes(x.type))) {
      const p = goalProgress(g, goalCtx);
      const expected = ((dow + 1) / 7) * 100;
      if (p.pct < expected - 25) { once('goalBehind', 'Weekly goal', `${GOAL_TYPES[g.type].label}: ${p.current} of ${g.target} ${GOAL_TYPES[g.type].unit} so far this week. Still time to catch up.`); break; }
    }
  }
  if (dow === 6 && h >= 19) once('weekly', 'Your week in review', 'Your weekly summary is ready in the Fitness app (Health > Today).', `w${dayKey(weekStart(now))}`);
  if (h >= 20 && !mood.some((m) => dayKey(Date.parse(m.time)) === today)) once('checkin', 'How was today?', 'Take ten seconds to log your mood, stress and energy in the Fitness app.');
  return out;
}

// ---------- Weekly summary ----------
export function weekSummary({ workouts = [], steps, sleep, sleepUnit, rhr, weights = [], mood = [], food = [], now = Date.now() }) {
  const from = weekStart(now) - (new Date(now).getDay() === 0 && hourOf(now) >= 18 ? 0 : 0);
  const mk = (a, b) => {
    const w = inRange(workouts, a, b);
    const avg = (series) => mean(daily(series).filter(([t]) => t >= a && t < b).map(([, v]) => v));
    const sl = avg(sleep);
    const moods = inRange(mood, a, b, 'time');
    const wts = weights.filter(([t]) => t >= a && t < b);
    return {
      sessions: w.length, minutes: Math.round(w.reduce((x, y) => x + mins(y), 0)),
      bikeKm: Math.round(w.filter((x) => x.kind === 'bike').reduce((x, y) => x + (y.distanceM ?? 0), 0) / 100) / 10,
      runKm: Math.round(w.filter((x) => x.kind === 'run').reduce((x, y) => x + (y.distanceM ?? 0), 0) / 100) / 10,
      strengthKg: Math.round(w.reduce((x, y) => x + (y.volumeKg ?? 0), 0)),
      kcal: Math.round(w.reduce((x, y) => x + (y.kcal ?? 0), 0)),
      steps: avg(steps) !== undefined ? Math.round(avg(steps)) : undefined,
      sleepH: sl !== undefined ? Math.round(sleepHours(sl, sleepUnit) * 10) / 10 : undefined,
      rhr: avg(rhr) !== undefined ? Math.round(avg(rhr)) : undefined,
      weightKg: wts.length ? Math.round(wts[wts.length - 1][1] * 10) / 10 : undefined,
      mood: moods.length ? Math.round(mean(moods.map((m) => m.mood)) * 10) / 10 : undefined,
      stress: moods.length ? Math.round(mean(moods.map((m) => m.stress)) * 10) / 10 : undefined,
      kcalInAvg: (() => { const f = inRange(food, a, b, 'time'); const days = new Set(f.map((x) => dayKey(Date.parse(x.time)))).size; return days ? Math.round(f.reduce((x, y) => x + (y.kcal ?? 0), 0) / days) : undefined; })(),
    };
  };
  const thisWeek = mk(from, from + 7 * DAY), lastWeek = mk(from - 7 * DAY, from);
  const lines = [];
  const cmp = (label, a, b, unit, betterUp = true, dp = 0) => {
    if (a === undefined) return;
    if (b === undefined || b === 0) { lines.push(`${label}: ${a}${unit}.`); return; }
    const d = Math.round((a - b) * 10 ** dp) / 10 ** dp;
    if (d === 0) { lines.push(`${label}: ${a}${unit}, same as last week.`); return; }
    const good = (d > 0) === betterUp;
    lines.push(`${label}: ${a}${unit}, ${Math.abs(d)}${unit} ${d > 0 ? 'more' : 'less'} than last week${good ? ' 👍' : ''}.`);
  };
  cmp('Workouts', thisWeek.sessions, lastWeek.sessions, '');
  cmp('Training time', thisWeek.minutes, lastWeek.minutes, ' min');
  if (thisWeek.bikeKm || lastWeek.bikeKm) cmp('Cycling', thisWeek.bikeKm, lastWeek.bikeKm, ' km', true, 1);
  if (thisWeek.runKm || lastWeek.runKm) cmp('Running and walking', thisWeek.runKm, lastWeek.runKm, ' km', true, 1);
  if (thisWeek.strengthKg || lastWeek.strengthKg) cmp('Weight lifted', thisWeek.strengthKg, lastWeek.strengthKg, ' kg');
  cmp('Average steps', thisWeek.steps, lastWeek.steps, '');
  cmp('Average sleep', thisWeek.sleepH, lastWeek.sleepH, ' h', true, 1);
  cmp('Resting heart rate', thisWeek.rhr, lastWeek.rhr, ' bpm', false);
  cmp('Weight', thisWeek.weightKg, lastWeek.weightKg, ' kg', false, 1);
  if (thisWeek.mood !== undefined) lines.push(`Mood averaged ${thisWeek.mood}/5, stress ${thisWeek.stress}/5.`);
  return { weekOf: new Date(from).toISOString(), thisWeek, lastWeek, lines };
}

// ---------- CSV ----------
export function toCsv(rows) {
  if (!rows.length) return '';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v) => { if (v === undefined || v === null) return ''; const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n') + '\n';
}
