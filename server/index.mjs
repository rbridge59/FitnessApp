// Small API service for things the browser can't do safely on its own (keeping the Strava secret).
import http from 'node:http';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, mkdir, rm, readdir, rename, cp } from 'node:fs/promises';
import { authorizeUrl, exchangeCode, freshTokens, uploadFit } from './strava.mjs';
import { loadRoute } from './routing.mjs';
import { makeHass } from './hass.mjs';
import { makeSridu } from './sridu.mjs';
import { makeGarmin } from './garmin.mjs';
import { makeGarminApi } from './garminapi.mjs';
import * as c2 from './concept2.mjs';
import { CATALOG, emptyStore, mergeAll, ownSensors, ownHistory, mergeSensors, applePoints, withingsAuthorizeUrl, withingsExchange, withingsFresh, withingsPull, parseGarminDay, datesBetween } from './devices.mjs';
import { als, makeAuth, tooMany, checkPassword } from './auth.mjs';
import { pickSensors, pickScoreSensors, dailyScores, readiness, goalProgress, adaptGoal, weekSummary, dueAlerts, illnessCheck, calorieTarget, toCsv, GOAL_TYPES, ALERTS, weekStart, dayKey } from './wellbeing.mjs';
import { aiConfigured, weeklyReview, mealFromPhoto, labelFromPhoto, planEdit, readLabReport, healthReport, doctorChat, recipeEstimate, translateStrings, voiceCoachLines } from './ai.mjs';
import { makeExtras } from './extras.mjs';
import { makeGame } from './game.mjs';
import { medsSummary } from './meds.mjs';
import { cleanReport, markerTrends, healthContext, redFlag } from './labs.mjs';
import { adaptPlan, undoAdapt, weeklyReport, reportWeek } from './planadapt.mjs';
import * as challenges from './challenges.mjs';
import { buildDashboard, cleanPrefs, pickDashSensors, DASH_HISTORY, GARMIN_ACTIVITIES, OWNER_DEFAULTS, GENERIC_DEFAULTS } from './dashboard.mjs';

const ROUTES = JSON.parse(await readFile(new URL('./routes.json', import.meta.url), 'utf8'));

// Connection settings can be edited in the app (Settings > Connections). Values saved there live in
// data/config.json and override .env. Secrets are never sent back to the browser.
const CONFIG = [
  { key: 'HASS_URL', label: 'Home Assistant URL', secret: false },
  { key: 'HASS_TOKEN', label: 'Home Assistant token', secret: true },
  { key: 'GARMIN_PERSONAL_API_KEY', label: 'Garmin personal API key (reads your activities and health data; from Garmin Connect > Settings > Personal API token)', secret: true },
  { key: 'GARMIN_EMAIL', label: 'Garmin Connect email (for uploads and sending workouts)', secret: false },
  { key: 'GARMIN_PASSWORD', label: 'Garmin Connect password', secret: true },
  { key: 'WITHINGS_CLIENT_ID', label: 'Withings client ID (lets each person link their own Withings)', secret: false },
  { key: 'WITHINGS_CLIENT_SECRET', label: 'Withings client secret', secret: true },
  { key: 'STRAVA_CLIENT_ID', label: 'Strava client ID', secret: false },
  { key: 'STRAVA_CLIENT_SECRET', label: 'Strava client secret', secret: true },
  { key: 'C2_CLIENT_ID', label: 'Concept2 Logbook client ID', secret: false },
  { key: 'C2_CLIENT_SECRET', label: 'Concept2 Logbook client secret', secret: true },
  { key: 'C2_SERVER', label: 'Concept2 Logbook server (https://log-dev.concept2.com until Concept2 approves your app)', secret: false },
  { key: 'ANTHROPIC_API_KEY', label: 'Anthropic API key (weekly review, food photos)', secret: true },
  { key: 'SRIDU_URL', label: 'Sridu address (darts app on your home network, e.g. http://192.168.0.231:8090)', secret: false },
  { key: 'GOOGLE_MAPS_KEY', label: 'Google Maps key (Photoreal 3D view; restrict it to your site)', secret: false },
  { key: 'USDA_API_KEY', label: 'USDA FoodData Central API key (food search; free from api.data.gov, works without one at a low rate)', secret: true },
  { key: 'OURA_CLIENT_ID', label: 'Oura client ID (lets each person link their Oura ring)', secret: false },
  { key: 'OURA_CLIENT_SECRET', label: 'Oura client secret', secret: true },
  { key: 'FITBIT_CLIENT_ID', label: 'Fitbit client ID (lets each person link Fitbit)', secret: false },
  { key: 'FITBIT_CLIENT_SECRET', label: 'Fitbit client secret', secret: true },
  { key: 'POLAR_CLIENT_ID', label: 'Polar AccessLink client ID (lets each person link Polar)', secret: false },
  { key: 'POLAR_CLIENT_SECRET', label: 'Polar AccessLink client secret', secret: true },
];
const CONFIG_FILE = `${process.env.DATA_DIR ?? '/data'}/config.json`;
const ENV_AT_START = Object.fromEntries(CONFIG.map(({ key }) => [key, process.env[key] ?? '']));
const appConfig = await readFile(CONFIG_FILE, 'utf8').then(JSON.parse, () => ({}));
for (const { key } of CONFIG) if (typeof appConfig[key] === 'string' && appConfig[key] !== '') process.env[key] = appConfig[key];

const {
  PORT = '3000', DATA_DIR = '/data', PUBLIC_URL = 'http://localhost:5173',
  STRAVA_CLIENT_ID = '', STRAVA_CLIENT_SECRET = '', WITHINGS_CLIENT_ID = '', WITHINGS_CLIENT_SECRET = '', APP_KEY = '', HASS_URL = '', HASS_TOKEN = '', GARMIN_EMAIL = '', GARMIN_PASSWORD = '',
} = process.env;
const hass = makeHass({ url: HASS_URL, token: HASS_TOKEN });
const sridu = makeSridu({ url: process.env.SRIDU_URL });
const withings = { clientId: WITHINGS_CLIENT_ID, clientSecret: WITHINGS_CLIENT_SECRET, redirectUri: `${PUBLIC_URL}/api/withings/callback` };
const strava = { clientId: STRAVA_CLIENT_ID, clientSecret: STRAVA_CLIENT_SECRET };
const concept2 = { server: (process.env.C2_SERVER || 'https://log.concept2.com').replace(/\/+$/, ''), clientId: process.env.C2_CLIENT_ID ?? '', clientSecret: process.env.C2_CLIENT_SECRET ?? '' };
const C2_TOKENS = () => `${udir()}/concept2.json`;

// ---------- Accounts: each person's data lives in data/users/<id>/ ----------
const auth = makeAuth(DATA_DIR, PUBLIC_URL.startsWith('https://'));
/** The current person's data folder. Before the first account exists, the data folder itself. */
const udir = () => { const st = als.getStore(); return st?.uid ? `${DATA_DIR}/users/${st.uid}` : DATA_DIR; };
const cur = () => als.getStore()?.user ?? null;
const garmins = new Map();
async function garminFor() {
  const u = cur(), id = u?.id ?? 'owner';
  if (!garmins.has(id)) {
    const own = await readFile(`${udir()}/garmin.json`, 'utf8').then(JSON.parse, () => null);
    // The admin can also use the Garmin details from Settings > Connections / .env.
    const creds = own ?? (!u || u.role === 'admin' ? { email: process.env.GARMIN_EMAIL, password: process.env.GARMIN_PASSWORD } : {});
    garmins.set(id, makeGarmin({ email: creds.email, password: creds.password, dataDir: udir() }));
  }
  return garmins.get(id);
}
/** This person's official Garmin API key: their own, or for the admin the one from Settings > Connections / .env. */
const GARMIN_KEY = () => `${udir()}/garmin_key.json`;
const garminApis = new Map();
async function garminKey() {
  const u = cur(), own = await readFile(GARMIN_KEY(), 'utf8').then((t) => JSON.parse(t).key, () => null);
  if (own) return { key: own, from: 'own' };
  const shared = !u || u.role === 'admin' ? process.env.GARMIN_PERSONAL_API_KEY : '';
  return shared ? { key: shared, from: 'server' } : null;
}
async function garminApi() {
  const id = cur()?.id ?? 'owner', k = await garminKey();
  if (!k) return null;
  if (garminApis.get(id)?.key !== k.key) garminApis.set(id, { key: k.key, api: makeGarminApi({ key: k.key }) });
  return garminApis.get(id).api;
}
/** Where Garmin data is read from: the official API with a key, otherwise the Garmin sign-in. */
const garminReader = async () => (await garminApi()) ?? garminFor();
const TOKENS = () => `${udir()}/strava.json`;
const pendingStates = new Map(); // OAuth state -> { exp, uid }
const WORKOUTS = () => `${udir()}/workouts.json`;
const lives = new Map(); // latest live snapshot from a ride or run, per person
const BODY = () => `${udir()}/body.json`;
const loadJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return []; } };
const streamFile = (start) => `${String(start).replace(/[^0-9TZ]/g, '')}.json`;
const streamPath = (start) => `${udir()}/streams/${streamFile(start)}`;
const loadWorkouts = async () => { try { return JSON.parse(await readFile(WORKOUTS(), 'utf8')); } catch { return []; } };

const loadTokens = async () => { try { return JSON.parse(await readFile(TOKENS(), 'utf8')); } catch { return null; } };
const saveTokens = async (t) => {
  await mkdir(udir(), { recursive: true });
  try { await writeFile(TOKENS(), JSON.stringify(t), { mode: 0o600 }); }
  catch (e) { throw new Error(e.code === 'EACCES' ? `Can't write ${DATA_DIR}: run "chown 1000:1000 data" in /opt/fitness-app on the server` : e.message); }
};

/** Every action that touches Strava needs the app key, because the site itself is public. */
function keyOk(supplied) {
  if (!APP_KEY) return false;
  const a = Buffer.from(String(supplied ?? '')), b = Buffer.from(APP_KEY);
  return a.length === b.length && timingSafeEqual(a, b);
}


// ---------- Small JSON documents in the data folder ----------
const docPath = (name) => `${udir()}/${name}.json`;
async function loadDoc(name, fallback) { try { return JSON.parse(await readFile(docPath(name), 'utf8')); } catch { return fallback; } }
async function saveDoc(name, value) { await mkdir(udir(), { recursive: true }); await writeFile(docPath(name), JSON.stringify(value)); }
const jsonBody = async (req, limit = 65536) => JSON.parse((await readBody(req, limit)).toString() || '{}');

