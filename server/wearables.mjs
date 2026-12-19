// More wearables, each person linking their own account: Oura, Fitbit and Polar (official OAuth APIs),
// Intervals.icu (personal API key) and Hevy (personal API key, Hevy Pro). Daily values land in the same
// metrics.json store as Garmin and Withings (see devices.mjs), so scores, goals and the dashboard use them.

const DAY = 86400_000;
const pad = (n) => String(n).padStart(2, '0');
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayStamp = (date, hour = 12) => { const [y, m, d] = String(date).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d, hour).getTime(); };
const n = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));

const S = (source, name, unit) => ({ name, unit, source, daily: true });
export const WEARABLE_CATALOG = {
  'sensor.oura_steps': S('oura', 'Steps', 'steps'), 'sensor.oura_active_calories': S('oura', 'Active calories', 'kcal'),
  'sensor.oura_resting_heart_rate': S('oura', 'Lowest sleeping heart rate', 'bpm'), 'sensor.oura_hrv': S('oura', 'HRV', 'ms'),
  'sensor.oura_sleep_duration': S('oura', 'Sleep duration', 'min'), 'sensor.oura_sleep_score': S('oura', 'Sleep score', ''),
  'sensor.oura_deep_sleep': S('oura', 'Deep sleep', 'min'), 'sensor.oura_light_sleep': S('oura', 'Light sleep', 'min'), 'sensor.oura_rem_sleep': S('oura', 'REM sleep', 'min'), 'sensor.oura_awake_time': S('oura', 'Awake', 'min'),
  'sensor.oura_readiness': S('oura', 'Readiness', ''), 'sensor.oura_spo2': S('oura', 'Blood oxygen', '%'), 'sensor.oura_respiration': S('oura', 'Respiration', 'brpm'), 'sensor.oura_temperature_deviation': S('oura', 'Temperature deviation', '°C'),
  'sensor.fitbit_steps': S('fitbit', 'Steps', 'steps'), 'sensor.fitbit_resting_heart_rate': S('fitbit', 'Resting heart rate', 'bpm'), 'sensor.fitbit_hrv': S('fitbit', 'HRV', 'ms'),
  'sensor.fitbit_sleep_duration': S('fitbit', 'Sleep duration', 'min'), 'sensor.fitbit_sleep_efficiency': S('fitbit', 'Sleep efficiency', '%'),
  'sensor.fitbit_deep_sleep': S('fitbit', 'Deep sleep', 'min'), 'sensor.fitbit_light_sleep': S('fitbit', 'Light sleep', 'min'), 'sensor.fitbit_rem_sleep': S('fitbit', 'REM sleep', 'min'), 'sensor.fitbit_awake_time': S('fitbit', 'Awake', 'min'),
  'sensor.fitbit_weight': S('fitbit', 'Weight', 'kg'), 'sensor.fitbit_body_fat': S('fitbit', 'Body fat', '%'),
  'sensor.polar_sleep_duration': S('polar', 'Sleep duration', 'min'), 'sensor.polar_sleep_score': S('polar', 'Sleep score', ''),
  'sensor.polar_deep_sleep': S('polar', 'Deep sleep', 'min'), 'sensor.polar_light_sleep': S('polar', 'Light sleep', 'min'), 'sensor.polar_rem_sleep': S('polar', 'REM sleep', 'min'), 'sensor.polar_awake_time': S('polar', 'Awake', 'min'),
  'sensor.polar_hrv': S('polar', 'HRV (Nightly Recharge)', 'ms'), 'sensor.polar_resting_heart_rate': S('polar', 'Sleeping heart rate', 'bpm'), 'sensor.polar_respiration': S('polar', 'Respiration', 'brpm'),
  'sensor.intervals_resting_heart_rate': S('intervals', 'Resting heart rate', 'bpm'), 'sensor.intervals_hrv': S('intervals', 'HRV', 'ms'),
  'sensor.intervals_sleep_duration': S('intervals', 'Sleep duration', 'min'), 'sensor.intervals_sleep_score': S('intervals', 'Sleep score', ''),
  'sensor.intervals_weight': S('intervals', 'Weight', 'kg'), 'sensor.intervals_body_fat': S('intervals', 'Body fat', '%'), 'sensor.intervals_steps': S('intervals', 'Steps', 'steps'),
  'sensor.intervals_spo2': S('intervals', 'Blood oxygen', '%'), 'sensor.intervals_respiration': S('intervals', 'Respiration', 'brpm'), 'sensor.intervals_readiness': S('intervals', 'Readiness', ''),
};

