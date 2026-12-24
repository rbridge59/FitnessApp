// Each person's own health devices, without Home Assistant: Garmin Connect (their own API key or sign-in), Withings
// (official OAuth, one link per person) and Apple Health (pushed by the Pulse iPhone app, which also carries
// Hume, since the Hume app writes to Apple Health). Everything lands in users/<id>/metrics.json as daily or
// timestamped series under the same sensor ids Home Assistant uses, so the Health page, scores, goals and
// alerts work unchanged whichever way the data arrives.

import { WEARABLE_CATALOG } from './wearables.mjs';

const DAY = 86400_000;
const KEEP_DAYS = 400;

/** Every sensor we store: id -> name, unit, source, and whether it is one value per day. */
export const CATALOG = {
  // Garmin Connect
  'sensor.garmin_connect_steps': { name: 'Steps', unit: 'steps', source: 'garmin', daily: true },
  'sensor.garmin_connect_active_calories': { name: 'Active calories', unit: 'kcal', source: 'garmin', daily: true },
  'sensor.garmin_connect_intensity_minutes': { name: 'Intensity minutes', unit: 'min', source: 'garmin', daily: true },
  'sensor.garmin_connect_resting_heart_rate': { name: 'Resting heart rate', unit: 'bpm', source: 'garmin', daily: true },
  'sensor.garmin_connect_hrv_last_night_average': { name: 'HRV last night', unit: 'ms', source: 'garmin', daily: true },
  'sensor.garmin_connect_sleep_duration': { name: 'Sleep duration', unit: 'min', source: 'garmin', daily: true },
  'sensor.garmin_connect_sleep_score': { name: 'Sleep score', unit: '', source: 'garmin', daily: true },
  'sensor.garmin_connect_deep_sleep': { name: 'Deep sleep', unit: 'min', source: 'garmin', daily: true },
  'sensor.garmin_connect_light_sleep': { name: 'Light sleep', unit: 'min', source: 'garmin', daily: true },
  'sensor.garmin_connect_rem_sleep': { name: 'REM sleep', unit: 'min', source: 'garmin', daily: true },
  'sensor.garmin_connect_awake_duration': { name: 'Awake', unit: 'min', source: 'garmin', daily: true },
  'sensor.garmin_connect_body_battery': { name: 'Body battery', unit: '%', source: 'garmin', daily: true },
  'sensor.garmin_connect_average_stress_level': { name: 'Stress', unit: '', source: 'garmin', daily: true },
  'sensor.garmin_connect_average_spo2': { name: 'Blood oxygen', unit: '%', source: 'garmin', daily: true },
  'sensor.garmin_connect_avg_respiration': { name: 'Respiration', unit: 'brpm', source: 'garmin', daily: true },
  'sensor.garmin_connect_weight': { name: 'Weight', unit: 'kg', source: 'garmin', daily: true },
  'sensor.garmin_connect_body_fat': { name: 'Body fat', unit: '%', source: 'garmin', daily: true },
  // Withings
  'sensor.withings_weight': { name: 'Weight', unit: 'kg', source: 'withings' },
  'sensor.withings_fat_ratio': { name: 'Fat ratio', unit: '%', source: 'withings' },
  'sensor.withings_fat_mass': { name: 'Fat mass', unit: 'kg', source: 'withings' },
  'sensor.withings_muscle_mass': { name: 'Muscle mass', unit: 'kg', source: 'withings' },
  'sensor.withings_bone_mass': { name: 'Bone mass', unit: 'kg', source: 'withings' },
  'sensor.withings_hydration': { name: 'Hydration', unit: 'kg', source: 'withings' },
  'sensor.withings_systolic_blood_pressure': { name: 'Systolic blood pressure', unit: 'mmHg', source: 'withings' },
  'sensor.withings_diastolic_blood_pressure': { name: 'Diastolic blood pressure', unit: 'mmHg', source: 'withings' },
  'sensor.withings_heart_pulse': { name: 'Heart pulse', unit: 'bpm', source: 'withings' },
  'sensor.withings_spo2': { name: 'SpO2', unit: '%', source: 'withings' },
  'sensor.withings_body_temperature': { name: 'Body temperature', unit: '°C', source: 'withings' },
  'sensor.withings_step_count': { name: 'Steps', unit: 'steps', source: 'withings', daily: true },
  'sensor.withings_active_calories': { name: 'Active calories', unit: 'kcal', source: 'withings', daily: true },
  'sensor.withings_total_sleep': { name: 'Total sleep', unit: 'min', source: 'withings', daily: true },
  'sensor.withings_sleep_score': { name: 'Sleep score', unit: '', source: 'withings', daily: true },
  'sensor.withings_deep_sleep': { name: 'Deep sleep', unit: 'min', source: 'withings', daily: true },
  'sensor.withings_light_sleep': { name: 'Light sleep', unit: 'min', source: 'withings', daily: true },
  'sensor.withings_rem_sleep': { name: 'REM sleep', unit: 'min', source: 'withings', daily: true },
  'sensor.withings_awake_time': { name: 'Awake', unit: 'min', source: 'withings', daily: true },
  'sensor.withings_sleep_heart_rate_average': { name: 'Sleep heart rate', unit: 'bpm', source: 'withings', daily: true },
  // Apple Health (and Hume, Withings or anything else that writes to it), pushed by the Pulse app
  'sensor.apple_steps': { name: 'Steps', unit: 'steps', source: 'apple', daily: true },
  'sensor.apple_active_energy': { name: 'Active energy', unit: 'kcal', source: 'apple', daily: true },
  'sensor.apple_exercise_time': { name: 'Exercise time', unit: 'min', source: 'apple', daily: true },
  'sensor.apple_resting_heart_rate': { name: 'Resting heart rate', unit: 'bpm', source: 'apple', daily: true },
  'sensor.apple_hrv': { name: 'HRV', unit: 'ms', source: 'apple', daily: true },
  'sensor.apple_respiratory_rate': { name: 'Respiratory rate', unit: 'brpm', source: 'apple', daily: true },
  'sensor.apple_blood_oxygen': { name: 'Blood oxygen', unit: '%', source: 'apple', daily: true },
  'sensor.apple_vo2_max': { name: 'VO2 max', unit: 'ml/kg/min', source: 'apple', daily: true },
  'sensor.apple_weight': { name: 'Weight', unit: 'kg', source: 'apple', daily: true },
  'sensor.apple_body_fat': { name: 'Body fat', unit: '%', source: 'apple', daily: true },
  'sensor.apple_bmi': { name: 'BMI', unit: '', source: 'apple', daily: true },
  'sensor.apple_lean_body_mass': { name: 'Lean body mass', unit: 'kg', source: 'apple', daily: true },
  'sensor.apple_blood_pressure_systolic': { name: 'Blood pressure systolic', unit: 'mmHg', source: 'apple', daily: true },
  'sensor.apple_blood_pressure_diastolic': { name: 'Blood pressure diastolic', unit: 'mmHg', source: 'apple', daily: true },
  'sensor.apple_sleep_hours': { name: 'Sleep', unit: 'h', source: 'apple', daily: true },
  'sensor.apple_sleep_deep': { name: 'Deep sleep', unit: 'min', source: 'apple', daily: true },
  'sensor.apple_sleep_core': { name: 'Core sleep', unit: 'min', source: 'apple', daily: true },
  'sensor.apple_sleep_rem': { name: 'REM sleep', unit: 'min', source: 'apple', daily: true },
  'sensor.apple_sleep_awake': { name: 'Awake', unit: 'min', source: 'apple', daily: true },
  'sensor.apple_dietary_energy': { name: 'Dietary energy', unit: 'kcal', source: 'apple', daily: true },
  // Oura, Fitbit, Polar and Intervals.icu (see wearables.mjs)
  ...WEARABLE_CATALOG,
};

