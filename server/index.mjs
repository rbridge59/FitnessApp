// Small API service for things the browser can't do safely on its own (keeping the Strava secret).
import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, mkdir, rm, readdir } from 'node:fs/promises';
import { authorizeUrl, exchangeCode, freshTokens, uploadFit } from './strava.mjs';
import { loadRoute } from './routing.mjs';
import { makeHass } from './hass.mjs';
import { makeGarmin } from './garmin.mjs';
import { pickSensors, pickScoreSensors, dailyScores, readiness, goalProgress, adaptGoal, weekSummary, dueAlerts, calorieTarget, toCsv, GOAL_TYPES, ALERTS, weekStart } from './wellbeing.mjs';
import { aiConfigured, weeklyReview, mealFromPhoto, labelFromPhoto } from './ai.mjs';

const ROUTES = JSON.parse(await readFile(new URL('./routes.json', import.meta.url), 'utf8'));

// Connection settings can be edited in the app (Settings > Connections). Values saved there live in
// data/config.json and override .env. Secrets are never sent back to the browser.
const CONFIG = [
  { key: 'HASS_URL', label: 'Home Assistant URL', secret: false },
  { key: 'HASS_TOKEN', label: 'Home Assistant token', secret: true },
  { key: 'GARMIN_EMAIL', label: 'Garmin Connect email', secret: false },
  { key: 'GARMIN_PASSWORD', label: 'Garmin Connect password', secret: true },
  { key: 'STRAVA_CLIENT_ID', label: 'Strava client ID', secret: false },
  { key: 'STRAVA_CLIENT_SECRET', label: 'Strava client secret', secret: true },
  { key: 'ANTHROPIC_API_KEY', label: 'Anthropic API key (weekly review, food photos)', secret: true },
];
const CONFIG_FILE = `${process.env.DATA_DIR ?? '/data'}/config.json`;
const ENV_AT_START = Object.fromEntries(CONFIG.map(({ key }) => [key, process.env[key] ?? '']));
const appConfig = await readFile(CONFIG_FILE, 'utf8').then(JSON.parse, () => ({}));
for (const { key } of CONFIG) if (typeof appConfig[key] === 'string' && appConfig[key] !== '') process.env[key] = appConfig[key];

const {
  PORT = '3000', DATA_DIR = '/data', PUBLIC_URL = 'http://localhost:5173',
  STRAVA_CLIENT_ID = '', STRAVA_CLIENT_SECRET = '', APP_KEY = '', HASS_URL = '', HASS_TOKEN = '', GARMIN_EMAIL = '', GARMIN_PASSWORD = '',
} = process.env;
const hass = makeHass({ url: HASS_URL, token: HASS_TOKEN });
const strava = { clientId: STRAVA_CLIENT_ID, clientSecret: STRAVA_CLIENT_SECRET };
const garmin = makeGarmin({ email: GARMIN_EMAIL, password: GARMIN_PASSWORD, dataDir: DATA_DIR });
const TOKENS = `${DATA_DIR}/strava.json`;
const pendingStates = new Map(); // OAuth state -> expiry time
const WORKOUTS = `${DATA_DIR}/workouts.json`;
let live = null; // latest live snapshot from a ride or run
const BODY = `${DATA_DIR}/body.json`;
const loadJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return []; } };
const streamFile = (start) => `${String(start).replace(/[^0-9TZ]/g, '')}.json`;
const streamPath = (start) => `${DATA_DIR}/streams/${streamFile(start)}`;
const loadWorkouts = async () => { try { return JSON.parse(await readFile(WORKOUTS, 'utf8')); } catch { return []; } };

const loadTokens = async () => { try { return JSON.parse(await readFile(TOKENS, 'utf8')); } catch { return null; } };
const saveTokens = async (t) => {
  await mkdir(DATA_DIR, { recursive: true });
  try { await writeFile(TOKENS, JSON.stringify(t), { mode: 0o600 }); }
  catch (e) { throw new Error(e.code === 'EACCES' ? `Can't write ${DATA_DIR}: run "chown 1000:1000 data" in /opt/fitness-app on the server` : e.message); }
};

/** Every action that touches Strava needs the app key, because the site itself is public. */
function keyOk(supplied) {
  if (!APP_KEY) return false;
  const a = Buffer.from(String(supplied ?? '')), b = Buffer.from(APP_KEY);
  return a.length === b.length && timingSafeEqual(a, b);
}


// ---------- Small JSON documents in the data folder ----------
const docPath = (name) => `${DATA_DIR}/${name}.json`;
async function loadDoc(name, fallback) { try { return JSON.parse(await readFile(docPath(name), 'utf8')); } catch { return fallback; } }
async function saveDoc(name, value) { await mkdir(DATA_DIR, { recursive: true }); await writeFile(docPath(name), JSON.stringify(value)); }
const jsonBody = async (req, limit = 65536) => JSON.parse((await readBody(req, limit)).toString() || '{}');