/** OAuth details for the providers that use it. */
export const OAUTH = {
  oura: { label: 'Oura', authUrl: 'https://cloud.ouraring.com/oauth/authorize', tokenUrl: 'https://api.ouraring.com/oauth/token', scope: 'daily heartrate personal session spo2', idKey: 'OURA_CLIENT_ID', secretKey: 'OURA_CLIENT_SECRET', basic: false, pkce: false, dev: 'https://cloud.ouraring.com/oauth/applications' },
  fitbit: { label: 'Fitbit', authUrl: 'https://www.fitbit.com/oauth2/authorize', tokenUrl: 'https://api.fitbit.com/oauth2/token', scope: 'activity heartrate sleep weight', idKey: 'FITBIT_CLIENT_ID', secretKey: 'FITBIT_CLIENT_SECRET', basic: true, pkce: true, dev: 'https://dev.fitbit.com/apps/new' },
  polar: { label: 'Polar', authUrl: 'https://flow.polar.com/oauth2/authorization', tokenUrl: 'https://polarremote.com/v2/oauth2/token', scope: 'accesslink.read_all', idKey: 'POLAR_CLIENT_ID', secretKey: 'POLAR_CLIENT_SECRET', basic: true, pkce: false, dev: 'https://admin.polaraccesslink.com' },
};

export function authorizeUrl(provider, { clientId, redirectUri, state, codeChallenge }) {
  const p = OAUTH[provider];
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, state, scope: p.scope });
  if (p.pkce && codeChallenge) { q.set('code_challenge', codeChallenge); q.set('code_challenge_method', 'S256'); }
  return `${p.authUrl}?${q}`;
}

