// Small API service for things the browser can't do safely on its own (keeping the Strava secret).
import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { authorizeUrl, exchangeCode, freshTokens, uploadFit } from './strava.mjs';
import { loadRoute } from './routing.mjs';
import { makeHass } from './hass.mjs';

const ROUTES = JSON.parse(await readFile(new URL('./routes.json', import.meta.url), 'utf8'));

const {
  PORT = '3000', DATA_DIR = '/data', PUBLIC_URL = 'http://localhost:5173',
  STRAVA_CLIENT_ID = '', STRAVA_CLIENT_SECRET = '', APP_KEY = '', HASS_URL = '', HASS_TOKEN = '',
} = process.env;
const hass = makeHass({ url: HASS_URL, token: HASS_TOKEN });
const strava = { clientId: STRAVA_CLIENT_ID, clientSecret: STRAVA_CLIENT_SECRET };
const TOKENS = `${DATA_DIR}/strava.json`;
const pendingStates = new Map(); // OAuth state -> expiry time
const WORKOUTS = `${DATA_DIR}/workouts.json`;
let live = null; // latest live snapshot from a ride or run
const BODY = `${DATA_DIR}/body.json`;
const loadJson = async (f) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return []; } };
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
          if (!w?.start || !['bike', 'run'].includes(w.kind)) return send(res, 400, { error: 'Bad workout' });
          const next = [w, ...list.filter((x) => x.start !== w.start)].slice(0, 1000);
          await mkdir(DATA_DIR, { recursive: true });
          await writeFile(WORKOUTS, JSON.stringify(next));
          return send(res, 200, { ok: true });
        }
        return send(res, 200, { workouts: list.slice(0, 100) });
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
        await writeFile(BODY, JSON.stringify(next));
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

    if (url.pathname === '/api/strava/disconnect' && req.method === 'POST') {
      if (!keyOk(key)) return send(res, 401, { error: 'Wrong or missing app key' });
      await rm(TOKENS, { force: true });
      return send(res, 200, { connected: false });
    }

    send(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error(e);
    send(res, 502, { error: e.message });
  }
});

server.listen(Number(PORT), () => console.log(`API listening on ${PORT}${APP_KEY ? '' : ' (APP_KEY not set: Strava actions disabled)'}`));