/** Everything the coach features need, from the data folder and Home Assistant (cached for 5 minutes). */
let ctxCache = { at: 0, data: null };
async function gather() {
  if (ctxCache.data && Date.now() - ctxCache.at < 5 * 60_000) return ctxCache.data;
  const [workouts, body, mood, food, goals, profile] = await Promise.all([loadWorkouts(), loadJson(BODY), loadDoc('mood', []), loadDoc('food', []), loadDoc('goals', []), loadDoc('profile', {})]);
  let sensors = {}, more = {}, hist = {};
  if (hass.configured) {
    try {
      const all = await hass.states();
      sensors = pickSensors(all); more = pickScoreSensors(all);
      const ids = [...new Set([...Object.values(sensors), ...Object.values(more)].map((x) => x.id))];
      // Home Assistant history is read 12 sensors at a time.
      for (let i = 0; i < ids.length; i += 12) Object.assign(hist, await hass.history(ids.slice(i, i + 12), 45));
    } catch (e) { console.error('Home Assistant:', e.message); }
  }
  const series = (k) => (sensors[k] ? hist[sensors[k].id] ?? [] : undefined);
  const weights = [...body.map((w) => [Date.parse(w.time), w.weightKg]), ...(series('weight') ?? [])].filter(([t, v]) => Number.isFinite(t) && v > 20).sort((a, b) => a[0] - b[0]);
  const data = {
    workouts, mood, food, goals, profile, weights,
    rhr: series('rhr'), hrv: series('hrv'), sleep: series('sleep'), sleepUnit: sensors.sleep?.unit, steps: series('steps'),
    sleepScore: sensors.sleepScore ? Number(sensors.sleepScore.state) : undefined, kcalIn: series('kcalIn'),
    extra: { ...Object.fromEntries(Object.entries(more).map(([k, s]) => [k, hist[s.id] ?? []])), units: Object.fromEntries(Object.entries(more).map(([k, s]) => [k, s.unit])) },
  };
  ctxCache = { at: Date.now(), data };
  return data;
}
const invalidate = () => { ctxCache.at = 0; };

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
  if (!hass.configured || !profile.notifyService || (!force && profile.alertsOn === false)) return [];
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
setInterval(() => { runAlerts().catch((e) => console.error('Alerts:', e.message)); }, 15 * 60_000);
setTimeout(() => { runAlerts().catch(() => {}); }, 30_000);

const EXPORTABLE = { workouts: () => loadWorkouts(), body: () => loadJson(BODY), mood: () => loadDoc('mood', []), food: () => loadDoc('food', []), goals: () => loadDoc('goals', []), habits: () => loadDoc('habit', []) };

const send = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const redirect = (res, to) => { res.writeHead(302, { Location: to }); res.end(); };