async function tokenCall(fetchImpl, provider, params, { clientId, clientSecret }) {
  const p = OAUTH[provider];
  const body = new URLSearchParams(params);
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  if (p.basic) headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
  else { body.set('client_id', clientId); body.set('client_secret', clientSecret); }
  if (provider === 'fitbit') body.set('client_id', clientId);
  const res = await fetchImpl(p.tokenUrl, { method: 'POST', headers, body: body.toString(), signal: AbortSignal.timeout(20000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${p.label} sign-in failed (${res.status}${j.error ? `: ${j.error}` : ''})`);
  return j;
}
const shape = (j, now) => ({ accessToken: j.access_token, refreshToken: j.refresh_token ?? null, expiresAt: j.expires_in ? now + Number(j.expires_in) * 1000 : null, userId: String(j.x_user_id ?? j.user_id ?? '') || null });

export async function exchange(fetchImpl, provider, { code, redirectUri, codeVerifier, ...creds }, now = Date.now()) {
  const params = { grant_type: 'authorization_code', code, redirect_uri: redirectUri, ...(codeVerifier ? { code_verifier: codeVerifier } : {}) };
  return shape(await tokenCall(fetchImpl, provider, params, creds), now);
}
/** Refresh when under 5 minutes are left. Providers may replace the refresh token, so save what comes back. */
export async function fresh(fetchImpl, provider, t, creds, now = Date.now()) {
  if (!t.expiresAt || t.expiresAt - now > 5 * 60_000 || !t.refreshToken) return t;
  const j = await tokenCall(fetchImpl, provider, { grant_type: 'refresh_token', refresh_token: t.refreshToken }, creds);
  return { ...shape(j, now), userId: t.userId, refreshToken: j.refresh_token ?? t.refreshToken };
}

async function getJson(fetchImpl, url, headers, label) {
  const res = await fetchImpl(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20000) });
  if (res.status === 401) throw new Error(`${label} sign-in expired: link it again`);
  if (res.status === 204) return null;
  if (!res.ok) throw new Error(`${label} error ${res.status}`);
  return res.json();
}
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
function adder() {
  const out = {};
  const add = (id, at, v, k = 1) => { const x = n(v); if (x !== undefined) (out[id] ??= []).push([at, x * k]); };
  return { out, add };
}

// ---------- Oura (API v2) ----------
export function parseOura({ dailySleep = [], sleep = [], readiness = [], activity = [], spo2 = [] }) {
  const { out, add } = adder();
  for (const d of dailySleep) add('sensor.oura_sleep_score', dayStamp(d.day, 7), d.score);
  // The main sleep of each day (the longest "long_sleep").
  const main = new Map();
  for (const s of sleep) { if (s.type && s.type !== 'long_sleep') continue; const cur = main.get(s.day); if (!cur || (s.total_sleep_duration ?? 0) > (cur.total_sleep_duration ?? 0)) main.set(s.day, s); }
  for (const [day, s] of main) {
    const t = dayStamp(day, 7);
    add('sensor.oura_sleep_duration', t, s.total_sleep_duration, 1 / 60); add('sensor.oura_deep_sleep', t, s.deep_sleep_duration, 1 / 60);
    add('sensor.oura_light_sleep', t, s.light_sleep_duration, 1 / 60); add('sensor.oura_rem_sleep', t, s.rem_sleep_duration, 1 / 60); add('sensor.oura_awake_time', t, s.awake_time, 1 / 60);
    add('sensor.oura_hrv', t, s.average_hrv); add('sensor.oura_resting_heart_rate', t, s.lowest_heart_rate); add('sensor.oura_respiration', t, s.average_breath);
  }
  for (const r of readiness) { add('sensor.oura_readiness', dayStamp(r.day, 7), r.score); add('sensor.oura_temperature_deviation', dayStamp(r.day, 7), r.temperature_deviation); }
  for (const a of activity) { add('sensor.oura_steps', dayStamp(a.day), a.steps); add('sensor.oura_active_calories', dayStamp(a.day), a.active_calories); }
  for (const s of spo2) add('sensor.oura_spo2', dayStamp(s.day, 7), s.spo2_percentage?.average);
  return out;
}
export async function pullOura(fetchImpl, token, since, now = Date.now()) {
  const q = `start_date=${ymd(since)}&end_date=${ymd(now + DAY)}`;
  const get = (path) => getJson(fetchImpl, `https://api.ouraring.com/v2/usercollection/${path}?${q}`, bearer(token), 'Oura').then((j) => j?.data ?? []);
  const [dailySleep, sleep, readiness, activity, spo2] = await Promise.all(['daily_sleep', 'sleep', 'daily_readiness', 'daily_activity', 'daily_spo2'].map((p) => get(p).catch((e) => { if (/expired/.test(e.message)) throw e; return []; })));
  return parseOura({ dailySleep, sleep, readiness, activity, spo2 });
}

// ---------- Fitbit (Web API) ----------
export function parseFitbit({ steps = [], heart = [], sleep = [], hrv = [], weight = [] }) {
  const { out, add } = adder();
  for (const s of steps) add('sensor.fitbit_steps', dayStamp(s.dateTime), s.value);
  for (const h of heart) add('sensor.fitbit_resting_heart_rate', dayStamp(h.dateTime, 7), h.value?.restingHeartRate);
  for (const h of hrv) add('sensor.fitbit_hrv', dayStamp(h.dateTime, 7), h.value?.dailyRmssd);
  for (const s of sleep) {
    if (s.isMainSleep === false) continue;
    const t = dayStamp(s.dateOfSleep, 7), lv = s.levels?.summary ?? {};
    add('sensor.fitbit_sleep_duration', t, s.minutesAsleep); add('sensor.fitbit_sleep_efficiency', t, s.efficiency);
    add('sensor.fitbit_deep_sleep', t, lv.deep?.minutes); add('sensor.fitbit_light_sleep', t, lv.light?.minutes); add('sensor.fitbit_rem_sleep', t, lv.rem?.minutes); add('sensor.fitbit_awake_time', t, lv.wake?.minutes);
  }
  for (const w of weight) { add('sensor.fitbit_weight', dayStamp(w.date), w.weight); add('sensor.fitbit_body_fat', dayStamp(w.date), w.fat); }
  return out;
}
export async function pullFitbit(fetchImpl, token, since, now = Date.now()) {
  const a = ymd(Math.max(since, now - 30 * DAY)), b = ymd(now);
  // Metric units (kg) need a non-US locale.
  const h = { ...bearer(token), 'Accept-Language': 'en_GB' };
  const get = (path, key) => getJson(fetchImpl, `https://api.fitbit.com${path}`, h, 'Fitbit').then((j) => j?.[key] ?? []).catch((e) => { if (/expired/.test(e.message)) throw e; return []; });
  const [steps, heart, sleep, hrv, weight] = await Promise.all([
    get(`/1/user/-/activities/steps/date/${a}/${b}.json`, 'activities-steps'), get(`/1/user/-/activities/heart/date/${a}/${b}.json`, 'activities-heart'),
    get(`/1.2/user/-/sleep/date/${a}/${b}.json`, 'sleep'), get(`/1/user/-/hrv/date/${a}/${b}.json`, 'hrv'), get(`/1/user/-/body/log/weight/date/${a}/${b}.json`, 'weight'),
  ]);
  return parseFitbit({ steps, heart, sleep, hrv, weight });
}

// ---------- Polar (AccessLink v3) ----------
export function parsePolar({ nights = [], recharge = [] }) {
  const { out, add } = adder();
  for (const s of nights) {
    const t = dayStamp(s.date, 7);
    const total = (n(s.light_sleep) ?? 0) + (n(s.deep_sleep) ?? 0) + (n(s.rem_sleep) ?? 0);
    if (total > 0) add('sensor.polar_sleep_duration', t, total, 1 / 60);
    add('sensor.polar_deep_sleep', t, s.deep_sleep, 1 / 60); add('sensor.polar_light_sleep', t, s.light_sleep, 1 / 60); add('sensor.polar_rem_sleep', t, s.rem_sleep, 1 / 60);
    add('sensor.polar_awake_time', t, s.total_interruption_duration, 1 / 60); add('sensor.polar_sleep_score', t, s.sleep_score);
  }
  for (const r of recharge) { const t = dayStamp(r.date, 7); add('sensor.polar_hrv', t, r.heart_rate_variability_avg); add('sensor.polar_resting_heart_rate', t, r.heart_rate_avg); add('sensor.polar_respiration', t, r.breathing_rate_avg); }
  return out;
}
/** Polar needs each person registered with the app once after linking (409 means already registered). */
export async function registerPolar(fetchImpl, token, userId) {
  const res = await fetchImpl('https://www.polaraccesslink.com/v3/users', { method: 'POST', headers: { ...bearer(token), 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ 'member-id': String(userId) }), signal: AbortSignal.timeout(20000) });
  if (!res.ok && res.status !== 409) throw new Error(`Polar registration failed (${res.status})`);
}
export async function pullPolar(fetchImpl, token) {
  const get = (path, key) => getJson(fetchImpl, `https://www.polaraccesslink.com/v3/users/${path}`, bearer(token), 'Polar').then((j) => j?.[key] ?? []).catch((e) => { if (/expired/.test(e.message)) throw e; return []; });
  const [nights, recharge] = await Promise.all([get('sleep', 'nights'), get('nightly-recharge', 'recharges')]);
  return parsePolar({ nights, recharge });
}

// ---------- Intervals.icu (wellness, personal API key) ----------
export function parseIntervals(list = []) {
  const { out, add } = adder();
  for (const w of list) {
    const day = w.id ?? w.date; if (!day) continue;
    const t = dayStamp(day, 7), td = dayStamp(day);
    add('sensor.intervals_resting_heart_rate', t, w.restingHR); add('sensor.intervals_hrv', t, w.hrv);
    add('sensor.intervals_sleep_duration', t, w.sleepSecs, 1 / 60); add('sensor.intervals_sleep_score', t, w.sleepScore);
    add('sensor.intervals_weight', td, w.weight); add('sensor.intervals_body_fat', td, w.bodyFat); add('sensor.intervals_steps', td, w.steps);
    add('sensor.intervals_spo2', t, w.spO2); add('sensor.intervals_respiration', t, w.respiration); add('sensor.intervals_readiness', t, w.readiness);
  }
  return out;
}
export const intervalsAuth = (apiKey) => ({ Authorization: `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}` });
export async function pullIntervals(fetchImpl, { apiKey, athleteId = '0' }, since, now = Date.now()) {
  const id = /^[i\d]+$/.test(String(athleteId)) ? athleteId : '0';
  const list = await getJson(fetchImpl, `https://intervals.icu/api/v1/athlete/${id}/wellness?oldest=${ymd(since)}&newest=${ymd(now)}`, intervalsAuth(apiKey), 'Intervals.icu');
  return parseIntervals(Array.isArray(list) ? list : []);
}

// ---------- Hevy (strength sessions, personal API key) ----------
/** Hevy workouts -> PT session logs (same shape as the Strong/Hevy CSV import). */
export function hevyToLogs(workouts = []) {
  return workouts.map((w) => ({
    at: new Date(w.start_time).toISOString(), planId: 'hevy', planName: 'Hevy', day: String(w.title ?? 'Workout').slice(0, 40), source: 'hevy',
    minutes: w.end_time ? Math.round((Date.parse(w.end_time) - Date.parse(w.start_time)) / 60000) : 0,
    exercises: (w.exercises ?? []).map((e) => ({ name: String(e.title ?? '').slice(0, 60), target: '', sets: (e.sets ?? []).map((s) => ({ reps: n(s.reps) ?? null, kg: n(s.weight_kg) ?? null, done: true, ...(s.type === 'warmup' ? { warmup: true } : {}), ...(n(s.rpe) ? { rpe: n(s.rpe) } : {}) })) })).filter((e) => e.name),
  })).filter((l) => Number.isFinite(Date.parse(l.at)) && l.exercises.length);
}
export async function pullHevy(fetchImpl, apiKey, { pages = 3 } = {}) {
  const all = [];
  for (let page = 1; page <= pages; page++) {
    const j = await getJson(fetchImpl, `https://api.hevyapp.com/v1/workouts?page=${page}&pageSize=10`, { 'api-key': apiKey }, 'Hevy');
    all.push(...(j?.workouts ?? []));
    if (!j || page >= (j.page_count ?? 1)) break;
  }
  return hevyToLogs(all);
}