/** Everything the coach features need, from the data folder and Home Assistant (cached for 5 minutes). */
const ctxCaches = new Map();
/** May this person see the Home Assistant health sensors? (They belong to whoever set HA up.) */
const hassAllowed = () => { const u = cur(); return hass.configured && (!u || u.role === 'admin' || u.useHass); };
async function gather() {
  const ck = cur()?.id ?? 'owner', ctxCache = ctxCaches.get(ck) ?? { at: 0, data: null };
  if (ctxCache.data && Date.now() - ctxCache.at < 5 * 60_000) return ctxCache.data;
  const [workouts, body, mood, food, goals, profile] = await Promise.all([loadWorkouts(), loadJson(BODY()), loadDoc('mood', []), loadDoc('food', []), loadDoc('goals', []), loadDoc('profile', {})]);
  let sensors = {}, more = {}, hist = {};
  try {
    const all = await healthSensors();
    sensors = pickSensors(all); more = pickScoreSensors(all);
    const ids = [...new Set([...Object.values(sensors), ...Object.values(more)].map((x) => x.id))];
    hist = await healthHistory(ids, 45);
  } catch (e) { console.error('Health data:', e.message); }
  const series = (k) => (sensors[k] ? hist[sensors[k].id] ?? [] : undefined);
  const weights = [...body.map((w) => [Date.parse(w.time), w.weightKg]), ...(series('weight') ?? [])].filter(([t, v]) => Number.isFinite(t) && v > 20).sort((a, b) => a[0] - b[0]);
  const data = {
    workouts, mood, food, goals, profile, weights,
    rhr: series('rhr'), hrv: series('hrv'), sleep: series('sleep'), sleepUnit: sensors.sleep?.unit, steps: series('steps'),
    sleepScore: sensors.sleepScore ? Number(sensors.sleepScore.state) : undefined, kcalIn: series('kcalIn'),
    extra: { ...Object.fromEntries(Object.entries(more).map(([k, s]) => [k, hist[s.id] ?? []])), units: Object.fromEntries(Object.entries(more).map(([k, s]) => [k, s.unit])) },
  };
  ctxCaches.set(ck, { at: Date.now(), data });
  return data;
}
const invalidate = () => { ctxCaches.delete(cur()?.id ?? 'owner'); };

// ---------- Each person's own devices (Garmin, Withings, Apple Health via Pulse); see devices.mjs ----------
const METRICS = () => `${udir()}/metrics.json`;
const loadMetrics = async () => { try { return { ...emptyStore(), ...JSON.parse(await readFile(METRICS(), 'utf8')) }; } catch { return emptyStore(); } };
const saveMetrics = async (m) => { await mkdir(udir(), { recursive: true }); await writeFile(METRICS(), JSON.stringify(m)); invalidate(); };
const WITHINGS_TOKENS = () => `${udir()}/withings.json`;
const loadWithings = async () => { try { return JSON.parse(await readFile(WITHINGS_TOKENS(), 'utf8')); } catch { return null; } };
const saveWithings = async (t) => { await mkdir(udir(), { recursive: true }); await writeFile(WITHINGS_TOKENS(), JSON.stringify(t), { mode: 0o600 }); };
const hasOwnGarmin = () => readFile(`${udir()}/garmin.json`, 'utf8').then(() => true, () => false);

/** Health sensors for this person: their own synced devices first, then Home Assistant's if they may see it. */
async function healthSensors() {
  const own = ownSensors(await loadMetrics());
  let fromHass = [];
  if (hassAllowed()) { try { fromHass = await hass.states(); } catch (e) { if (!own.length) throw e; console.error('Home Assistant:', e.message); } }
  return mergeSensors(own, fromHass);
}
async function healthHistory(ids, days) {
  const store = await loadMetrics();
  const out = ownHistory(store, ids.filter((id) => store.series[id]), days);
  const rest = ids.filter((id) => !store.series[id]);
  if (rest.length && hassAllowed()) {
    // Home Assistant history is read 12 sensors at a time.
    for (let i = 0; i < rest.length; i += 12) { try { Object.assign(out, await hass.history(rest.slice(i, i + 12), days)); } catch (e) { console.error('Home Assistant:', e.message); } }
  }
  return out;
}
/** Is there any health data for this person (own devices or Home Assistant)? */
const hasHealth = async () => hassAllowed() || Object.keys((await loadMetrics()).series).length > 0;

const SYNC_ERR = (e) => String(e?.message ?? e).slice(0, 200);
/** Pull new data from this person's linked Garmin and Withings accounts. */
async function syncDevices({ only } = {}) {
  const store = await loadMetrics();
  const now = Date.now(), result = {};
  store.sync ??= {};
  if ((!only || only === 'garmin') && store.sync.garmin?.enabled) {
    const g = store.sync.garmin;
    try {
      const official = await garminApi(), garmin = official ?? await garminFor(), via = official ? 'key' : 'signin';
      // First time: the last 14 days, or 90 with the official API (it sends weeks at once, and these readings replace
      // Home Assistant's longer history). After that: from two days before the last sync (late sleep / HRV).
      const first = official ? 90 : 14, seen = g.at && !(official && g.via !== 'key');
      const from = seen ? Math.max(Date.parse(g.at) - 2 * 86400_000, now - first * 86400_000) : now - (first - 1) * 86400_000;
      let n = 0;
      for (const [date, day] of await garmin.days(datesBetween(from, now))) n += mergeAll(store, parseGarminDay(date, day), now);
      store.sync.garmin = { ...g, at: new Date(now).toISOString(), error: null, points: n, via };
    } catch (e) { store.sync.garmin = { ...g, error: SYNC_ERR(e), triedAt: new Date(now).toISOString() }; }
    result.garmin = store.sync.garmin;
  }
  const wt = (!only || only === 'withings') && withings.clientId ? await loadWithings() : null;
  if (wt) {
    const w = store.sync.withings ?? {};
    try {
      const fresh = await withingsFresh(fetch, wt, withings, now);
      if (fresh !== wt) await saveWithings(fresh);
      const since = w.at ? Date.parse(w.at) - 2 * 86400_000 : now - 90 * 86400_000;
      const n = mergeAll(store, await withingsPull(fetch, fresh.accessToken, since, now), now);
      store.sync.withings = { at: new Date(now).toISOString(), error: null, points: n };
    } catch (e) { store.sync.withings = { ...w, error: SYNC_ERR(e), triedAt: new Date(now).toISOString() }; }
    result.withings = store.sync.withings;
  }
  await saveMetrics(store);
  return result;
}

/** Apply adaptive goal changes (once a week) and attach this week's progress. */
async function goalsWithProgress(ctx) {
  let changed = false;
  const goals = ctx.goals.map((g) => { const n = adaptGoal(g, ctx); if (n !== g) changed = true; return n; });
  if (changed) { await saveDoc('goals', goals); ctx.goals = goals; }
  return goals.map((g) => ({ ...g, ...GOAL_TYPES[g.type], progress: goalProgress(g, ctx) }));
}

// ---------- Alerts to the phone through Home Assistant ----------
async function runAlerts(force = false) {
  const profile = await loadDoc('profile', {});
  if (!hassAllowed() || !profile.notifyService || (!force && profile.alertsOn === false)) return [];
  const ctx = await gather();
  const state = await loadDoc('alerts-state', { sent: {}, log: [] });
  const due = dueAlerts({ ...ctx, profile, goalCtx: ctx, sent: state.sent });
  for (const a of due) {
    try {
      await hass.notify(profile.notifyService, a.title, a.message);
      state.sent[a.id] = a.key;
      state.log = [{ at: new Date().toISOString(), id: a.id, title: a.title, message: a.message }, ...state.log].slice(0, 50);
    } catch (e) { console.error('Notify failed:', e.message); }
  }
  if (due.length) await saveDoc('alerts-state', state);
  return due;
}
/** Run something for every account (or the single owner before accounts exist). */
async function forEveryone(fn) {
  const users = await auth.loadUsers();
  if (!users.length) return fn();
  for (const u of users) await als.run({ uid: u.id, user: u }, fn).catch((e) => console.error(`${u.email}:`, e.message));
}

// ---------- My week: morning recovery check and the Monday report ----------
async function adaptNow({ force = false } = {}) {
  const plan = await loadDoc('weekplan', null);
  if (!plan?.cache) return { plan, applied: null, recovery: null };
  const ctx = (await hasHealth()) ? await gather() : null;
  let recovery = ctx ? dailyScores(ctx).recovery : null;
  // Early signs of illness: treat it as a low-recovery day so the hard session is swapped out.
  if (ctx && recovery && illnessCheck(ctx).level === 'warning') recovery = { ...recovery, score: Math.min(recovery.score ?? 30, 30), illness: true };
  const done = (await loadDoc('plans', {})).week ?? [];
  const out = adaptPlan(plan, { recovery, done, force });
  if (out.plan !== plan) await saveDoc('weekplan', out.plan);
  return { ...out, recovery };
}
async function reportFor(current = false) {
  const [plan, plans, workouts, profile] = await Promise.all([loadDoc('weekplan', null), loadDoc('plans', {}), loadWorkouts(), loadDoc('profile', {})]);
  let history = [];
  if (await hasHealth()) { try { history = dailyScores(await gather()).history; } catch { /* no health data */ } }
  return weeklyReport({ plan, done: plans.week ?? [], workouts, profile, history, from: reportWeek(Date.now(), current) });
}
async function runPlanJobs() {
  const profile = await loadDoc('profile', {});
  const h = new Date().getHours(), dow = (new Date().getDay() + 6) % 7;
  const canNotify = hassAllowed() && profile.notifyService && profile.alertsOn !== false;
  const state = await loadDoc('alerts-state', { sent: {}, log: [] });
  const tell = async (id, title, message, key) => {
    if (!canNotify || profile.alerts?.[id] === false || state.sent[id] === key) return;
    try {
      await hass.notify(profile.notifyService, title, message);
      state.sent[id] = key;
      state.log = [{ at: new Date().toISOString(), id, title, message }, ...state.log].slice(0, 50);
      await saveDoc('alerts-state', state);
    } catch (e) { console.error('Notify failed:', e.message); }
  };
  // Morning: once last night's sleep has synced, check today's session against recovery.
  if (h >= 6 && h < 11) {
    const plan = await loadDoc('weekplan', null);
    const today = dayKey(Date.now());
    if (plan?.cache && plan.adaptedOn !== today && (await hasHealth())) {
      const ctx = await gather();
      const rec = dailyScores(ctx).recovery;
      // Wait for sleep data unless it's getting late in the morning.
      if (rec.parts?.some((p) => p.key === 'sleep') || h >= 9) {
        const { applied } = await adaptNow();
        if (applied) await tell('planAdapt', "Today's session changed", `${applied.message} Open My week to undo.`, applied.date);
      }
    }
  }
  // Monday morning: last week's report.
  if (dow === 0 && h >= 8) {
    const r = await reportFor(false);
    await saveDoc('weekreport', r);
    if (r.plan.planned || r.training.sessions) await tell('weeklyReport', r.headline, r.lines.slice(0, 4).join(' '), `r${r.week}`);
  }
}

setInterval(() => { forEveryone(() => runAlerts()).catch((e) => console.error('Alerts:', e.message)); forEveryone(() => runPlanJobs()).catch((e) => console.error('Plan jobs:', e.message)); }, 15 * 60_000);
setTimeout(() => { forEveryone(() => runAlerts()).catch(() => {}); forEveryone(() => runPlanJobs()).catch(() => {}); }, 30_000);
// Each person's own Garmin and Withings: every 2 hours, and shortly after start.
setInterval(() => forEveryone(() => syncDevices()).catch((e) => console.error('Device sync:', e.message)), 2 * 3600_000);
setTimeout(() => forEveryone(() => syncDevices()).catch(() => {}), 60_000);

