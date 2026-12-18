// The 2027 dashboard (#/dashboard): one DATA object built from the person's own data.
// Pure functions only (no I/O), so they are easy to test. See docs/dashboard.md.
import { dayKey } from './wellbeing.mjs';

const DAY = 86400_000;

/** Sensors for each dashboard signal, best first. Only numeric sensors are used. */
export const DASH_SIGNALS = {
  weight: [/^sensor\.withings_weight$/, /^sensor\.apple_weight$/, /^sensor\.garmin_connect_weight$/, /^sensor\.(fitbit|intervals)_weight$/],
  fatPct: [/^sensor\.withings_fat_ratio$/, /^sensor\.apple_body_fat$/, /^sensor\.garmin_connect_body_fat$/, /^sensor\.(fitbit|intervals)_body_fat$/],
  hrv: [/^sensor\.garmin_connect_hrv_last_night_average$/, /^sensor\.apple_hrv$/, /^sensor\.(oura|fitbit|polar|intervals)_hrv$/],
  hrvBaseline: [/^sensor\.garmin_connect_hrv_baseline$/],
  rhr: [/^sensor\.garmin_connect_resting_heart_rate$/, /^sensor\.apple_resting_heart_rate$/, /^sensor\.(oura|fitbit|polar|intervals)_resting_heart_rate$/],
  sleepH: [/^sensor\.apple_sleep_hours$/, /^sensor\.garmin_connect_sleep_duration$/, /^sensor\.withings_total_sleep$/, /^sensor\.(oura|fitbit|polar|intervals)_sleep_duration$/],
  sleepScore: [/^sensor\.garmin_connect_sleep_score$/, /^sensor\.withings_sleep_score$/, /^sensor\.(oura|polar|intervals)_sleep_score$/],
  deep: [/^sensor\.garmin_connect_deep_sleep$/, /^sensor\.withings_deep_sleep$/, /^sensor\.(oura|fitbit|polar)_deep_sleep$/],
  light: [/^sensor\.garmin_connect_light_sleep$/, /^sensor\.withings_light_sleep$/, /^sensor\.(oura|fitbit|polar)_light_sleep$/],
  rem: [/^sensor\.garmin_connect_rem_sleep$/, /^sensor\.withings_rem_sleep$/, /^sensor\.(oura|fitbit|polar)_rem_sleep$/],
  awake: [/^sensor\.garmin_connect_awake_time$/, /^sensor\.withings_awake_time$/, /^sensor\.(oura|fitbit|polar)_awake_time$/],
  stress: [/^sensor\.garmin_connect_average_stress_level$/],
  battery: [/^sensor\.garmin_connect_body_battery$/],
  // "Yesterday's steps" gives whole days; today's count comes from stepsToday.
  steps: [/^sensor\.garmin_connect_yesterday_steps$/, /^sensor\.garmin_connect_steps$/, /^sensor\.apple_steps$/, /^sensor\.(oura|fitbit|intervals)_steps$/],
  stepsToday: [/^sensor\.apple_steps$/, /^sensor\.withings_steps_today$/, /^sensor\.garmin_connect_steps$/],
  stepGoal: [/^sensor\.withings_step_goal$/, /^sensor\.garmin_connect_daily_step_goal$/],
  weightGoal: [/^sensor\.withings_weight_goal$/],
  bpSys: [/^sensor\.withings_systolic_blood_pressure$/, /^sensor\.apple_blood_pressure_systolic$/],
  bpDia: [/^sensor\.withings_diastolic_blood_pressure$/, /^sensor\.apple_blood_pressure_diastolic$/],
  vo2: [/^sensor\.garmin_connect_vo2_max$/, /^sensor\.apple_vo2_max$/],
  spo2: [/^sensor\.apple_blood_oxygen$/, /^sensor\.garmin_connect_average_spo2$/, /^sensor\.(oura|intervals)_spo2$/],
  resp: [/^sensor\.apple_respiratory_rate$/, /^sensor\.(oura|polar|intervals)_respiration$/],
  recoveryH: [/^sensor\.garmin_connect_recovery_time$/],
  ftp: [/^sensor\.garmin_connect_ftp_cycling$/],
  fitnessAge: [/^sensor\.garmin_connect_fitness_age$/],
};
/** Signals that get a daily history (the rest are only shown as today's value). */
export const DASH_HISTORY = ['weight', 'hrv', 'rhr', 'sleepH', 'sleepScore', 'deep', 'light', 'rem', 'awake', 'stress', 'steps', 'bpSys', 'bpDia', 'vo2', 'hrvBaseline'];
/** The Home Assistant sensor that lists the latest Garmin activities in its attributes. */
export const GARMIN_ACTIVITIES = 'sensor.garmin_connect_last_activities';