/** The Pulse app sends short keys; each maps to one Apple sensor. */
export const APPLE_KEYS = Object.fromEntries(Object.keys(CATALOG).filter((id) => id.startsWith('sensor.apple_')).map((id) => [id.slice('sensor.apple_'.length), id]));

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** A daily value is stamped at noon local time (sleep at 7 am, the morning you woke up). */
export const dayStamp = (date, hour = 12) => { const [y, m, d] = String(date).split('-').map(Number); return new Date(y, m - 1, d, hour).getTime(); };
/** Every calendar date from one time to another, both included. */
export function datesBetween(from, to) {
  const out = [], last = ymd(to), d = new Date(dayStamp(ymd(from)));
  for (; ymd(d) <= last; d.setDate(d.getDate() + 1)) out.push(ymd(d));
  return out;
}
const sleepId = (id) => /sleep|awake/.test(id);

export const emptyStore = () => ({ series: {}, sync: {} });

/**
 * Merge new points into the store. Daily sensors keep one value per calendar day (the newest wins, so
 * today's steps go up as the day goes on); others keep each reading, de-duplicated by time.
 */
export function mergePoints(store, id, points, now = Date.now()) {
  const meta = CATALOG[id];
  if (!meta) return 0;
  const clean = (points ?? []).map(([t, v]) => [Number(t), Number(v)]).filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v) && t > now - KEEP_DAYS * DAY && t < now + 2 * DAY);
  if (!clean.length) return 0;
  const map = new Map((store.series[id] ?? []).map((p) => [meta.daily ? ymd(p[0]) : p[0], p]));
  for (const p of clean) map.set(meta.daily ? ymd(p[0]) : p[0], p);
  store.series[id] = [...map.values()].filter(([t]) => t > now - KEEP_DAYS * DAY).sort((a, b) => a[0] - b[0]);
  return clean.length;
}