async function readBody(req, limit = 20 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw new Error('File too large'); chunks.push(c); }
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, PUBLIC_URL);
  const key = req.headers['x-app-key'];
  try {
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
      if (!keyOk(key)) return send(res, 401, { error: 'Wrong or missing app key' });
      if (url.pathname === '/api/activity/live') {
        if (req.method === 'POST') { live = { ...JSON.parse((await readBody(req, 4096)).toString() || '{}'), at: Date.now() }; return send(res, 200, { ok: true }); }
        return send(res, 200, { live: live && Date.now() - live.at < 15000 && live.state !== 'idle' ? live : null });
      }
      if (url.pathname === '/api/activity/workouts') {
        const list = await loadWorkouts();
        if (req.method === 'POST') {
          const w = JSON.parse((await readBody(req, 8192)).toString());
          if (!w?.start || !['bike', 'run', 'strength'].includes(w.kind)) return send(res, 400, { error: 'Bad workout' });
          const next = [w, ...list.filter((x) => x.start !== w.start)].slice(0, 1000);
          await mkdir(DATA_DIR, { recursive: true });
          await writeFile(WORKOUTS, JSON.stringify(next)); invalidate();
          return send(res, 200, { ok: true });
        }
        if (req.method === 'DELETE') {
          const start = url.searchParams.get('start') ?? '';
          await writeFile(WORKOUTS, JSON.stringify(list.filter((x) => x.start !== start)));
          await rm(streamPath(start), { force: true }); invalidate();
          return send(res, 200, { ok: true });
        }
        const have = new Set(await readdir(`${DATA_DIR}/streams`).catch(() => []));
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
          await mkdir(`${DATA_DIR}/streams`, { recursive: true });
          await writeFile(streamPath(start), body);
          return send(res, 200, { ok: true });
        }
        try { return send(res, 200, JSON.parse(await readFile(streamPath(start), 'utf8'))); }
        catch { return send(res, 404, { error: 'No detailed data saved for this session' }); }
      }
      return send(res, 404, { error: 'Not found' });
    }


    // ---------- Profile, goals, logs, insights, alerts, export (all private) ----------
    const COACH = /^\/api\/(profile|goals|log\/(mood|food|habit)|insights(\/ai)?|food\/(photo|label)|alerts\/(services|test|log)|export|plans|config)$/;
    if (COACH.test(url.pathname)) {
      if (!keyOk(key)) return send(res, 401, { error: 'Wrong or missing app key' });
      const p = url.pathname;
      if (p === '/api/config') {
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
        return send(res, 200, {
          readiness: readiness(ctx), summary: weekSummary(ctx), goals, scores: dailyScores(ctx),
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

    // Weigh-ins read straight from a Bluetooth body-composition scale (private).
    if (url.pathname === '/api/body') {
      if (!keyOk(key)) return send(res, 401, { error: 'Wrong or missing app key' });
      const list = await loadJson(BODY);
      if (req.method === 'POST') {
        const w = JSON.parse((await readBody(req, 8192)).toString());
        if (!w?.time || typeof w.weightKg !== 'number') return send(res, 400, { error: 'Bad weigh-in' });
        const next = [w, ...list.filter((x) => x.time !== w.time)].slice(0, 5000);
        await mkdir(DATA_DIR, { recursive: true });
        await writeFile(BODY, JSON.stringify(next)); invalidate();
        return send(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') {
        const t = url.searchParams.get('time');
        await writeFile(BODY, JSON.stringify(list.filter((x) => x.time !== t)));
        return send(res, 200, { ok: true });
      }
      return send(res, 200, { weighIns: list });
    }

    // Health data from Home Assistant (private: needs the app key).
    if (url.pathname.startsWith('/api/hass/')) {
      if (!keyOk(key)) return send(res, 401, { error: 'Wrong or missing app key' });
      try {
        if (url.pathname === '/api/hass/states') return send(res, 200, { configured: hass.configured, sensors: hass.configured ? await hass.states() : [] });
        if (url.pathname === '/api/hass/history') {
          const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
          return send(res, 200, await hass.history(ids, Number(url.searchParams.get('days') ?? 30)));
        }
      } catch (e) { return send(res, e.status ?? 502, { error: e.message }); }
      return send(res, 404, { error: 'Not found' });
    }

    if (url.pathname === '/api/strava/status' && req.method === 'GET') {
      if (!keyOk(key)) return send(res, 401, { error: 'Wrong or missing app key' });
      const t = await loadTokens();
      return send(res, 200, { configured: Boolean(STRAVA_CLIENT_ID && STRAVA_CLIENT_SECRET), connected: Boolean(t), athlete: t?.athlete ?? null });
    }

    if (url.pathname === '/api/strava/connect' && req.method === 'GET') {
      if (!keyOk(key)) return send(res, 401, { error: 'Wrong or missing app key' });
      const state = randomBytes(16).toString('hex');
      pendingStates.set(state, Date.now() + 10 * 60 * 1000);
      // Return the URL rather than redirecting, so the app key travels in a header and never appears in logs.
      return send(res, 200, { url: authorizeUrl({ clientId: STRAVA_CLIENT_ID, redirectUri: `${PUBLIC_URL}/api/strava/callback`, state }) });
    }

    if (url.pathname === '/api/strava/callback' && req.method === 'GET') {
      const state = url.searchParams.get('state') ?? '';
      const expiry = pendingStates.get(state);
      pendingStates.delete(state);
      if (!expiry || expiry < Date.now()) return redirect(res, '/?strava=expired');
      if (url.searchParams.get('error')) return redirect(res, '/?strava=denied');
      if (!(url.searchParams.get('scope') ?? '').includes('activity:write')) return redirect(res, '/?strava=noscope');
      await saveTokens(await exchangeCode(fetch, { ...strava, code: url.searchParams.get('code') }));
      return redirect(res, '/?strava=connected');
    }

    if (url.pathname === '/api/strava/upload' && req.method === 'POST') {
      if (!keyOk(key)) return send(res, 401, { error: 'Wrong or missing app key' });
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
      if (!keyOk(key)) return send(res, 401, { error: 'Wrong or missing app key' });
      if (url.pathname === '/api/garmin/status') return send(res, 200, await garmin.status());
      if (url.pathname === '/api/garmin/upload' && req.method === 'POST') {
        await mkdir(DATA_DIR, { recursive: true });
        return send(res, 200, await garmin.upload(await readBody(req), url.searchParams.get('name') ?? ''));
      }
      if (url.pathname === '/api/garmin/signout' && req.method === 'POST') { await garmin.signOut(); return send(res, 200, { ok: true }); }
    }

    if (url.pathname === '/api/strava/disconnect' && req.method === 'POST') {
      if (!keyOk(key)) return send(res, 401, { error: 'Wrong or missing app key' });
      await rm(TOKENS, { force: true });
      return send(res, 200, { connected: false });
    }

    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    // 500, not 502: Cloudflare replaces 502 responses with its own page and the message is lost.
    send(res, 500, { error: e.message });
  }
});

server.listen(Number(PORT), () => console.log(`API listening on ${PORT}${APP_KEY ? '' : ' (APP_KEY not set: Strava actions disabled)'}`));
