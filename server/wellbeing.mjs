// Pure logic for goals, readiness, alerts and the weekly summary. No I/O here, so it is easy to test.

/** Home Assistant sensors to use for each signal, best first (same idea as the Health page). */
export const PATTERNS = {
  rhr: [/^sensor\.garmin_connect_resting_heart_rate$/, /^sensor\.apple_resting_heart_rate$/, /^sensor\.(oura|fitbit|polar|intervals)_resting_heart_rate$/],
  hrv: [/garmin_connect_.*hrv.*(last_night|average)/, /garmin_connect_.*hrv/, /^sensor\.apple_hrv$/, /^sensor\.(oura|fitbit|polar|intervals)_hrv$/],
  sleep: [/garmin_connect_sleep_duration/, /garmin_connect_sleeping_time/, /^sensor\.apple_sleep_hours$/, /withings_total_sleep/, /^sensor\.(oura|fitbit|polar|intervals)_sleep_duration$/],
  sleepScore: [/^sensor\.garmin_connect_sleep_score$/, /withings_sleep_score/, /^sensor\.(oura|polar|intervals)_sleep_score$/],
  steps: [/^sensor\.garmin_connect_steps$/, /^sensor\.apple_steps$/, /^sensor\.(oura|fitbit|intervals)_steps$/],
  weight: [/^sensor\.withings_weight$/, /^sensor\.apple_weight$/, /^sensor\.garmin_connect_weight$/, /^sensor\.(fitbit|intervals)_weight$/],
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
export function readiness({ rhr, hrv, sleep: sleepIn, sleepUnit, sleepScore, workouts = [], mood = [], now = Date.now() }) {
  const parts = [];
  let sleep = sleepIn;
  // Callers may pass the whole sleep series; use last night's value from it.
  if (Array.isArray(sleep)) { const last = daily(sleep).at(-1); sleep = last && now - last[0] < 36 * 3600_000 ? last[1] : undefined; }
  if (sleepScore !== undefined) parts.push({ key: 'sleep', label: 'Sleep', score: clamp(sleepScore), note: `Sleep score ${Math.round(sleepScore)}` });
  else if (sleep !== undefined && Number.isFinite(sleep)) { const h = sleepHours(sleep, sleepUnit); parts.push({ key: 'sleep', label: 'Sleep', score: Math.round(clamp((h / 7.5) * 100)), note: `${h.toFixed(1)} h last night` }); }
  const r = rhr && vsBaseline(rhr, now);
  if (r && r.baseline !== undefined) { const diff = r.today - r.baseline; parts.push({ key: 'rhr', label: 'Resting heart rate', score: clamp(100 - Math.max(0, diff) * 12), note: `${Math.round(r.today)} bpm (usual ${Math.round(r.baseline)})` }); }
  const h = hrv && vsBaseline(hrv, now);
  if (h && h.baseline) { const ratio = h.today / h.baseline; parts.push({ key: 'hrv', label: 'HRV', score: Math.round(clamp(100 - Math.max(0, 1 - ratio) * 300)), note: `${Math.round(h.today)} ms (usual ${Math.round(h.baseline)})` }); }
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
  meds: 'Medicine and supplement reminders (and low stock)',
  fasting: 'Fast complete',
  checkin: 'Daily mood check-in reminder',
  planAdapt: "My week: today's session changed for your recovery (morning)",
  weeklyReport: 'My week: weekly training report (Monday morning)',
  illness: 'Early warning that you may be getting ill (morning)',
};
const hourOf = (t) => new Date(t).getHours();
const inQuiet = (p, now) => { const h = hourOf(now), a = p.quietStart ?? 22, b = p.quietEnd ?? 7; return a > b ? h >= a || h < b : h >= a && h < b; };

/**
 * Which alerts should go out now. `sent` maps alert id -> last day key sent, so each fires at most once a day
 * (once a week for weekly ones). Returns [{ id, title, message }].
 */
export function dueAlerts({ profile = {}, rhr, hrv, sleep, sleepUnit, extra = {}, workouts = [], goals = [], goalCtx, mood = [], sent = {}, now = Date.now() }) {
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
  if (h >= 7 && h < 12) {
    const ill = illnessCheck({ rhr, hrv, extra, mood, now });
    if (ill.level === 'warning') once('illness', 'You may be coming down with something', `${ill.headline} ${ill.advice}`);
  }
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

// ---------- Daily scores: recovery, strain, sleep (Bevel-style overview) ----------
/** Extra Home Assistant sensors used by the scores. Picked the same way as PATTERNS. */
export const SCORE_PATTERNS = {
  activeKcal: [/^sensor\.garmin_connect_active_calories$/, /^sensor\.apple_active_energy$/, /withings_active_calories/],
  intensity: [/garmin_connect_.*intensity_minutes/, /withings_active_time_today/],
  deep: [/garmin_connect_deep_sleep/, /^sensor\.apple_sleep_deep/, /withings_deep_sleep/],
  light: [/garmin_connect_light_sleep/, /^sensor\.apple_sleep_core/, /withings_light_sleep/],
  rem: [/garmin_connect_rem_sleep/, /^sensor\.apple_sleep_rem/, /withings_rem_sleep/],
  awake: [/garmin_connect_awake/, /^sensor\.apple_sleep_awake/, /withings_.*awake/],
  spo2: [/^sensor\.garmin_connect_average_spo2$/, /^sensor\.apple_blood_oxygen$/, /withings.*spo2/],
  resp: [/garmin_connect_.*respiration/, /^sensor\.apple_respiratory_rate$/],
  stress: [/^sensor\.garmin_connect_average_stress_level$/],
  vo2: [/garmin_connect_.*vo2/, /^sensor\.apple_vo2_max$/],
  temp: [/garmin_connect_.*skin_temp/, /^sensor\.apple_(wrist|sleeping_wrist|body)_temperature/, /withings_.*(skin|body)_temperature/],
};
export function pickScoreSensors(sensors) {
  const out = {};
  for (const [k, list] of Object.entries(SCORE_PATTERNS)) {
    for (const re of list) { const s = sensors.find((x) => re.test(x.id) && Number.isFinite(Number(x.state))); if (s) { out[k] = s; break; } }
  }
  return out;
}

const dayBounds = (now) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return [d.getTime(), d.getTime() + DAY]; };
const valueOn = (series, now) => { const [a, b] = dayBounds(now); const d = daily(series).filter(([t]) => t >= a && t < b); return d.length ? d[d.length - 1][1] : undefined; };
/** Minutes, whatever unit the sensor reports. */
export const toMinutes = (v, unit) => (unit === 'h' ? v * 60 : unit === 's' ? v / 60 : unit === 'min' ? v : v > 24 ? v : v * 60);

/**
 * Strain 0–100 for one day: cardiovascular load from workouts (heart-rate weighted when we have heart rate)
 * plus everyday activity (active calories or intensity minutes). Saturates, so 100 is a very hard day.
 */
export function strain({ workouts = [], activeKcal, intensityMin, profile = {}, now = Date.now() }) {
  const [a, b] = dayBounds(now);
  const today = inRange(workouts, a, b);
  const age = profile.birthYear ? new Date(now).getFullYear() - profile.birthYear : 40;
  const maxHr = profile.maxHr ?? Math.round(208 - 0.7 * age);
  const restHr = profile.restHr ?? 60;
  const kindFactor = { bike: 1, run: 1.1, strength: 0.8 };
  const parts = [];
  let load = 0;
  for (const w of today) {
    const m = mins(w);
    // Heart-rate reserve weighted minutes (a TRIMP-style load); fall back to an effort guess.
    const frac = w.avgHr ? clamp((w.avgHr - restHr) / Math.max(20, maxHr - restHr), 0, 1) : 0.55 * (kindFactor[w.kind] ?? 1);
    const l = m * frac * 0.64 * Math.exp(1.92 * frac);
    load += l;
    parts.push({ key: w.start, label: w.name, minutes: Math.round(m), load: Math.round(l), kind: w.kind });
  }
  let daily_ = 0;
  if (activeKcal !== undefined) daily_ = activeKcal / 12; // ~600 kcal of moving about ≈ an easy 50 min session
  else if (intensityMin !== undefined) daily_ = intensityMin * 0.6;
  // Workout calories are usually already inside active calories, so only count the part not explained by workouts.
  const workoutKcal = today.reduce((x, w) => x + (w.kcal ?? mins(w) * 8), 0);
  if (activeKcal !== undefined) daily_ = Math.max(0, activeKcal - workoutKcal) / 12;
  load += daily_;
  const score = load > 0 ? Math.round(100 * (1 - Math.exp(-load / 110))) : 0;
  return { score, load: Math.round(load), workouts: parts, everyday: Math.round(daily_), maxHr };
}

/** Sleep need: base need + more after hard days + paying back some of the last 3 nights' debt. */
export function sleepNeed({ baseH = 7.75, strainScore = 0, lastNightsH = [] }) {
  const extraStrain = strainScore > 60 ? (strainScore - 60) / 40 * 0.75 : 0;
  const debt = lastNightsH.reduce((a, h) => a + Math.max(0, baseH - h), 0);
  const payBack = Math.min(1.5, debt * 0.33);
  return { needH: Math.round((baseH + extraStrain + payBack) * 4) / 4, debtH: Math.round(debt * 10) / 10 };
}

/** Sleep score 0–100 from the device's score if it has one, else from hours vs need and how deep it was. */
export function sleepScoreFor({ hours, needH = 7.75, deepMin, remMin, deviceScore }) {
  if (deviceScore !== undefined && Number.isFinite(deviceScore)) return Math.round(clamp(deviceScore));
  if (hours === undefined) return null;
  let s = clamp((hours / needH) * 100) * 0.8;
  const total = hours * 60;
  const restful = (deepMin ?? 0) + (remMin ?? 0);
  s += deepMin !== undefined || remMin !== undefined ? clamp((restful / total) / 0.4 * 100) * 0.2 : 15;
  return Math.round(clamp(s));
}

/** Today's value vs the usual range (median ± spread of the 30 days before). */
export function vitalRange(series, now = Date.now(), minSpreadPct = 0.05, unit = '') {
  const d = daily(series);
  if (!d.length) return null;
  const last = d[d.length - 1];
  if (now - last[0] > 3 * DAY) return null;
  const prev = d.filter(([t]) => t < last[0] - DAY / 2 && t > last[0] - 31 * DAY).map(([, v]) => v);
  if (prev.length < 4) return { today: last[1], status: 'learning' };
  const med = median(prev);
  const mad = median(prev.map((v) => Math.abs(v - med)));
  const spread = Math.max(mad * 1.5, Math.abs(med) * minSpreadPct);
  const low = med - spread, high = unit === '%' ? Math.min(100, med + spread) : med + spread;
  return { today: last[1], baseline: Math.round(med * 10) / 10, low: Math.round(low * 10) / 10, high: Math.round(high * 10) / 10, status: last[1] < low ? 'low' : last[1] > high ? 'high' : 'normal' };
}

/** Recovery, strain and sleep for today, the last 14 days of each, and vitals vs their usual range. */
export function dailyScores(ctx) {
  const now = ctx.now ?? Date.now();
  const x = ctx.extra ?? {};
  const unit = ctx.sleepUnit;
  const sleepOn = (t) => { const v = valueOn(ctx.sleep, t); return v === undefined ? undefined : sleepHours(v, unit); };
  const nightBefore = (t) => [1, 2, 3].map((i) => sleepOn(t - i * DAY)).filter((v) => v !== undefined);
  const dayScores = (t, isToday) => {
    const st = strain({ workouts: ctx.workouts, activeKcal: valueOn(x.activeKcal, t), intensityMin: valueOn(x.intensity, t), profile: ctx.profile, now: t });
    const hours = sleepOn(t);
    const prevStrain = strain({ workouts: ctx.workouts, activeKcal: valueOn(x.activeKcal, t - DAY), intensityMin: valueOn(x.intensity, t - DAY), profile: ctx.profile, now: t - DAY }).score;
    const need = sleepNeed({ baseH: ctx.profile?.sleepNeedH ?? 7.75, strainScore: prevStrain, lastNightsH: nightBefore(t) });
    const m = (k) => { const v = valueOn(x[k], t); return v === undefined ? undefined : toMinutes(v, x.units?.[k]); };
    const sl = sleepScoreFor({ hours, needH: need.needH, deepMin: m('deep'), remMin: m('rem'), deviceScore: isToday ? ctx.sleepScore : undefined });
    const [, end] = dayBounds(t);
    const upTo = Math.min(end - 1, now);
    const clip = (series) => series && series.filter(([tt]) => tt <= upTo);
    const rec = readiness({ ...ctx, rhr: clip(ctx.rhr), hrv: clip(ctx.hrv), workouts: (ctx.workouts ?? []).filter((w) => Date.parse(w.start) <= upTo), sleep: hours, sleepUnit: 'h', sleepScore: isToday ? ctx.sleepScore : undefined, now: upTo });
    return { day: dayKey(t), recovery: rec.score, strain: st.score, sleep: sl, sleepH: hours !== undefined ? Math.round(hours * 10) / 10 : undefined, _st: st, _need: need, _rec: rec };
  };
  const history = [];
  for (let i = 13; i >= 0; i--) {
    const s = dayScores(now - i * DAY, i === 0);
    history.push({ day: s.day, recovery: s.recovery, strain: s.strain, sleep: s.sleep, sleepH: s.sleepH });
  }
  const t = dayScores(now, true);
  const stage = (k) => { const v = valueOn(x[k], now); return v === undefined ? undefined : Math.round(toMinutes(v, x.units?.[k])); };
  const vitals = [];
  const add = (key, label, unit, series, better) => { const r = series && vitalRange(series, now, unit === '%' ? 0.015 : 0.05, unit); if (r) vitals.push({ key, label, unit, better, ...r }); };
  add('rhr', 'Resting heart rate', 'bpm', ctx.rhr, 'down');
  add('hrv', 'HRV', 'ms', ctx.hrv, 'up');
  add('spo2', 'Blood oxygen', '%', x.spo2);
  add('resp', 'Respiratory rate', 'br/min', x.resp);
  add('temp', 'Temperature', '°C', x.temp);
  if (ctx.weights?.length) add('weight', 'Weight', 'kg', ctx.weights);
  const workMin = (ctx.workouts ?? []).length ? inRange(ctx.workouts, now - 7 * DAY, now).reduce((a, w) => a + mins(w), 0) : 0;
  return {
    recovery: { score: t.recovery, parts: t._rec.parts },
    strain: { score: t.strain, load: t._st.load, workouts: t._st.workouts, everyday: t._st.everyday, maxHr: t._st.maxHr, weekMinutes: Math.round(workMin), target: strainTarget(t.recovery) },
    sleep: { score: t.sleep, hours: t.sleepH, needH: t._need.needH, debtH: t._need.debtH, stages: { deep: stage('deep'), light: stage('light'), rem: stage('rem'), awake: stage('awake') } },
    history, vitals,
  };
}

/** Strain worth aiming for today, from recovery (higher recovery, more room to push). */
export function strainTarget(recovery) {
  if (recovery === null || recovery === undefined) return { low: 30, high: 55 };
  if (recovery >= 75) return { low: 55, high: 80 };
  if (recovery >= 50) return { low: 35, high: 60 };
  return { low: 10, high: 35 };
}

// ---------- Early illness warning ----------
/**
 * Several small changes together often show up a day or two before you feel ill: resting heart rate up,
 * HRV down, breathing faster in your sleep, temperature up, blood oxygen down, stress up, low energy.
 * Each is compared with your own usual (median of the 30 days before, excluding the last 2 days so a
 * cold that has already started doesn't become "normal"). One change on its own is common and means little;
 * the warning needs at least two, and counts more when they have lasted two days.
 * Not a medical test: it says "take it easy", never "you are ill".
 */
const ILL_CHECKS = [
  // key, label, where the series is, direction, [small, big] change, unit, how to show the change
  { key: 'rhr', label: 'Resting heart rate', dir: 1, small: 4, big: 7, unit: 'bpm' },
  { key: 'hrv', label: 'HRV', dir: -1, small: 0.15, big: 0.25, unit: 'ms', ratio: true },
  { key: 'resp', label: 'Breathing rate', dir: 1, small: 1, big: 2, unit: 'br/min' },
  { key: 'temp', label: 'Temperature', dir: 1, small: 0.4, big: 0.8, unit: '°C' },
  { key: 'spo2', label: 'Blood oxygen', dir: -1, small: 2, big: 4, unit: '%' },
  { key: 'stress', label: 'Stress', dir: 1, small: 8, big: 15, unit: '' },
];
const r1 = (v) => Math.round(v * 10) / 10;

export function illnessCheck({ rhr, hrv, extra = {}, mood = [], now = Date.now() }) {
  const seriesFor = { rhr, hrv, resp: extra.resp, temp: extra.temp, spo2: extra.spo2, stress: extra.stress };
  const signals = [];
  let points = 0;
  for (const c of ILL_CHECKS) {
    const d = daily(seriesFor[c.key] ?? []);
    const last = d.at(-1);
    if (!last || now - last[0] > 36 * 3600_000) continue;
    const base = d.filter(([t]) => t < last[0] - 1.5 * DAY && t > last[0] - 32 * DAY).map(([, v]) => v);
    if (base.length < 7) continue;
    const med = median(base);
    // How far off usual, in the check's terms (a fraction for HRV, units for the rest), positive = worse.
    const off = (v) => (c.ratio ? (med ? (med - v) / med : 0) : (v - med) * c.dir);
    const today = off(last[1]);
    if (today < c.small) continue;
    const prev = d.at(-2);
    const twoDays = !!prev && last[0] - prev[0] < 1.6 * DAY && off(prev[1]) >= c.small;
    const big = today >= c.big;
    const pts = (big ? 2 : 1) + (twoDays ? 1 : 0);
    points += pts;
    const shown = c.ratio ? `${Math.round(today * 100)}% below` : `${r1(Math.abs(last[1] - med))}${c.unit ? ` ${c.unit}` : ''} ${c.dir > 0 ? 'above' : 'below'}`;
    signals.push({ key: c.key, label: c.label, today: r1(last[1]), usual: r1(med), unit: c.unit, big, twoDays,
      note: `${c.label} ${r1(last[1])}${c.unit ? ` ${c.unit}` : ''}, ${shown} your usual${twoDays ? ', two days running' : ''}` });
  }
  // How you say you feel counts too: low energy, or "ill"/"sore throat" in today's or yesterday's note.
  const recent = mood.filter((m) => now - Date.parse(m.time) < 1.5 * DAY);
  const lowEnergy = recent.some((m) => m.energy && m.energy <= 2);
  const saysIll = recent.some((m) => /\b(ill|sick|poorly|unwell|cold|flu|covid|sore throat|temperature|fever|achy|aching|run down)\b/i.test(m.note ?? ''));
  if (saysIll || lowEnergy) {
    points += saysIll ? 2 : 1;
    signals.push({ key: 'feel', label: 'How you feel', note: saysIll ? 'Your check-in mentions feeling unwell' : 'You logged low energy' });
  }
  const bodySignals = signals.filter((s) => s.key !== 'feel').length;
  const level = bodySignals >= 2 && points >= 4 ? 'warning' : signals.length >= 2 && points >= 3 ? 'watch' : 'none';
  const list = signals.map((s) => s.label.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1');
  return {
    level, points, signals,
    headline: level === 'warning' ? `Your ${list} are off your usual, a pattern that often comes a day or two before a cold or other bug.`
      : level === 'watch' ? `A couple of early signs to keep an eye on: ${list}.` : 'Nothing unusual in your overnight numbers.',
    advice: level === 'warning' ? 'Swap hard training for rest or an easy walk today, drink plenty, and get an early night. If you feel unwell or it lasts more than a few days, check with a GP or pharmacist.'
      : level === 'watch' ? 'Keep today steady rather than hard, and see how tomorrow looks.' : '',
  };
}