/** Merge a { sensorId: points } batch; returns how many points came in. */
export function mergeAll(store, batch, now = Date.now()) {
  let n = 0;
  for (const [id, pts] of Object.entries(batch)) n += mergePoints(store, id, pts, now);
  return n;
}

/** The latest value of each stored sensor, in the same shape as Home Assistant's (see hass.mjs). */
export function ownSensors(store) {
  const out = [];
  for (const [id, pts] of Object.entries(store.series ?? {})) {
    const meta = CATALOG[id];
    if (!meta || !pts.length) continue;
    const [t, v] = pts[pts.length - 1];
    out.push({ id, name: meta.name, source: meta.source, state: String(Math.round(v * 100) / 100), unit: meta.unit, updated: new Date(Math.min(t, Date.now())).toISOString(), own: true });
  }
  return out;
}

export function ownHistory(store, ids, days, now = Date.now()) {
  const from = now - Math.min(400, Math.max(1, days)) * DAY;
  const out = {};
  for (const id of ids) if (store.series?.[id]) out[id] = store.series[id].filter(([t]) => t >= from);
  return out;
}

/** Your own sensors win over Home Assistant ones with the same id. */
export function mergeSensors(own, hass) {
  const have = new Set(own.map((s) => s.id));
  return [...own, ...hass.filter((s) => !have.has(s.id))];
}

/** Turn what the Pulse app sends ({ metrics: { steps: [[ms or 'YYYY-MM-DD', value], …] } }) into sensor points. */
export function applePoints(body) {
  const out = {};
  for (const [key, list] of Object.entries(body?.metrics ?? {})) {
    const id = APPLE_KEYS[key];
    if (!id || !Array.isArray(list)) continue;
    out[id] = list.slice(0, 1000).map(([t, v]) => [typeof t === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t) ? dayStamp(t, sleepId(id) ? 7 : 12) : typeof t === 'string' ? Date.parse(t) : Number(t), Number(v)]);
  }
  return out;
}

// ---------- Withings (official API: https://developer.withings.com) ----------
const WITHINGS_AUTH = 'https://account.withings.com/oauth2_user/authorize2';
const WITHINGS_API = 'https://wbsapi.withings.net';
export const WITHINGS_SCOPES = 'user.info,user.metrics,user.activity';

export function withingsAuthorizeUrl({ clientId, redirectUri, state }) {
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, scope: WITHINGS_SCOPES, redirect_uri: redirectUri, state });
  return `${WITHINGS_AUTH}?${q}`;
}