export function pickDashSensors(sensors) {
  const out = {};
  for (const [k, list] of Object.entries(DASH_SIGNALS)) {
    for (const re of list) {
      const s = sensors.find((x) => re.test(x.id) && x.state !== '' && Number.isFinite(Number(x.state)));
      if (s) { out[k] = s; break; }
    }
  }
  return out;
}

/**
 * Last value of each local day as [YYYY-MM-DD, value][]. `shift` moves values back (yesterday's steps).
 * A repeat of the previous value is dropped: Home Assistant writes the old value again after a restart,
 * which would otherwise look like a fresh reading (a blood pressure "taken" the day HA restarted).
 */
export function byDay(points = [], shiftDays = 0) {
  const m = new Map();
  let prev;
  for (const [t, v] of [...points].sort((a, b) => a[0] - b[0])) {
    if (!Number.isFinite(v) || v === prev) continue;
    prev = v; m.set(dayKey(t - shiftDays * DAY), v);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

/** Garmin activities from the Home Assistant attribute, without any location (start points are home). */
export function garminActivities(list = []) {
  if (!Array.isArray(list)) return [];
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
  return list.map((a) => ({
    id: String(a.activityId ?? ''),
    start: a.startTimeLocal ?? a.startTimeGMT ?? a.startTime ?? null,
    name: String(a.activityName ?? 'Activity'),
    type: String(a.activityType ?? 'other'),
    durationS: num(a.duration), distanceM: num(a.distance), avgHr: num(a.averageHR), maxHr: num(a.maxHR),
    kcal: num(a.calories), load: num(a.activityTrainingLoad), aerobicTE: num(a.aerobicTrainingEffect), elevationM: num(a.elevationGain),
    source: 'garmin',
  })).filter((a) => a.start).sort((a, b) => String(b.start).localeCompare(String(a.start)));
}

/** Daily food totals for the last `days` days (today included). */
export function foodDays(food = [], days = 7, now = Date.now()) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const k = dayKey(now - i * DAY);
    const list = food.filter((f) => dayKey(Date.parse(f.time)) === k);
    const sum = (key) => Math.round(list.reduce((a, f) => a + (Number(f[key]) || 0), 0) * 10) / 10;
    out.push({ day: k, entries: list.length, kcal: sum('kcal'), protein: sum('protein'), carbs: sum('carbs'), fat: sum('fat') });
  }
  return out;
}

// ---------- Preferences (style, goal, checklist), stored per person ----------
export const STYLES = ['glass', 'calm', 'editorial', 'night', 'kinetic'];
export const COLOURS = ['ocean', 'alpine', 'forest', 'sunrise', 'berry', 'earth', 'mono', 'bold', 'tarin'];
export const PHOTOS = {
  countryside: { url: 'https://images.unsplash.com/photo-1753198412410-acaa381038f2?auto=format&fit=crop&w=2400&q=80', by: 'Sebastian S', link: 'https://unsplash.com/photos/k9j2Df-Bx4U', place: 'Beacon Hill, South Downs' },
};

/** Russell's answers from the setup interview (18 Dec 2026); used for the owner/admin until they change them. */
export const OWNER_DEFAULTS = {
  style: 'calm', accent: 'ocean', accent2: 'earth', photo: 'countryside',
  goal: { title: 'Run 5K without stopping', date: '2027-09-30', detail: 'Train 3 days a week and be able to run 5 km the whole way without stopping by September 2027.' },
  trainingDays: [3, 6, 0],
  targets: { kcal: 2100, protein: 140, carbs: 220, fat: 70 },
  checklist: [
    { id: 'steps', label: '6,000 steps', auto: 'steps', target: 6000 },
    { id: 'protein', label: '140 g protein', auto: 'protein', target: 140 },
    { id: 'food', label: 'Log your food', auto: 'food' },
    { id: 'weigh', label: 'Weigh in', auto: 'weigh' },
    { id: 'bp', label: 'Blood pressure reading', auto: 'bp' },
    { id: 'lights', label: 'Lights out by 21:50' },
  ],
  notes: [
    { kind: 'plan', text: 'Train 3 days a week: Wednesday, Saturday and Sunday' },
    { kind: 'plan', text: 'Run 5K the whole way without stopping by September 2027' },
    { kind: 'note', text: 'Track sleep, HRV, resting heart rate, weight, stress and blood pressure' },
    { kind: 'note', text: 'Food targets: 2,100 kcal, 140 g protein, 220 g carbs, 70 g fat' },
    { kind: 'note', text: 'Weight comes from the Withings scale' },
    { kind: 'note', text: 'Lights out around 21:50' },
  ],
};
export const GENERIC_DEFAULTS = {
  style: 'calm', accent: 'tarin', accent2: null, photo: 'countryside', goal: null, trainingDays: [], targets: null,
  checklist: [{ id: 'steps', label: '6,000 steps', auto: 'steps', target: 6000 }, { id: 'food', label: 'Log your food', auto: 'food' }, { id: 'weigh', label: 'Weigh in', auto: 'weigh' }],
  notes: [],
};