const n0 = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const cleanLog = (l) => ({ at: String(l.at ?? new Date().toISOString()).slice(0, 40), planId: String(l.planId ?? '').slice(0, 40), planName: String(l.planName ?? '').slice(0, 60), day: String(l.day ?? '').slice(0, 40), minutes: Number(l.minutes) || 0, note: l.note ? String(l.note).slice(0, 1000) : undefined,
  ...(['web', 'watch', 'phone', 'strong', 'hevy'].includes(l.source) ? { source: l.source } : {}), ...(l.gym ? { gym: String(l.gym).slice(0, 60) } : {}), ...(n0(l.avgHr) ? { avgHr: Math.round(n0(l.avgHr)) } : {}),
  exercises: (l.exercises ?? []).slice(0, 30).map((e) => ({ name: String(e.name ?? '').slice(0, 60), target: String(e.target ?? '').slice(0, 12), ...(e.swappedFrom ? { swappedFrom: String(e.swappedFrom).slice(0, 60) } : {}),
    sets: (e.sets ?? []).slice(0, 30).map((x) => ({ reps: n0(x.reps), kg: n0(x.kg), done: !!x.done, ...(x.missed ? { missed: true } : {}), ...(x.warmup ? { warmup: true } : {}), ...(n0(x.rpe) ? { rpe: Math.min(10, Math.max(1, n0(x.rpe))) } : {}), ...(n0(x.hr) ? { hr: Math.round(n0(x.hr)) } : {}) })) })) });
/** Merge strength sessions (Strong/Hevy CSV, Hevy sync) into PT logs and History; same start time = same session. */
async function importStrength(logs) {
  const pt = { plan: null, planFrom: null, logs: [], notes: [], gyms: [], ...(await loadDoc('pt', {})) };
  const incoming = logs.slice(0, 5000).map(cleanLog).filter((l) => Number.isFinite(Date.parse(l.at)) && l.exercises.length);
  const have = new Set(pt.logs.map((l) => l.at));
  const fresh = incoming.filter((l) => !have.has(l.at));
  pt.logs = [...pt.logs, ...fresh].sort((a, c) => a.at.localeCompare(c.at)).slice(-3000);
  await saveDoc('pt', pt);
  const list = await loadWorkouts(); const starts = new Set(list.map((w) => w.start));
  const add = fresh.filter((l) => !starts.has(l.at)).map((l) => {
    const sets = l.exercises.flatMap((e) => e.sets).filter((x) => !x.warmup && !x.missed);
    return { kind: 'strength', name: `${l.day} (${l.source === 'hevy' ? 'Hevy' : 'Strong'})`, start: l.at, durationS: (l.minutes || 0) * 60, distanceM: 0, avgSpeedKmh: 0, source: 'file',
      reps: sets.reduce((a, x) => a + (x.reps ?? 0), 0), volumeKg: Math.round(sets.reduce((a, x) => a + (x.kg ?? 0) * (x.reps ?? 0), 0)) || undefined };
  });
  if (add.length) { await mkdir(udir(), { recursive: true }); await writeFile(WORKOUTS(), JSON.stringify([...add, ...list].sort((a, c) => String(c.start).localeCompare(String(a.start))).slice(0, 5000))); }
  invalidate();
  return { added: fresh.length, pt };
}

const EXPORTABLE = { workouts: () => loadWorkouts(), body: () => loadJson(BODY()), mood: () => loadDoc('mood', []), food: () => loadDoc('food', []), goals: () => loadDoc('goals', []), habits: () => loadDoc('habit', []),
  medicines: async () => (await loadDoc('meds', { log: [] })).log ?? [], fasts: async () => (await loadDoc('fasting', { history: [] })).history ?? [], meals: () => loadDoc('meals', []),
  cycle: async () => Object.entries((await loadDoc('cycle', { days: {} })).days ?? {}).map(([day, v]) => ({ day, flow: v.flow ?? '', symptoms: (v.symptoms ?? []).join('; '), note: v.note ?? '' })) };

const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const redirect = (res, to) => { res.writeHead(302, { Location: to }); res.end(); };

async function readBody(req, limit = 20 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw new Error('File too large'); chunks.push(c); }
  return Buffer.concat(chunks);
}

// ---------- Sign-in and account management ----------
const NOT_MOVED = new Set(['config.json', 'users.json', 'sessions.json', 'users', 'routes']);
/** First account: move the single-user data into the new admin's folder. */
async function migrateInto(uid) {
  const dest = `${DATA_DIR}/users/${uid}`;
  await mkdir(dest, { recursive: true });
  for (const name of await readdir(DATA_DIR).catch(() => [])) {
    if (NOT_MOVED.has(name) || name.startsWith('.')) continue;
    await rename(`${DATA_DIR}/${name}`, `${dest}/${name}`).catch(async () => { await cp(`${DATA_DIR}/${name}`, `${dest}/${name}`, { recursive: true }); await rm(`${DATA_DIR}/${name}`, { recursive: true, force: true }); });
  }
}
const clientIp = (req) => String(req.headers['cf-connecting-ip'] ?? req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();

async function authRoutes(req, res, url, who, isAdmin) {
  const p = url.pathname;
  const users = await auth.loadUsers();
  const me = who?.user ?? null;
  if (p === '/api/auth/me') return send(res, 200, { user: auth.publicUser(me), setupNeeded: users.length === 0, keyConfigured: !!APP_KEY });
  if (p === '/api/auth/setup' && req.method === 'POST') {
    if (users.length) return send(res, 409, { error: 'Accounts are already set up. Sign in instead.' });
    if (!APP_KEY) return send(res, 400, { error: 'Set APP_KEY in the server .env first, then use it here to prove you own the server.' });
    const b = await jsonBody(req);
    if (tooMany(clientIp(req))) return send(res, 429, { error: 'Too many attempts. Wait 15 minutes.' });
    if (!keyOk(b.appKey)) return send(res, 401, { error: 'That app key is wrong' });
    const u = await auth.create({ email: b.email, name: b.name, password: b.password, role: 'admin', useHass: true });
    await migrateInto(u.id);
    await auth.startSession(res, u.id);
    return send(res, 200, { user: auth.publicUser(u) });
  }
  if (p === '/api/auth/login' && req.method === 'POST') {
    if (tooMany(clientIp(req))) return send(res, 429, { error: 'Too many attempts. Wait 15 minutes.' });
    const b = await jsonBody(req);
    const u = await auth.findByEmail(b.email);
    if (!u || !(await checkPassword(String(b.password ?? ''), u.pw))) return send(res, 401, { error: 'Wrong email or password' });
    // Two-step sign-in: the password was right, now ask for the code (see extras.mjs /api/auth/login/2fa).
    if (u.totp?.enabled) return send(res, 200, { need2fa: true, ticket: extras.tickets.put(u.id) });
    await auth.startSession(res, u.id);
    return send(res, 200, { user: auth.publicUser(u) });
  }
  if (p === '/api/auth/logout' && req.method === 'POST') { await auth.endSession(req, res); return send(res, 200, { ok: true }); }
  if (!me) return send(res, 401, { error: 'Please sign in' });
  if (p === '/api/auth/password' && req.method === 'POST') {
    const b = await jsonBody(req);
    if (!(await checkPassword(String(b.current ?? ''), me.pw))) return send(res, 401, { error: 'Your current password is wrong' });
    await auth.update(me.id, { password: b.next });
    await auth.startSession(res, me.id);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/auth/profile' && req.method === 'PATCH') {
    const b = await jsonBody(req);
    return send(res, 200, { user: auth.publicUser(await auth.update(me.id, { name: b.name })) });
  }
  // ---- /api/users: admins manage everyone; coaches see their clients ----
  if (p === '/api/users' && req.method === 'GET') {
    if (isAdmin) return send(res, 200, { users: users.map(auth.publicUser) });
    if (me.role === 'coach') return send(res, 200, { users: users.filter((u) => u.coachId === me.id || u.id === me.id).map(auth.publicUser) });
    return send(res, 403, { error: 'Only an admin can manage accounts' });
  }
  if (!isAdmin) return send(res, 403, { error: 'Only an admin can manage accounts' });
  if (p === '/api/users' && req.method === 'POST') {
    const b = await jsonBody(req);
    return send(res, 200, { user: auth.publicUser(await auth.create(b)) });
  }
  const m = p.match(/^\/api\/users\/([\w-]+)$/);
  if (m && req.method === 'PATCH') {
    const b = await jsonBody(req);
    const patch = {};
    for (const k of ['name', 'email', 'role', 'useHass', 'coachId', 'password']) if (b[k] !== undefined) patch[k] = b[k];
    // Someone lost their phone: an admin can turn off their two-step sign-in and passkeys.
    if (b.resetSecurity) await auth.setSecurity(m[1], { totp: null, totpPending: null, recovery: null, passkeys: null });
    return send(res, 200, { user: auth.publicUser(await auth.update(m[1], patch)) });
  }
  if (m && req.method === 'DELETE') {
    if (m[1] === me.id) return send(res, 400, { error: 'You can’t delete your own account here' });
    await auth.remove(m[1]);
    // Keep their data folder in case of a mistake, but move it aside.
    await rename(`${DATA_DIR}/users/${m[1]}`, `${DATA_DIR}/users/deleted-${m[1]}-${Date.now()}`).catch(() => {});
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'Not found' });
}

const addWeighIn = async (w) => {
  const list = await loadJson(BODY());
  await mkdir(udir(), { recursive: true });
  await writeFile(BODY(), JSON.stringify([w, ...list.filter((x) => x.time !== w.time)].slice(0, 5000))); invalidate();
};
const extras = makeExtras({
  loadDoc, saveDoc, udir, cur, auth, als, send, redirect, jsonBody, DATA_DIR, PUBLIC_URL, invalidate, pendingStates,
  loadMetrics, saveMetrics, mergeAll, importStrength, gather, loadWorkouts, healthSensors, healthHistory, addWeighIn,
  canNotify: (profile) => hassAllowed() && !!profile.notifyService && profile.alertsOn !== false,
  notify: (service, title, message) => hass.notify(service, title, message),
  aiConfigured, recipeEstimate, translateStrings, tooMany, clientIp, checkPassword,
});
const game = makeGame({ auth, als, loadDoc, saveDoc, jsonBody, send });
// Medicine reminders and "fast complete" every 5 minutes; other wearables with the Garmin/Withings sync.
setInterval(() => forEveryone(() => extras.runReminders()).catch((e) => console.error('Reminders:', e.message)), 5 * 60_000);
setInterval(() => forEveryone(() => extras.syncWearables()).catch((e) => console.error('Wearable sync:', e.message)), 2 * 3600_000);
setTimeout(() => forEveryone(() => extras.syncWearables()).catch(() => {}), 90_000);

const server = http.createServer(async (req, res) => {
  // Who is asking: a signed-in person (cookie), or the app key (counts as the first admin).
  let user = await auth.userFrom(req).catch(() => null);
  const users = await auth.loadUsers();
  // Keys arrive as X-App-Key (web app, Pulse), "Authorization: Bearer" or in the Claude connection's URL (/api/mcp/<key>).
  const bearer = String(req.headers.authorization ?? '').match(/^Bearer\s+(\S+)$/i)?.[1];
  const inPath = String(req.url ?? '').match(/^\/api\/mcp\/([\w-]+)/)?.[1];
  const key = req.headers['x-app-key'] || bearer || inPath;
  const keyUser = !user && keyOk(key);
  if (keyUser) user = users.find((u) => u.role === 'admin') ?? null;
  // A personal phone key (Settings > Your devices) acts as that one person, e.g. from the Pulse app.
  if (!user && !keyUser) user = await auth.userFromDeviceKey(key).catch(() => null);
  let store = user ? { uid: user.id, user } : keyUser && !users.length ? { uid: null, user: null, owner: true } : null;
  // Family sharing: look at (or log to) someone else's data that they shared with you.
  if (store?.user && req.headers['x-view-as'] && req.headers['x-view-as'] !== store.user.id) {
    try { store = await als.run(store, () => extras.viewAs(req, new URL(req.url, PUBLIC_URL), store)); }
    catch (e) { return send(res, e.status ?? 403, { error: e.message }); }
  }
  return als.run(store ?? {}, () => handle(req, res, store));
});