async function withingsPost(fetchImpl, path, params, token) {
  const res = await fetchImpl(`${WITHINGS_API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: new URLSearchParams(params).toString(), signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Withings error ${res.status}`);
  const j = await res.json();
  if (j.status !== 0) throw Object.assign(new Error(j.status === 343 || j.status === 401 ? 'Withings sign-in expired' : `Withings error ${j.status}${j.error ? `: ${j.error}` : ''}`), { withingsStatus: j.status });
  return j.body;
}

const tokenShape = (b, now) => ({ accessToken: b.access_token, refreshToken: b.refresh_token, expiresAt: now + (Number(b.expires_in) || 10800) * 1000, userId: String(b.userid ?? '') });

export async function withingsExchange(fetchImpl, { clientId, clientSecret, code, redirectUri }, now = Date.now()) {
  const b = await withingsPost(fetchImpl, '/v2/oauth2', { action: 'requesttoken', grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri });
  return tokenShape(b, now);
}

/** Refresh when the access token has under 5 minutes left. Withings replaces the refresh token each time, so save what comes back. */
export async function withingsFresh(fetchImpl, t, { clientId, clientSecret }, now = Date.now()) {
  if (t.expiresAt - now > 5 * 60_000) return t;
  const b = await withingsPost(fetchImpl, '/v2/oauth2', { action: 'requesttoken', grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: t.refreshToken });
  return { ...tokenShape(b, now), userId: t.userId };
}

/** Withings measure types -> our sensor ids. */
export const WITHINGS_MEAS = { 1: 'sensor.withings_weight', 6: 'sensor.withings_fat_ratio', 8: 'sensor.withings_fat_mass', 76: 'sensor.withings_muscle_mass', 88: 'sensor.withings_bone_mass', 77: 'sensor.withings_hydration', 9: 'sensor.withings_diastolic_blood_pressure', 10: 'sensor.withings_systolic_blood_pressure', 11: 'sensor.withings_heart_pulse', 54: 'sensor.withings_spo2', 71: 'sensor.withings_body_temperature' };

export function parseWithingsMeasures(body) {
  const out = {};
  for (const g of body?.measuregrps ?? []) {
    if (g.category === 2) continue; // 2 = user objectives, not real measurements
    for (const m of g.measures ?? []) {
      const id = WITHINGS_MEAS[m.type];
      if (!id) continue;
      (out[id] ??= []).push([g.date * 1000, m.value * 10 ** m.unit]);
    }
  }
  return out;
}
export function parseWithingsActivity(body) {
  const out = {};
  for (const a of body?.activities ?? []) {
    const t = dayStamp(a.date);
    if (a.steps !== undefined) (out['sensor.withings_step_count'] ??= []).push([t, a.steps]);
    if (a.calories !== undefined) (out['sensor.withings_active_calories'] ??= []).push([t, a.calories]);
  }
  return out;
}
export function parseWithingsSleep(body) {
  const out = {};
  const add = (id, t, v, k = 1) => { if (v !== undefined && v !== null && Number.isFinite(Number(v))) (out[id] ??= []).push([t, Number(v) * k]); };
  for (const s of body?.series ?? []) {
    const t = dayStamp(s.date, 7), d = s.data ?? {};
    add('sensor.withings_total_sleep', t, d.total_sleep_time, 1 / 60);
    add('sensor.withings_deep_sleep', t, d.deepsleepduration, 1 / 60);
    add('sensor.withings_light_sleep', t, d.lightsleepduration, 1 / 60);
    add('sensor.withings_rem_sleep', t, d.remsleepduration, 1 / 60);
    add('sensor.withings_awake_time', t, d.wakeupduration, 1 / 60);
    add('sensor.withings_sleep_score', t, d.sleep_score);
    add('sensor.withings_sleep_heart_rate_average', t, d.hr_average);
  }
  return out;
}