const str = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : undefined);
/** Keep only known, sensible fields from a prefs update. */
export function cleanPrefs(b = {}, base = GENERIC_DEFAULTS) {
  const out = { ...base };
  if (STYLES.includes(b.style)) out.style = b.style;
  if (COLOURS.includes(b.accent)) out.accent = b.accent;
  if (b.accent2 === null || COLOURS.includes(b.accent2)) out.accent2 = b.accent2;
  if (b.photo && PHOTOS[b.photo]) out.photo = b.photo;
  if (b.goal === null) out.goal = null;
  else if (b.goal && typeof b.goal === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(String(b.goal.date))) out.goal = { title: str(b.goal.title, 80) ?? 'Goal', date: b.goal.date, detail: str(b.goal.detail, 300) ?? '' };
  if (Array.isArray(b.trainingDays)) out.trainingDays = [...new Set(b.trainingDays.map(Number).filter((d) => d >= 0 && d <= 6))];
  if (b.targets === null) out.targets = null;
  else if (b.targets && typeof b.targets === 'object') {
    const t = {}; for (const k of ['kcal', 'protein', 'carbs', 'fat']) { const v = Number(b.targets[k]); if (v > 0 && v < 10000) t[k] = Math.round(v); }
    out.targets = t;
  }
  if (Array.isArray(b.checklist)) out.checklist = b.checklist.slice(0, 12).map((c, i) => ({ id: str(c.id, 30) || `c${i}`, label: str(c.label, 60) || 'Item', ...(['steps', 'protein', 'food', 'weigh', 'bp'].includes(c.auto) ? { auto: c.auto } : {}), ...(Number(c.target) > 0 ? { target: Number(c.target) } : {}) }));
  if (Array.isArray(b.notes)) out.notes = b.notes.slice(0, 40).map((n) => ({ kind: ['plan', 'note', 'workout'].includes(n.kind) ? n.kind : 'note', text: str(n.text, 160) || '' })).filter((n) => n.text);
  return out;
}

/**
 * Everything the dashboard draws, in one object. Every value carries its source.
 * sensors: compact sensor list; hist: { id: [[t, v]] }; activities: raw Garmin list.
 */
export function buildDashboard({ sensors = [], hist = {}, activities = [], workouts = [], food = [], goals = [], profile = {}, prefs, readiness = null, now = Date.now(), days = 90 }) {
  const picked = pickDashSensors(sensors);
  const metrics = {};
  for (const [k, s] of Object.entries(picked)) {
    const series = DASH_HISTORY.includes(k) ? byDay((hist[s.id] ?? []).filter(([t]) => t > now - days * DAY), k === 'steps' && s.id.includes('yesterday') ? 1 : 0) : undefined;
    metrics[k] = { id: s.id, source: s.source, unit: s.unit, value: Number(s.state), updated: s.updated, ...(series ? { series } : {}) };
  }
  const name = String(profile.name ?? '').trim();
  return {
    pulledAt: new Date(now).toISOString(),
    person: { name, initials: name ? name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() : 'ME', heightCm: profile.heightCm, birthYear: profile.birthYear, maxHr: profile.maxHr, ftp: profile.ftp, thresholdKmh: profile.thresholdKmh },
    prefs, photos: PHOTOS, metrics,
    garmin: { device: 'Garmin Connect', activities: garminActivities(activities) },
    workouts: workouts.filter((w) => Date.parse(w.start) > now - 120 * DAY).map((w) => ({
      start: w.start, kind: w.kind, name: w.name, durationS: w.durationS, distanceM: w.distanceM, avgHr: w.avgHr, maxHr: w.maxHr, kcal: w.kcal,
      volumeKg: w.volumeKg, reps: w.reps, source: w.source ?? 'app', outdoor: w.outdoor, plannedId: w.plannedId,
    })),
    food: foodDays(food, 7, now),
    goals: goals.map((g) => ({ type: g.type, label: g.label, target: g.target, unit: g.unit, progress: g.progress })),
    readiness,
  };
}