async function handle(req, res, who) {
  const url = new URL(req.url, PUBLIC_URL);
  const authed = !!who; // signed in, or the app key
  const isAdmin = !!who && !who.viewer && (who.owner || who.user?.role === 'admin');
  try {
    if (await extras.handle(req, res, url, who, isAdmin)) return;
    if (await game.handle(req, res, url, who)) return;
    if (url.pathname.startsWith('/api/auth/') || url.pathname.startsWith('/api/users')) return await authRoutes(req, res, url, who, isAdmin);
    if (url.pathname === '/api/health') return send(res, 200, { ok: true });

    // Built-in real-world routes (public: they contain nothing private).
    const routeMatch = url.pathname.match(/^\/api\/routes\/([a-z0-9-]+)$/);
    if (routeMatch && req.method === 'GET') {
      const route = ROUTES.find((r) => r.id === routeMatch[1]);
      if (!route) return send(res, 404, { error: 'Unknown route' });
      return send(res, 200, await loadRoute(route, { dataDir: DATA_DIR }));
    }

    // Live workout numbers and finished workouts from the Bike and Treadmill screens (private).
    if (url.pathname.startsWith('/api/activity/')) {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      if (url.pathname === '/api/activity/live') {
        const lk = cur()?.id ?? 'owner';
        if (req.method === 'POST') { lives.set(lk, { ...JSON.parse((await readBody(req, 4096)).toString() || '{}'), at: Date.now() }); return send(res, 200, { ok: true }); }
        const live = lives.get(lk);
        return send(res, 200, { live: live && Date.now() - live.at < 15000 && live.state !== 'idle' ? live : null });
      }
      if (url.pathname === '/api/activity/workouts') {
        const list = await loadWorkouts();
        if (req.method === 'POST') {
          const w = JSON.parse((await readBody(req, 32768)).toString());
          if (!w?.start || !['bike', 'run', 'row', 'strength'].includes(w.kind)) return send(res, 400, { error: 'Bad workout' });
          const next = [w, ...list.filter((x) => x.start !== w.start)].slice(0, 5000);
          await mkdir(udir(), { recursive: true });
          await writeFile(WORKOUTS(), JSON.stringify(next)); invalidate();
          return send(res, 200, { ok: true });
        }
        if (req.method === 'DELETE') {
          const start = url.searchParams.get('start') ?? '';
          await writeFile(WORKOUTS(), JSON.stringify(list.filter((x) => x.start !== start)));
          await rm(streamPath(start), { force: true }); invalidate();
          return send(res, 200, { ok: true });
        }
        const have = new Set(await readdir(`${udir()}/streams`).catch(() => []));
        const out = list.slice(0, url.searchParams.get('all') ? 1000 : 100).map((w) => ({ ...w, hasStream: have.has(streamFile(w.start)) }));
        return send(res, 200, { workouts: out });
      }
      if (url.pathname === '/api/activity/stream') {
        const start = url.searchParams.get('start') ?? '';
        if (!/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(start)) return send(res, 400, { error: 'Bad start time' });
        if (req.method === 'POST') {
          const body = (await readBody(req, 8 * 1024 * 1024)).toString();
          const st = JSON.parse(body);
          if (!Array.isArray(st?.t)) return send(res, 400, { error: 'Bad stream' });
          await mkdir(`${udir()}/streams`, { recursive: true });
          await writeFile(streamPath(start), body);
          return send(res, 200, { ok: true });
        }
        try { return send(res, 200, JSON.parse(await readFile(streamPath(start), 'utf8'))); }
        catch { return send(res, 404, { error: 'No detailed data saved for this session' }); }
      }
      return send(res, 404, { error: 'Not found' });
    }


    // Darts matches from Sridu on the home network. Admin only: the file holds everyone who has played there.
    if (url.pathname === '/api/darts/sridu' && req.method === 'GET') {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      if (!isAdmin || !sridu.configured) return send(res, 200, { configured: false });
      const base = { configured: true, openUrl: sridu.openUrl };
      try { return send(res, 200, { ...base, ...(await sridu.summary()) }); }
      catch (e) { return send(res, 200, { ...base, error: e.message }); }
    }

    // ---------- Virtual doctor: blood tests, medical history, health report, chat (private, per person) ----------
    if (url.pathname.startsWith('/api/doctor')) {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      const p = url.pathname;
      const needAi = () => (aiConfigured() ? null : send(res, 409, { error: 'The virtual doctor needs ANTHROPIC_API_KEY (Settings > Connections). You can still type results in and keep your history.' }));
      const ctxFor = async () => {
        let ctx = {};
        try { ctx = await gather(); } catch (e) { console.error('Doctor context:', e.message); }
        // Medicines tracked on the Medicines page are added to what the person typed on the Doctor page.
        const medical = await loadDoc('medical', {}), tracked = medsSummary((await loadDoc('meds', { items: [] })).items ?? []);
        if (tracked) medical.medications = [medical.medications, `Tracked in the app: ${tracked}`].filter(Boolean).join('\n');
        return healthContext({ ctx, medical, reports: await loadDoc('labs', []) });
      };
      if (p === '/api/doctor' && req.method === 'GET') {
        const [reports, medical, report, chat] = await Promise.all([loadDoc('labs', []), loadDoc('medical', {}), loadDoc('doctor-report', null), loadDoc('doctor-chat', [])]);
        reports.sort((a, b) => b.takenOn.localeCompare(a.takenOn));
        return send(res, 200, { reports, trends: markerTrends(reports), medical, report, chat: chat.slice(-60), aiConfigured: aiConfigured() });
      }
      if (p === '/api/doctor/labs/read' && req.method === 'POST') {
        if (needAi()) return;
        const b = await jsonBody(req, 40 * 1024 * 1024);
        const files = (Array.isArray(b.files) ? b.files : []).slice(0, 10);
        if (!files.length || files.some((f) => typeof f.data !== 'string' || !['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(f.mediaType))) return send(res, 400, { error: 'Send a PDF or photos (JPEG, PNG or WebP) of your results' });
        const read = await readLabReport(files);
        return send(res, 200, { ...read, markers: cleanReport(read, 'preview').markers });
      }
      if (p === '/api/doctor/labs' && req.method === 'POST') {
        const b = await jsonBody(req, 2 * 1024 * 1024);
        const report = cleanReport(b, randomUUID());
        if (!report.markers.length) return send(res, 400, { error: 'Add at least one result' });
        const reports = await loadDoc('labs', []);
        reports.push(report);
        await saveDoc('labs', reports);
        return send(res, 200, { report });
      }
      const lm = p.match(/^\/api\/doctor\/labs\/([\w-]+)$/);
      if (lm && (req.method === 'PUT' || req.method === 'DELETE')) {
        const reports = await loadDoc('labs', []);
        const i = reports.findIndex((r) => r.id === lm[1]);
        if (i < 0) return send(res, 404, { error: 'Not found' });
        if (req.method === 'DELETE') reports.splice(i, 1);
        else reports[i] = cleanReport({ ...(await jsonBody(req, 2 * 1024 * 1024)), addedAt: reports[i].addedAt }, reports[i].id);
        await saveDoc('labs', reports);
        return send(res, 200, { ok: true });
      }
      if (p === '/api/doctor/medical' && req.method === 'PUT') {
        const b = await jsonBody(req);
        const keep = Object.fromEntries(['conditions', 'medications', 'supplements', 'allergies', 'family', 'lifestyle', 'goals'].map((k) => [k, String(b[k] ?? '').slice(0, 3000)]));
        await saveDoc('medical', { ...keep, updatedAt: new Date().toISOString() });
        return send(res, 200, { ok: true });
      }
      if (p === '/api/doctor/report' && req.method === 'POST') {
        if (needAi()) return;
        const context = await ctxFor();
        const report = await healthReport(context);
        const saved = { at: new Date().toISOString(), basedOn: { bloodTests: context.bloodTests.length, wearables: Object.values(context.wearables14d).some((v) => v !== undefined) }, report };
        await saveDoc('doctor-report', saved);
        return send(res, 200, saved);
      }
      if (p === '/api/doctor/chat' && req.method === 'POST') {
        const b = await jsonBody(req);
        const text = String(b.text ?? '').trim().slice(0, 4000);
        if (!text) return send(res, 400, { error: 'Type a question' });
        const chat = await loadDoc('doctor-chat', []);
        const now = new Date().toISOString();
        chat.push({ role: 'user', text, at: now });
        const flag = redFlag(text);
        let reply;
        if (flag) reply = { role: 'assistant', text: flag.text, at: now, urgent: true };
        else {
          if (needAi()) return;
          // The last 20 turns are plenty for a conversation; older ones are kept on file but not sent.
          const history = chat.slice(-20).filter((m) => !m.urgent || m.role === 'user').map(({ role, text: t }) => ({ role, text: t }));
          while (history.length && history[0].role !== 'user') history.shift();
          reply = { role: 'assistant', text: await doctorChat({ history, context: await ctxFor() }), at: new Date().toISOString() };
        }
        chat.push(reply);
        await saveDoc('doctor-chat', chat.slice(-400));
        return send(res, 200, { reply });
      }
      if (p === '/api/doctor/chat' && req.method === 'DELETE') { await saveDoc('doctor-chat', []); return send(res, 200, { ok: true }); }
      return send(res, 404, { error: 'Not found' });
    }

    // ---------- Profile, goals, logs, insights, alerts, export (all private) ----------
    const COACH = /^\/api\/(profile|goals|log\/(mood|food|habit)|insights(\/ai)?|food\/(photo|label)|alerts\/(services|test|log)|export|plans|config|weekplan(\/(adapt|report|ai))?|rowing)$/;
    if (COACH.test(url.pathname)) {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      const p = url.pathname;
      if (p === '/api/config') {
        if (!isAdmin) return send(res, 403, { error: 'Only an admin can change connections' });
        if (req.method === 'PUT') {
          const { values } = await jsonBody(req);
          const next = { ...appConfig };
          for (const { key } of CONFIG) {
            if (!(key in (values ?? {}))) continue;
            const v = values[key];
            if (v === null || v === '') delete next[key];       // back to .env
            else if (typeof v === 'string' && v.length < 4000) next[key] = v.trim();
          }
          await mkdir(DATA_DIR, { recursive: true });
          await writeFile(CONFIG_FILE, JSON.stringify(next), { mode: 0o600 });
          send(res, 200, { ok: true, restarting: true });
          // Restart to pick the new values up (Docker restarts the service straight away).
          setTimeout(() => process.exit(0), 300);
          return;
        }
        const mask = (v) => (v ? `••••${v.slice(-4)}` : '');
        return send(res, 200, { items: CONFIG.map(({ key, label, secret }) => {
          const v = process.env[key] ?? '';
          return { key, label, secret, set: Boolean(v), source: appConfig[key] ? 'app' : ENV_AT_START[key] ? 'env' : 'none', value: secret ? mask(v) : v };
        }) });
      }
      if (p === '/api/plans') {
        // Training-plan progress: { [plan]: [sessionId, ...] }
        const plans = await loadDoc('plans', {});
        if (req.method === 'POST') {
          const b = await jsonBody(req);
          if (!/^[a-z0-9-]{1,20}$/.test(b.plan ?? '')) return send(res, 400, { error: 'Bad plan' });
          if (b.reset) plans[b.plan] = [];
          else if (/^[a-z0-9-]{1,30}$/.test(b.id ?? '')) plans[b.plan] = [...new Set([...(plans[b.plan] ?? []), b.id])];
          await saveDoc('plans', plans);
        }
        return send(res, 200, { plans });
      }
      if (p === '/api/rowing') {
        // Rower extras: custom workouts, chosen boat, personal bests (with ghost traces), courses done.
        if (req.method === 'PUT') { const b = await jsonBody(req, 500_000); if (JSON.stringify(b).length > 400_000) return send(res, 400, { error: 'Too big' }); await saveDoc('rowing', b); return send(res, 200, b); }
        return send(res, 200, { rowing: await loadDoc('rowing', null) });
      }
      if (p === '/api/weekplan') {
        if (req.method === 'PUT') { const b = await jsonBody(req); if (JSON.stringify(b).length > 200_000) return send(res, 400, { error: 'Too big' }); await saveDoc('weekplan', b); return send(res, 200, b); }
        return send(res, 200, { plan: await loadDoc('weekplan', null) });
      }
      if (p === '/api/weekplan/adapt' && req.method === 'POST') {
        const b = await jsonBody(req);
        if (b.undo) { const plan = undoAdapt(await loadDoc('weekplan', null)); await saveDoc('weekplan', plan); return send(res, 200, { plan, applied: null }); }
        const { plan, applied, recovery } = await adaptNow({ force: !!b.force });
        return send(res, 200, { plan, applied, recovery: recovery ? { score: recovery.score, parts: recovery.parts } : null, hass: await hasHealth() });
      }
      if (p === '/api/weekplan/report' && req.method === 'GET') return send(res, 200, { report: await reportFor(url.searchParams.get('current') === '1') });
      if (p === '/api/weekplan/ai' && req.method === 'POST') {
        if (!aiConfigured()) return send(res, 409, { error: "I couldn't work that out. Try wording like \"busy Thursday\", \"move my long ride to Sunday\" or \"only 30 minutes on Friday\". (Add ANTHROPIC_API_KEY in Settings > Connections to understand anything you type.)" });
        const b = await jsonBody(req);
        const text = String(b.text ?? '').slice(0, 500), today = /^\d{4}-\d{2}-\d{2}$/.test(b.today ?? '') ? b.today : new Date().toISOString().slice(0, 10);
        const sessions = (Array.isArray(b.sessions) ? b.sessions : []).slice(0, 40);
        if (!text.trim()) return send(res, 400, { error: 'Type what you want to change' });
        return send(res, 200, await planEdit({ text, today, sessions }));
      }
      if (p === '/api/profile') {
        if (req.method === 'PUT') { const b = await jsonBody(req); await saveDoc('profile', b); invalidate(); return send(res, 200, b); }
        return send(res, 200, { profile: await loadDoc('profile', {}), aiConfigured: aiConfigured(), hassConfigured: hass.configured, alertTypes: ALERTS });
      }
      if (p === '/api/goals') {
        if (req.method === 'PUT') {
          const list = (await jsonBody(req)).goals;
          if (!Array.isArray(list) || list.some((g) => !GOAL_TYPES[g.type] || !(Number(g.target) > 0))) return send(res, 400, { error: 'Bad goals' });
          const latest = (await gather()).weights.at(-1)?.[1];
          await saveDoc('goals', list.map((g) => ({ ...g, target: Number(g.target), created: g.created ?? new Date().toISOString(), ...(g.type === 'weight' && g.startKg === undefined && latest ? { startKg: latest } : {}) })));
          invalidate();
        }
        const ctx = await gather();
        return send(res, 200, { goals: await goalsWithProgress(ctx), types: GOAL_TYPES });
      }
      const log = url.pathname.match(/^\/api\/log\/(mood|food|habit)$/);
      if (log) {
        const name = log[1]; const list = await loadDoc(name, []);
        if (req.method === 'POST') {
          const e = await jsonBody(req);
          if (!e.time) e.time = new Date().toISOString();
          if (name === 'mood' && ![e.mood, e.stress, e.energy].every((v) => v === undefined || (v >= 1 && v <= 5))) return send(res, 400, { error: 'Scores are 1 to 5' });
          if (name === 'food' && !(typeof e.name === 'string' && Number(e.kcal) >= 0)) return send(res, 400, { error: 'Food needs a name and calories' });
          if (name === 'habit' && !(['water', 'caffeine', 'alcohol'].includes(e.kind) && Number(e.amount) > 0)) return send(res, 400, { error: 'Habit needs a kind (water, caffeine, alcohol) and an amount' });
          await saveDoc(name, [e, ...list.filter((x) => x.time !== e.time)].slice(0, 20000)); invalidate();
          return send(res, 200, { ok: true });
        }
        if (req.method === 'DELETE') { const t = url.searchParams.get('time'); await saveDoc(name, list.filter((x) => x.time !== t)); invalidate(); return send(res, 200, { ok: true }); }
        const days = Number(url.searchParams.get('days') ?? 30);
        return send(res, 200, { entries: list.filter((x) => Date.parse(x.time) > Date.now() - days * 86400_000) });
      }
      if (p === '/api/insights' && req.method === 'GET') {
        const ctx = await gather();
        const goals = await goalsWithProgress(ctx);
        const latestW = ctx.weights.at(-1)?.[1];
        const ai = await loadDoc('insights-ai', {});
        const week = new Date(weekStart(Date.now())).toISOString();
        const ill = illnessCheck(ctx);
        const rd = readiness(ctx);
        // An illness warning outranks a good readiness score: rest beats a hard session when a bug is brewing.
        if (ill.level === 'warning') rd.suggestion = { level: 'rest', title: 'Rest and recover', text: 'Your body shows early signs of fighting something off. Rest, or at most an easy 20-minute walk.', link: '#/run', workout: 'walk-easy' };
        return send(res, 200, {
          readiness: rd, illness: ill, summary: weekSummary(ctx), goals, scores: dailyScores(ctx),
          calorieTarget: calorieTarget(ctx.profile, latestW, ctx.goals.find((g) => g.type === 'weight')),
          ai: ai.week === week ? ai.review : null, aiAt: ai.week === week ? ai.at : null, aiConfigured: aiConfigured(),
        });
      }
      if (p === '/api/insights/ai' && req.method === 'POST') {
        if (!aiConfigured()) return send(res, 409, { error: 'Add ANTHROPIC_API_KEY to the server .env to turn on AI write-ups.' });
        const ctx = await gather();
        const goals = await goalsWithProgress(ctx);
        const sum = weekSummary(ctx);
        const r = readiness(ctx);
        const review = await weeklyReview({ thisWeek: sum.thisWeek, lastWeek: sum.lastWeek, readiness: { score: r.score, parts: r.parts.map((x) => x.note) }, goals: goals.map((g) => ({ goal: g.label, target: g.target, unit: g.unit, progress: g.progress })) });
        const week = new Date(weekStart(Date.now())).toISOString();
        await saveDoc('insights-ai', { week, at: new Date().toISOString(), review });
        return send(res, 200, { ai: review });
      }
      if (p === '/api/food/photo' && req.method === 'POST') {
        if (!aiConfigured()) return send(res, 409, { error: 'Photo estimates need ANTHROPIC_API_KEY in the server .env. Barcode scanning works without it.' });
        const b = await jsonBody(req, 12 * 1024 * 1024);
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(b.mediaType) || typeof b.image !== 'string') return send(res, 400, { error: 'Send a JPEG, PNG or WebP photo' });
        return send(res, 200, await mealFromPhoto(b.image, b.mediaType, String(b.hint ?? '').slice(0, 300)));
      }
      if (p === '/api/food/label' && req.method === 'POST') {
        if (!aiConfigured()) return send(res, 409, { error: 'Reading labels from a photo needs ANTHROPIC_API_KEY in the server .env. Barcode scanning works without it.' });
        const b = await jsonBody(req, 12 * 1024 * 1024);
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(b.mediaType) || typeof b.image !== 'string') return send(res, 400, { error: 'Send a JPEG, PNG or WebP photo' });
        return send(res, 200, await labelFromPhoto(b.image, b.mediaType));
      }
      if (p === '/api/alerts/services') return send(res, 200, { services: hass.configured ? await hass.phones() : [] });
      if (p === '/api/alerts/test' && req.method === 'POST') {
        const profile = await loadDoc('profile', {});
        if (!profile.notifyService) return send(res, 400, { error: 'Pick your phone in Settings first' });
        const used = await hass.notify(profile.notifyService, 'Fitness app', 'Test notification: alerts are working.');
        if (used !== profile.notifyService) await saveDoc('profile', { ...profile, notifyService: used });
        return send(res, 200, { ok: true, sentTo: used, switched: used !== profile.notifyService });
      }
      if (p === '/api/alerts/log') return send(res, 200, { log: (await loadDoc('alerts-state', { log: [] })).log });
      if (p === '/api/export') {
        const type = url.searchParams.get('type') ?? 'all';
        if (type === 'all') {
          const all = Object.fromEntries(await Promise.all(Object.entries(EXPORTABLE).map(async ([k, f]) => [k, await f()])));
          all.profile = await loadDoc('profile', {}); all.exportedAt = new Date().toISOString();
          res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="fitness-export.json"', 'Cache-Control': 'no-store' });
          return res.end(JSON.stringify(all, null, 1));
        }
        if (!EXPORTABLE[type]) return send(res, 400, { error: 'Unknown export' });
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="fitness-${type}.csv"`, 'Cache-Control': 'no-store' });
        return res.end(toCsv(await EXPORTABLE[type]()));
      }
      return send(res, 404, { error: 'Not found' });
    }

    // Exercise library photos (public-domain Free Exercise DB), fetched once from GitHub and kept.
    const exm = url.pathname.match(/^\/api\/exdb\/img\/([\w\-%]+)\/(\d{1,2}\.jpg)$/);
    if (exm && req.method === 'GET') {
      const id = decodeURIComponent(exm[1]);
      if (!/^[\w-]+$/.test(id)) return send(res, 400, { error: 'Bad name' });
      const file = `${DATA_DIR}/exdb-img/${id}/${exm[2]}`;
      let img = await readFile(file).catch(() => null);
      if (!img) {
        const r = await fetch(`https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/${id}/${exm[2]}`).catch(() => null);
        if (!r?.ok) return send(res, 404, { error: 'No photo' });
        img = Buffer.from(await r.arrayBuffer());
        await mkdir(`${DATA_DIR}/exdb-img/${id}`, { recursive: true }).then(() => writeFile(file, img)).catch(() => {});
      }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=2592000, immutable' });
      return res.end(img);
    }

    // Body goal (lose / gain / hold) and progress photos (private).
    if (url.pathname === '/api/bodygoal') {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      if (req.method === 'PUT') {
        const b = await jsonBody(req);
        const g = { mode: ['lose', 'gain', 'hold'].includes(b.mode) ? b.mode : 'hold', targetKg: Number(b.targetKg) > 20 && Number(b.targetKg) < 400 ? Math.round(Number(b.targetKg) * 10) / 10 : null,
          rangeKg: Math.min(5, Math.max(0.5, Number(b.rangeKg) || 1.5)), ratePerWeek: Math.min(1.5, Math.max(0.1, Number(b.ratePerWeek) || 0.5)), at: new Date().toISOString() };
        await saveDoc('bodygoal', g); return send(res, 200, { goal: g });
      }
      return send(res, 200, { goal: await loadDoc('bodygoal', null) });
    }
    if (url.pathname.startsWith('/api/photos')) {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      const dir = `${udir()}/photos`;
      const list = await loadDoc('photos', []);
      const one = url.pathname.match(/^\/api\/photos\/([\w-]+)$/);
      if (url.pathname === '/api/photos' && req.method === 'GET') return send(res, 200, { photos: list });
      if (url.pathname === '/api/photos' && req.method === 'POST') {
        const b = await jsonBody(req, 12 * 1024 * 1024);
        if (b.mediaType !== 'image/jpeg' || typeof b.image !== 'string') return send(res, 400, { error: 'Send a JPEG photo' });
        const id = randomUUID();
        await mkdir(dir, { recursive: true }); await writeFile(`${dir}/${id}.jpg`, Buffer.from(b.image, 'base64'));
        const at = Number.isFinite(Date.parse(b.at)) ? new Date(b.at).toISOString() : new Date().toISOString();
        const entry = { id, at, pose: ['front', 'side', 'back'].includes(b.pose) ? b.pose : 'front', ...(b.note ? { note: String(b.note).slice(0, 200) } : {}), ...(Number(b.weightKg) > 0 ? { weightKg: Number(b.weightKg) } : {}) };
        const next = [...list, entry].sort((a, c) => a.at.localeCompare(c.at));
        await saveDoc('photos', next); return send(res, 200, { photo: entry, photos: next });
      }
      if (one && req.method === 'GET') {
        if (!list.some((x) => x.id === one[1])) return send(res, 404, { error: 'Not found' });
        const img = await readFile(`${dir}/${one[1]}.jpg`).catch(() => null);
        if (!img) return send(res, 404, { error: 'Not found' });
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' }); return res.end(img);
      }
      if (one && req.method === 'DELETE') {
        await rm(`${dir}/${one[1]}.jpg`, { force: true });
        const next = list.filter((x) => x.id !== one[1]); await saveDoc('photos', next); return send(res, 200, { photos: next });
      }
      return send(res, 404, { error: 'Not found' });
    }

    // Weigh-ins read straight from a Bluetooth body-composition scale (private).
    if (url.pathname === '/api/body') {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      const list = await loadJson(BODY());
      if (req.method === 'POST') {
        const w = JSON.parse((await readBody(req, 8192)).toString());
        if (!w?.time || typeof w.weightKg !== 'number') return send(res, 400, { error: 'Bad weigh-in' });
        const next = [w, ...list.filter((x) => x.time !== w.time)].slice(0, 5000);
        await mkdir(udir(), { recursive: true });
        await writeFile(BODY(), JSON.stringify(next)); invalidate();
        return send(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') {
        const t = url.searchParams.get('time');
        await writeFile(BODY(), JSON.stringify(list.filter((x) => x.time !== t)));
        return send(res, 200, { ok: true });
      }
      return send(res, 200, { weighIns: list });
    }

    // The 2027 dashboard: one DATA object from this person's own data (see server/dashboard.mjs).
    if (url.pathname === '/api/dashboard' || url.pathname === '/api/dashboard/prefs') {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      const defaults = isAdmin ? OWNER_DEFAULTS : GENERIC_DEFAULTS;
      const stored = await loadDoc('dashboard', null);
      const prefs = stored ? cleanPrefs(stored, defaults) : defaults;
      if (url.pathname === '/api/dashboard/prefs') {
        if (req.method === 'PUT') { const next = cleanPrefs(await jsonBody(req), prefs); await saveDoc('dashboard', next); return send(res, 200, { prefs: next }); }
        return send(res, 200, { prefs });
      }
      const ctx = await gather();
      let sensors = [], hist = {}, activities = [];
      try {
        sensors = await healthSensors();
        const picked = pickDashSensors(sensors);
        hist = await healthHistory(DASH_HISTORY.map((k) => picked[k]?.id).filter(Boolean), 90);
        const official = await garminApi();
        if (official) activities = await official.recentActivities().catch((e) => { console.error('Garmin activities:', e.message); return []; });
        if (!activities.length && hassAllowed() && sensors.some((s) => s.id === GARMIN_ACTIVITIES)) activities = (await hass.attributes(GARMIN_ACTIVITIES)).last_activities ?? [];
      } catch (e) { console.error('Dashboard health data:', e.message); }
      const goals = await goalsWithProgress(ctx);
      return send(res, 200, buildDashboard({ sensors, hist, activities, workouts: ctx.workouts, food: ctx.food, goals, profile: ctx.profile, prefs, readiness: readiness(ctx) }));
    }

    // Health data from Home Assistant (private: needs the app key).
    if (url.pathname.startsWith('/api/hass/')) {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      // Also serves each person's own synced devices (same shape), so the name is kept for the Pulse app.
      try {
        if (url.pathname === '/api/hass/states') {
          const sensors = await healthSensors();
          return send(res, 200, { configured: sensors.length > 0 || hassAllowed(), sensors });
        }
        if (url.pathname === '/api/hass/history') {
          const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean).slice(0, 40);
          return send(res, 200, await healthHistory(ids, Number(url.searchParams.get('days') ?? 30)));
        }
      } catch (e) { return send(res, e.status ?? 502, { error: e.message }); }
      return send(res, 404, { error: 'Not found' });
    }

    if (url.pathname === '/api/strava/status' && req.method === 'GET') {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      const t = await loadTokens();
      return send(res, 200, { configured: Boolean(STRAVA_CLIENT_ID && STRAVA_CLIENT_SECRET), connected: Boolean(t), athlete: t?.athlete ?? null });
    }

    if (url.pathname === '/api/strava/connect' && req.method === 'GET') {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      const state = randomBytes(16).toString('hex');
      pendingStates.set(state, { exp: Date.now() + 10 * 60 * 1000, uid: cur()?.id ?? null });
      // Return the URL rather than redirecting, so the app key travels in a header and never appears in logs.
      return send(res, 200, { url: authorizeUrl({ clientId: STRAVA_CLIENT_ID, redirectUri: `${PUBLIC_URL}/api/strava/callback`, state }) });
    }

    if (url.pathname === '/api/strava/callback' && req.method === 'GET') {
      const state = url.searchParams.get('state') ?? '';
      const pend = pendingStates.get(state);
      pendingStates.delete(state);
      if (!pend || pend.exp < Date.now()) return redirect(res, '/?strava=expired');
      if (url.searchParams.get('error')) return redirect(res, '/?strava=denied');
      if (!(url.searchParams.get('scope') ?? '').includes('activity:write')) return redirect(res, '/?strava=noscope');
      const tokens = await exchangeCode(fetch, { ...strava, code: url.searchParams.get('code') });
      const u = pend.uid ? await auth.findById(pend.uid) : null;
      await als.run(u ? { uid: u.id, user: u } : {}, () => saveTokens(tokens));
      return redirect(res, '/?strava=connected');
    }

    if (url.pathname === '/api/strava/upload' && req.method === 'POST') {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      let t = await loadTokens();
      if (!t) return send(res, 409, { error: 'Strava is not connected' });
      t = await freshTokens(fetch, t, strava);
      await saveTokens(t);
      const fit = await readBody(req);
      const result = await uploadFit(fetch, t.accessToken, {
        fit, name: url.searchParams.get('name') ?? undefined, externalId: `fitnessapp-${Date.now()}`,
      });
      return send(res, 200, result);
    }

    if (url.pathname.startsWith('/api/garmin/')) {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      const garmin = await garminFor();
      if (url.pathname === '/api/garmin/status') return send(res, 200, { ...(await garmin.status()), own: await readFile(`${udir()}/garmin.json`, 'utf8').then((t) => JSON.parse(t).email ?? null, () => null), key: (await garminKey())?.from ?? null });
      if (url.pathname === '/api/garmin/upload' && req.method === 'POST') {
        await mkdir(udir(), { recursive: true });
        return send(res, 200, await garmin.upload(await readBody(req), url.searchParams.get('name') ?? ''));
      }
      if (url.pathname === '/api/garmin/account' && req.method === 'PUT') {
        // This person's own Garmin sign-in (kept in their folder, never sent back).
        const b = await jsonBody(req);
        await garmin.signOut(); garmins.delete(cur()?.id ?? 'owner');
        if (!b.email) { await rm(`${udir()}/garmin.json`, { force: true }); return send(res, 200, { ok: true }); }
        await mkdir(udir(), { recursive: true });
        await writeFile(`${udir()}/garmin.json`, JSON.stringify({ email: String(b.email).trim(), password: String(b.password ?? '') }), { mode: 0o600 });
        // Your own Garmin sign-in also brings your sleep, HRV, steps and so on, unless you turn it off.
        const m = await loadMetrics(); if (m.sync.garmin?.enabled === undefined) { m.sync.garmin = { enabled: true }; await saveMetrics(m); }
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/garmin/key' && req.method === 'PUT') {
        // This person's official API key, for reading (kept in their folder, never sent back).
        const key = String((await jsonBody(req)).key ?? '').trim();
        if (!key) { await rm(GARMIN_KEY(), { force: true }); garminApis.delete(cur()?.id ?? 'owner'); return send(res, 200, { ok: true }); }
        if (!/^[\x21-\x7e]{8,4000}$/.test(key)) return send(res, 400, { error: 'That doesn’t look like a Garmin API key' });
        try { await makeGarminApi({ key }).check(); } catch (e) { return send(res, 400, { error: `Not saved. ${e.message}` }); }
        await mkdir(udir(), { recursive: true });
        await writeFile(GARMIN_KEY(), JSON.stringify({ key }), { mode: 0o600 });
        const m = await loadMetrics();
        const { at: _at, error: _error, ...rest } = m.sync.garmin ?? {}; // the next sync starts afresh with the key
        m.sync.garmin = { ...rest, enabled: rest.enabled ?? true }; await saveMetrics(m);
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/garmin/workout' && req.method === 'POST') {
        const b = await jsonBody(req);
        const dto = b.workout;
        if (!dto || typeof dto !== 'object' || !Array.isArray(dto.workoutSegments) || JSON.stringify(dto).length > 100_000) return send(res, 400, { error: 'Bad workout' });
        const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date ?? '') ? b.date : null;
        await mkdir(udir(), { recursive: true });
        return send(res, 200, await garmin.sendWorkout(dto, date));
      }
      if (url.pathname === '/api/garmin/activities') {
        await mkdir(udir(), { recursive: true });
        return send(res, 200, { activities: await (await garminReader()).activities(Math.max(0, Number(url.searchParams.get('start')) || 0), 30) });
      }
      if (url.pathname === '/api/garmin/activity') {
        const id = url.searchParams.get('id') ?? '';
        if (!/^\d{1,15}$/.test(id)) return send(res, 400, { error: 'Bad activity id' });
        const fit = await (await garminReader()).activityFit(id);
        res.writeHead(200, { 'Content-Type': 'application/vnd.ant.fit', 'Cache-Control': 'no-store' });
        return res.end(fit);
      }
      if (url.pathname === '/api/garmin/hr') {
        const date = url.searchParams.get('date') ?? '';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return send(res, 400, { error: 'Bad date' });
        return send(res, 200, { values: await (await garminReader()).heartRate(date) });
      }
      if (url.pathname === '/api/garmin/signout' && req.method === 'POST') { await garmin.signOut(); garmins.delete(cur()?.id ?? 'owner'); return send(res, 200, { ok: true }); }
    }

    if (url.pathname.startsWith('/api/devices/') || url.pathname.startsWith('/api/withings/')) {
      const p = url.pathname;
      if (p === '/api/withings/callback') {
        // Public on purpose: Withings tests this URL (no sign-in, no code) when you register it, and may
        // POST data notifications here. Anything without an OAuth state just gets a plain 200.
        const state = url.searchParams.get('state') ?? '';
        if (req.method !== 'GET' || !state) { req.resume(); res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('OK'); }
        const pend = pendingStates.get(state);
        pendingStates.delete(state);
        if (!pend || pend.exp < Date.now() || pend.kind !== 'withings') return redirect(res, '/?withings=expired#/settings');
        if (!url.searchParams.get('code')) return redirect(res, '/?withings=denied#/settings');
        const u = pend.uid ? await auth.findById(pend.uid) : null;
        try {
          await als.run(u ? { uid: u.id, user: u } : {}, async () => {
            await saveWithings(await withingsExchange(fetch, { ...withings, code: url.searchParams.get('code') }));
            const m = await loadMetrics(); delete m.sync.withings; await saveMetrics(m);
            await syncDevices({ only: 'withings' });
          });
        } catch (e) { console.error('Withings link:', e.message); return redirect(res, '/?withings=failed#/settings'); }
        return redirect(res, '/?withings=connected#/settings');
      }
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      if (p === '/api/devices/status' && req.method === 'GET') {
        const [store, wt, ownGarmin, garmin, key] = await Promise.all([loadMetrics(), loadWithings(), hasOwnGarmin(), garminFor(), garminKey()]);
        const count = (src) => Object.keys(store.series).filter((id) => CATALOG[id]?.source === src).length;
        const me = cur() ? await auth.findById(cur().id) : null;
        const gs = await garmin.status();
        return send(res, 200, {
          garmin: { signIn: key ? 'key' : ownGarmin ? 'own' : gs.configured ? 'server' : null, enabled: !!store.sync.garmin?.enabled, at: store.sync.garmin?.at ?? null, error: store.sync.garmin?.error ?? null, sensors: count('garmin') },
          withings: { available: Boolean(withings.clientId && withings.clientSecret), connected: !!wt, at: store.sync.withings?.at ?? null, error: store.sync.withings?.error ?? null, sensors: count('withings') },
          apple: { at: store.sync.apple?.at ?? null, sensors: count('apple') },
          hass: { allowed: hassAllowed(), configured: hass.configured },
          phoneKeys: me ? auth.listDeviceKeys(me) : [], accounts: !!me,
        });
      }
      if (p === '/api/devices/garmin' && req.method === 'PUT') {
        const b = await jsonBody(req);
        const m = await loadMetrics(); m.sync.garmin = { ...m.sync.garmin, enabled: !!b.enabled }; await saveMetrics(m);
        return send(res, 200, { ok: true });
      }
      if (p === '/api/devices/sync' && req.method === 'POST') {
        const only = ['garmin', 'withings'].includes(url.searchParams.get('source')) ? url.searchParams.get('source') : undefined;
        return send(res, 200, await syncDevices({ only }));
      }
      if (p === '/api/devices/apple' && req.method === 'POST') {
        // From the Pulse iPhone app: daily Apple Health values (which include Hume, if the Hume app writes to Health).
        const b = await jsonBody(req, 2 * 1024 * 1024);
        const m = await loadMetrics();
        const n = mergeAll(m, applePoints(b));
        m.sync.apple = { at: new Date().toISOString(), points: n };
        await saveMetrics(m);
        return send(res, 200, { ok: true, points: n });
      }
      if (p === '/api/devices/data' && req.method === 'DELETE') {
        // Forget everything synced from one source (or all of them).
        const src = url.searchParams.get('source');
        const m = await loadMetrics();
        for (const id of Object.keys(m.series)) if (!src || CATALOG[id]?.source === src) delete m.series[id];
        if (src) delete m.sync[src]?.at; else for (const k of Object.keys(m.sync)) delete m.sync[k].at;
        await saveMetrics(m);
        return send(res, 200, { ok: true });
      }
      if (p === '/api/withings/connect' && req.method === 'GET') {
        if (!withings.clientId || !withings.clientSecret) return send(res, 409, { error: 'Withings isn’t set up on the server yet. An admin adds the Withings client ID and secret in Settings > Connections.' });
        const state = randomBytes(16).toString('hex');
        pendingStates.set(state, { exp: Date.now() + 10 * 60 * 1000, uid: cur()?.id ?? null, kind: 'withings' });
        return send(res, 200, { url: withingsAuthorizeUrl({ clientId: withings.clientId, redirectUri: withings.redirectUri, state }) });
      }
      if (p === '/api/withings/disconnect' && req.method === 'POST') {
        await rm(WITHINGS_TOKENS(), { force: true });
        const m = await loadMetrics(); delete m.sync.withings; await saveMetrics(m);
        return send(res, 200, { ok: true });
      }
      if (p === '/api/devices/phone-key' && req.method === 'POST') {
        const me = cur();
        if (!me) return send(res, 409, { error: 'Turn on accounts first (Settings > Accounts). Until then the Pulse app uses the app key.' });
        const b = await jsonBody(req);
        return send(res, 200, { key: await auth.addDeviceKey(me.id, b.label) });
      }
      if (p === '/api/devices/phone-key' && req.method === 'DELETE') {
        if (cur()) await auth.removeDeviceKey(cur().id, url.searchParams.get('id') ?? '');
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'Not found' });
    }

    // The Google key is a browser key (Google checks the site it's used from), so signed-in pages may read it.
    if (url.pathname === '/api/maps/config') {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      return send(res, 200, { googleKey: process.env.GOOGLE_MAPS_KEY || null });
    }

    // ---------- Challenges between accounts (shared file; only challenge totals are shared) ----------
    if (url.pathname.startsWith('/api/challenges')) {
      const me = cur();
      if (!me) return send(res, 400, { error: 'Challenges need accounts. Set them up in Settings > Accounts, then sign in.' });
      const FILE = `${DATA_DIR}/challenges.json`;
      const load = async () => { try { return JSON.parse(await readFile(FILE, 'utf8')); } catch { return []; } };
      const save = async (list) => { await mkdir(DATA_DIR, { recursive: true }); await writeFile(FILE, JSON.stringify(list)); };
      const users = await auth.loadUsers();
      const nameOf = (id) => users.find((u) => u.id === id)?.name ?? 'Former member';
      const view = async (c) => {
        const entries = await Promise.all(c.members.map(async (id) => {
          const u = users.find((x) => x.id === id);
          const workouts = u ? await als.run({ uid: u.id, user: u }, loadWorkouts) : [];
          return { id, name: nameOf(id), total: challenges.total(c, workouts), cheers: (c.cheers ?? []).filter((x) => x.to === id).length };
        }));
        const today = new Date().toISOString().slice(0, 10);
        return { ...c, cheers: undefined, ...challenges.METRICS[c.metric] && { label: challenges.METRICS[c.metric].label, unit: challenges.METRICS[c.metric].unit },
          status: challenges.status(c), joined: c.members.includes(me.id), mine: c.createdBy.id === me.id,
          cheeredToday: (c.cheers ?? []).filter((x) => x.from === me.id && x.at.slice(0, 10) === today).map((x) => x.to),
          board: challenges.standings(c, entries) };
      };
      const p = url.pathname;
      if (p === '/api/challenges' && req.method === 'GET') {
        const list = await load();
        const cutoff = Date.now() - 60 * 86400_000; // finished more than 60 days ago: drop from the list
        const shown = list.filter((c) => challenges.span(c)[1] > cutoff);
        return send(res, 200, { challenges: await Promise.all(shown.map(view)), metrics: Object.fromEntries(Object.entries(challenges.METRICS).map(([k, m]) => [k, { label: m.label, unit: m.unit }])), me: me.id });
      }
      if (p === '/api/challenges' && req.method === 'POST') {
        const c = challenges.cleanChallenge(await jsonBody(req), me);
        const list = await load(); list.push(c); await save(list);
        return send(res, 200, { challenge: await view(c) });
      }
      const m = p.match(/^\/api\/challenges\/([\w-]+)(?:\/(join|leave|cheer))?$/);
      if (!m) return send(res, 404, { error: 'Not found' });
      const list = await load();
      const i = list.findIndex((c) => c.id === m[1]);
      if (i < 0) return send(res, 404, { error: 'That challenge has gone' });
      let c = list[i];
      if (!m[2] && req.method === 'DELETE') {
        if (c.createdBy.id !== me.id && me.role !== 'admin') return send(res, 403, { error: 'Only the person who set it up can delete it' });
        list.splice(i, 1); await save(list); return send(res, 200, { ok: true });
      }
      if (m[2] === 'join' && req.method === 'POST') { if (challenges.status(c) === 'finished') return send(res, 400, { error: 'That challenge has finished' }); if (!c.members.includes(me.id)) c = { ...c, members: [...c.members, me.id] }; }
      else if (m[2] === 'leave' && req.method === 'POST') c = { ...c, members: c.members.filter((x) => x !== me.id) };
      else if (m[2] === 'cheer' && req.method === 'POST') c = challenges.cheer(c, me.id, String((await jsonBody(req)).to ?? ''));
      else return send(res, 404, { error: 'Not found' });
      list[i] = c; await save(list);
      return send(res, 200, { challenge: await view(c) });
    }

    // ---------- PT coaching: plans, set logs and notes (per person), and the coach's view ----------
    if (url.pathname.startsWith('/api/pt') || url.pathname.startsWith('/api/coach/')) {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      const me = cur();
      const meTag = me ? { id: me.id, name: me.name, role: me.role } : { id: 'owner', name: 'You', role: 'admin' };
      const loadPt = async () => ({ plan: null, planFrom: null, logs: [], notes: [], gyms: [], ...(await loadDoc('pt', {})) });
      const EQUIPS = ['barbell', 'dumbbell', 'ez', 'trap', 'smith', 'machine', 'body', 'other'];
      const cleanPlan = (pl) => {
        if (!pl || !Array.isArray(pl.days)) throw Object.assign(new Error('Bad plan'), { status: 400 });
        const str = (v, n) => String(v ?? '').slice(0, n);
        return { id: str(pl.id, 40) || `plan-${Date.now()}`, name: str(pl.name, 60) || 'Plan', text: str(pl.text, 300), at: new Date().toISOString(), by: meTag.name,
          days: pl.days.slice(0, 7).map((d) => ({ name: str(d.name, 40) || 'Day', exercises: (d.exercises ?? []).slice(0, 15).map((e) => ({ name: str(e.name, 60), sets: Math.min(10, Math.max(1, Number(e.sets) || 3)), reps: str(e.reps, 12) || '10', restSec: Math.min(600, Math.max(0, Number(e.restSec) || 90)), ...(Number(e.kg) > 0 ? { kg: Math.round(Number(e.kg) * 2) / 2 } : {}), ...(e.note ? { note: str(e.note, 80) } : {}), ...(e.alt ? { alt: str(e.alt, 60) } : {}), ...(['double', 'linear', 'reps'].includes(e.prog) ? { prog: e.prog } : {}), ...(EQUIPS.includes(e.equip) ? { equip: e.equip } : {}) })).filter((e) => e.name) })).filter((d) => d.exercises.length) };
      };
      const cleanGym = (g) => {
        const nums = (a, n) => (Array.isArray(a) ? a : []).map(Number).filter((v) => Number.isFinite(v) && v > 0 && v < 1000).slice(0, n);
        return { id: String(g.id ?? '').slice(0, 40) || `gym-${Date.now().toString(36)}`, name: String(g.name ?? 'Gym').slice(0, 40),
          plates: (Array.isArray(g.plates) ? g.plates : []).slice(0, 15).map((p) => ({ kg: Number(p.kg), pairs: Math.min(20, Math.max(0, Math.round(Number(p.pairs) || 0))) })).filter((p) => p.kg > 0 && p.kg < 100),
          bars: Object.fromEntries(['barbell', 'ez', 'trap', 'smith'].filter((k) => Number(g.bars?.[k]) >= 0 && g.bars?.[k] != null && g.bars[k] !== '').map((k) => [k, Number(g.bars[k])])),
          dumbbells: [...new Set(nums(g.dumbbells, 60))].sort((a, b) => a - b),
          machines: (Array.isArray(g.machines) ? g.machines : []).slice(0, 30).map((m) => ({ name: String(m.name ?? '').slice(0, 40), stack: [...new Set(nums(m.stack, 60))].sort((a, b) => a - b) })).filter((m) => m.name),
          ...(Number.isFinite(Number(g.lat)) && Number.isFinite(Number(g.lon)) && g.lat != null && g.lon != null ? { lat: Number(g.lat), lon: Number(g.lon) } : {}) };
      };
      const addNote = (pt, text) => { const t = String(text ?? '').trim().slice(0, 2000); if (!t) throw Object.assign(new Error('Empty note'), { status: 400 }); pt.notes = [...pt.notes, { id: randomUUID(), at: new Date().toISOString(), by: meTag, text: t }].slice(-200); };
      const p = url.pathname;
      if (p === '/api/pt' && req.method === 'GET') {
        const coach = me?.coachId ? await auth.findById(me.coachId) : null;
        return send(res, 200, { pt: await loadPt(), coach: coach ? { id: coach.id, name: coach.name } : null });
      }
      if (p === '/api/pt/plan' && req.method === 'PUT') {
        const pt = await loadPt(); const b = await jsonBody(req);
        pt.plan = b.plan ? cleanPlan(b.plan) : null; pt.planFrom = b.plan ? (b.from === 'builtin' ? 'builtin' : 'self') : null;
        await saveDoc('pt', pt); return send(res, 200, { pt });
      }
      if (p === '/api/pt/log' && req.method === 'POST') {
        const pt = await loadPt(); const b = await jsonBody(req, 256 * 1024);
        const l = b.log ?? {};
        pt.logs = [...pt.logs.filter((x) => x.at !== String(l.at)), cleanLog(l)].sort((a, c) => a.at.localeCompare(c.at)).slice(-3000);
        if (l.note) addNote(pt, `Session note (${String(l.day ?? '').slice(0, 40)}): ${l.note}`);
        await saveDoc('pt', pt); invalidate(); return send(res, 200, { ok: true });
      }
      if (p === '/api/pt/gyms' && req.method === 'PUT') {
        const pt = await loadPt(); const b = await jsonBody(req, 128 * 1024);
        pt.gyms = (Array.isArray(b.gyms) ? b.gyms : []).slice(0, 10).map(cleanGym);
        await saveDoc('pt', pt); return send(res, 200, { pt });
      }
      // Strong / Hevy history: merge the sessions in (same start time = same session) and add them to History.
      if (p === '/api/pt/import' && req.method === 'POST') {
        const b = await jsonBody(req, 16 * 1024 * 1024);
        return send(res, 200, await importStrength(Array.isArray(b.logs) ? b.logs : []));
      }
      // Voice PT: personal spoken lines for today's session (the app falls back to its own lines without AI).
      if (p === '/api/pt/voice' && req.method === 'POST') {
        if (!aiConfigured()) return send(res, 409, { error: 'Personal coaching lines need ANTHROPIC_API_KEY; the built-in voice coach still works.' });
        const b = await jsonBody(req, 64 * 1024);
        const str = (v, n) => String(v ?? '').slice(0, n);
        const exercises = (Array.isArray(b.exercises) ? b.exercises : []).slice(0, 15).map((x) => ({ name: str(x.name, 60), sets: Number(x.sets) || 0, reps: str(x.reps, 12), targetKg: Number(x.kg) || null, targetReps: Number(x.targetReps) || null, why: str(x.why, 160), lastTime: str(x.lastTime, 120) }));
        if (!exercises.length) return send(res, 400, { error: 'No exercises' });
        const first = str(me?.name ?? '', 40).split(' ')[0];
        return send(res, 200, await voiceCoachLines({ first, style: ['calm', 'upbeat', 'tough'].includes(b.style) ? b.style : 'upbeat', planName: str(b.planName, 60), dayName: str(b.dayName, 40), exercises, lastNote: str(b.lastNote, 300) }));
      }
      if (p === '/api/pt/note' && req.method === 'POST') {
        const pt = await loadPt(); addNote(pt, (await jsonBody(req)).text);
        await saveDoc('pt', pt); return send(res, 200, { pt });
      }
      // The coach's side. Admins see everyone; coaches see people who have them as coach.
      if (!me || (me.role !== 'admin' && me.role !== 'coach')) return send(res, 403, { error: 'Only coaches can see this' });
      const all = await auth.loadUsers();
      const mine = all.filter((u) => u.id !== me.id && (me.role === 'admin' || u.coachId === me.id));
      const asClient = (u, fn) => als.run({ uid: u.id, user: u }, fn);
      if (p === '/api/coach/clients' && req.method === 'GET') {
        const weekAgo = Date.now() - 7 * 86400_000;
        const list = await Promise.all(mine.map((u) => asClient(u, async () => {
          const pt = await loadPt();
          const recent = pt.logs.filter((l) => Date.parse(l.at) > weekAgo);
          const sets = pt.logs.slice(-10).flatMap((l) => l.exercises.flatMap((e) => e.sets));
          const lastNote = pt.notes.at(-1) ?? null;
          return { user: auth.publicUser(u), plan: pt.plan ? { name: pt.plan.name, from: pt.planFrom } : null, lastAt: pt.logs.at(-1)?.at ?? null, sessions7d: recent.length,
            missedPct: sets.length ? Math.round((100 * sets.filter((x) => x.missed).length) / sets.length) : null, lastNote: lastNote && { at: lastNote.at, by: lastNote.by.name, fromClient: lastNote.by.id === u.id } };
        })));
        return send(res, 200, { clients: list });
      }
      const cm = p.match(/^\/api\/coach\/clients\/([\w-]+)(?:\/(plan|note))?$/);
      const client = cm && mine.find((u) => u.id === cm[1]);
      if (cm && !client) return send(res, 404, { error: 'Not one of your clients' });
      if (cm && !cm[2] && req.method === 'GET') return send(res, 200, { user: auth.publicUser(client), pt: await asClient(client, loadPt) });
      if (cm && cm[2] === 'plan' && req.method === 'PUT') {
        const b = await jsonBody(req);
        const pt = await asClient(client, async () => { const pt = await loadPt(); pt.plan = b.plan ? cleanPlan(b.plan) : null; pt.planFrom = b.plan ? 'coach' : null; if (b.plan) addNote(pt, `New plan from ${meTag.name}: ${pt.plan.name}`); await saveDoc('pt', pt); return pt; });
        return send(res, 200, { pt });
      }
      if (cm && cm[2] === 'note' && req.method === 'POST') {
        const b = await jsonBody(req);
        const pt = await asClient(client, async () => { const pt = await loadPt(); addNote(pt, b.text); await saveDoc('pt', pt); return pt; });
        return send(res, 200, { pt });
      }
      return send(res, 404, { error: 'Not found' });
    }

    // ---------- Concept2 Logbook ----------
    if (url.pathname === '/api/concept2/callback' && req.method === 'GET') {
      const state = url.searchParams.get('state') ?? '';
      const pend = pendingStates.get(state);
      pendingStates.delete(state);
      if (!pend || pend.exp < Date.now() || pend.kind !== 'c2') return redirect(res, '/?concept2=expired#/settings');
      if (url.searchParams.get('error') || !url.searchParams.get('code')) return redirect(res, '/?concept2=denied#/settings');
      const tokens = await c2.exchangeCode(fetch, { ...concept2, code: url.searchParams.get('code'), redirectUri: `${PUBLIC_URL}/api/concept2/callback` });
      tokens.user = await c2.whoAmI(fetch, concept2.server, tokens.accessToken).catch(() => null);
      const u = pend.uid ? await auth.findById(pend.uid) : null;
      await als.run(u ? { uid: u.id, user: u } : {}, async () => { await mkdir(udir(), { recursive: true }); await writeFile(C2_TOKENS(), JSON.stringify(tokens), { mode: 0o600 }); });
      return redirect(res, '/?concept2=connected#/settings');
    }
    if (url.pathname.startsWith('/api/concept2/')) {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      const configured = Boolean(concept2.clientId && concept2.clientSecret);
      let t = await readFile(C2_TOKENS(), 'utf8').then(JSON.parse, () => null);
      if (url.pathname === '/api/concept2/status') return send(res, 200, { configured, connected: Boolean(t), user: t?.user ?? null, server: concept2.server });
      if (url.pathname === '/api/concept2/connect') {
        if (!configured) return send(res, 409, { error: 'Add the Concept2 client ID and secret in Settings first' });
        const state = randomBytes(16).toString('hex');
        pendingStates.set(state, { exp: Date.now() + 10 * 60 * 1000, uid: cur()?.id ?? null, kind: 'c2' });
        return send(res, 200, { url: c2.authorizeUrl({ ...concept2, redirectUri: `${PUBLIC_URL}/api/concept2/callback`, state }) });
      }
      if (url.pathname === '/api/concept2/disconnect' && req.method === 'POST') { await rm(C2_TOKENS(), { force: true }); return send(res, 200, { connected: false }); }
      if (url.pathname === '/api/concept2/upload' && req.method === 'POST') {
        if (!t) return send(res, 409, { error: 'Concept2 Logbook is not connected (Settings)' });
        t = await c2.freshTokens(fetch, t, concept2);
        await writeFile(C2_TOKENS(), JSON.stringify(t), { mode: 0o600 });
        const b = JSON.parse((await readBody(req, 2_000_000)).toString() || '{}');
        if (!(b.distanceM > 0 && b.durationS > 0 && b.start)) return send(res, 400, { error: 'Nothing to upload' });
        return send(res, 200, await c2.postResult(fetch, concept2.server, t.accessToken, c2.buildResult(b)));
      }
      return send(res, 404, { error: 'Not found' });
    }

    if (url.pathname === '/api/strava/disconnect' && req.method === 'POST') {
      if (!authed) return send(res, 401, { error: 'Please sign in' });
      await rm(TOKENS(), { force: true });
      return send(res, 200, { connected: false });
    }

    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    // 500, not 502: Cloudflare replaces 502 responses with its own page and the message is lost.
    send(res, e.status ?? 500, { error: e.message });
  }
}

server.listen(Number(PORT), () => console.log(`API listening on ${PORT}${APP_KEY ? '' : ' (APP_KEY not set: Strava actions disabled)'}`));