/** Pull everything since `since` (ms). Returns sensor points. */
export async function withingsPull(fetchImpl, accessToken, since, now = Date.now()) {
  const from = Math.floor(since / 1000), startYmd = ymd(since), endYmd = ymd(now);
  const out = {};
  const add = (b) => { for (const [k, v] of Object.entries(b)) (out[k] ??= []).push(...v); };
  add(parseWithingsMeasures(await withingsPost(fetchImpl, '/measure', { action: 'getmeas', meastypes: Object.keys(WITHINGS_MEAS).join(','), category: '1', startdate: String(from), enddate: String(Math.floor(now / 1000)) }, accessToken)));
  // Activity and sleep need their own scopes on some devices; one failing shouldn't stop the rest.
  try { add(parseWithingsActivity(await withingsPost(fetchImpl, '/v2/measure', { action: 'getactivity', startdateymd: startYmd, enddateymd: endYmd, data_fields: 'steps,calories' }, accessToken))); } catch (e) { if (e.withingsStatus === 343) throw e; }
  try { add(parseWithingsSleep(await withingsPost(fetchImpl, '/v2/sleep', { action: 'getsummary', startdateymd: startYmd, enddateymd: endYmd, data_fields: 'total_sleep_time,deepsleepduration,lightsleepduration,remsleepduration,wakeupduration,sleep_score,hr_average' }, accessToken))); } catch (e) { if (e.withingsStatus === 343) throw e; }
  return out;
}

// ---------- Garmin Connect (each person's own API key or sign-in; see garminapi.mjs and garmin.mjs) ----------
/** Turn one day of Garmin's daily summary, sleep and HRV replies into sensor points. */
export function parseGarminDay(date, { summary, sleep, hrv, weight } = {}) {
  const out = {};
  const t = dayStamp(date), ts = dayStamp(date, 7);
  const add = (id, at, v, k = 1) => { if (v !== undefined && v !== null && Number.isFinite(Number(v))) (out[id] ??= []).push([at, Number(v) * k]); };
  const s = summary ?? {};
  add('sensor.garmin_connect_steps', t, s.totalSteps);
  add('sensor.garmin_connect_active_calories', t, s.activeKilocalories);
  if (s.moderateIntensityMinutes !== undefined || s.vigorousIntensityMinutes !== undefined) add('sensor.garmin_connect_intensity_minutes', t, (s.moderateIntensityMinutes ?? 0) + 2 * (s.vigorousIntensityMinutes ?? 0));
  add('sensor.garmin_connect_resting_heart_rate', ts, s.restingHeartRate);
  add('sensor.garmin_connect_body_battery', t, s.bodyBatteryMostRecentValue);
  if (Number(s.averageStressLevel) >= 0) add('sensor.garmin_connect_average_stress_level', t, s.averageStressLevel);
  add('sensor.garmin_connect_average_spo2', ts, s.averageSpo2);
  add('sensor.garmin_connect_avg_respiration', ts, s.avgWakingRespirationValue);
  const d = sleep?.dailySleepDTO ?? {};
  if (Number(d.sleepTimeSeconds) > 0) {
    add('sensor.garmin_connect_sleep_duration', ts, d.sleepTimeSeconds, 1 / 60);
    add('sensor.garmin_connect_deep_sleep', ts, d.deepSleepSeconds, 1 / 60);
    add('sensor.garmin_connect_light_sleep', ts, d.lightSleepSeconds, 1 / 60);
    add('sensor.garmin_connect_rem_sleep', ts, d.remSleepSeconds, 1 / 60);
    add('sensor.garmin_connect_awake_duration', ts, d.awakeSleepSeconds, 1 / 60);
    add('sensor.garmin_connect_sleep_score', ts, d.sleepScores?.overall?.value);
  }
  add('sensor.garmin_connect_hrv_last_night_average', ts, hrv?.hrvSummary?.lastNightAvg);
  const w = weight?.dateWeightList?.[weight.dateWeightList.length - 1] ?? weight?.dailyWeightSummaries?.[0]?.latestWeight;
  if (w?.weight) add('sensor.garmin_connect_weight', t, w.weight, 1 / 1000);
  if (w?.bodyFat) add('sensor.garmin_connect_body_fat', t, w.bodyFat);
  return out;
}
