// Routes for the features added after the SparkyFitness comparison (Dec 2026): feature switches, food
// search, saved meals and recipes, nutrients, medicines, fasting, cycle tracking, family sharing, more
// wearables, two-step sign-in and passkeys, the Claude (MCP) connection and translations.
// index.mjs passes in the helpers it already has (per-person documents, sign-in, Home Assistant…).
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { FEATURES, resolveFeatures, cleanFeatures, featureForPath } from './features.mjs';
import { searchFoods, nutrientReport, totals, cleanMeal, mealEntries, mealPortion, parseRecipeHtml, recipeFromPage, NUTRIENTS, cleanItem } from './nutrition.mjs';
import * as meds from './meds.mjs';
import * as fasting from './fasting.mjs';
import * as cycle from './cycle.mjs';
import * as sharing from './sharing.mjs';
import * as wear from './wearables.mjs';
import * as sec from './security.mjs';
import { handleBody } from './mcp.mjs';
import { dailyScores, readiness, calorieTarget, weekSummary, dayKey } from './wellbeing.mjs';

const DAY = 86400_000;
const LANGUAGES = { cy: 'Welsh', fr: 'French', de: 'German', es: 'Spanish', it: 'Italian', pt: 'Portuguese', nl: 'Dutch', pl: 'Polish', ro: 'Romanian', pa: 'Punjabi', ur: 'Urdu', ar: 'Arabic', zh: 'Chinese (Simplified)', hi: 'Hindi', ja: 'Japanese', uk: 'Ukrainian' };

export function makeExtras(d) {
  const { loadDoc, saveDoc, udir, cur, auth, als, send, jsonBody, DATA_DIR, PUBLIC_URL, invalidate } = d;
  const rp = sec.rpFrom(PUBLIC_URL);
  const tickets = sec.makeTickets();
  const features = async () => resolveFeatures(await loadDoc('features', {}));
  const env = (k) => process.env[k] ?? '';
  const asUser = (u, fn) => als.run({ uid: u.id, user: u }, fn);

  // ---------- Small shared actions (used by the routes and by the Claude tools) ----------
  async function addFood(entries) {
    const list = await loadDoc('food', []);
    const times = new Set(entries.map((e) => e.time));
    await saveDoc('food', [...entries, ...list.filter((x) => !times.has(x.time))].slice(0, 20000)); invalidate();
  }
  async function addHabit(e) { const list = await loadDoc('habit', []); await saveDoc('habit', [e, ...list.filter((x) => x.time !== e.time)].slice(0, 20000)); invalidate(); }
  async function addMood(e) { const list = await loadDoc('mood', []); await saveDoc('mood', [e, ...list.filter((x) => x.time !== e.time)].slice(0, 20000)); invalidate(); }
  const dayOf = (iso) => dayKey(Date.parse(iso));
  async function foodDay(day = dayKey(Date.now())) {
    const [food, profile] = await Promise.all([loadDoc('food', []), loadDoc('profile', {})]);
    const entries = food.filter((e) => dayOf(e.time) === day);
    return { day, entries, totals: totals(entries).sum, nutrients: nutrientReport(entries, profile.sex) };
  }
  const loadMeds = async () => ({ items: [], log: [], sent: {}, ...(await loadDoc('meds', {})) });
  const loadFast = async () => ({ ...fasting.emptyFasting(), ...(await loadDoc('fasting', {})) });
  const loadCycle = async () => { const c = await loadDoc('cycle', null); return c ? { ...cycle.emptyCycle(), ...c } : cycle.emptyCycle(); };
  async function medsView(now = Date.now()) {
    const m = await loadMeds();
    return { items: m.items.map((x) => ({ ...x, stockInfo: meds.stockInfo(x) })), today: meds.today(m.items, m.log, now), adherence: meds.adherence(m.items, m.log, 30, now), log: m.log.slice(0, 100) };
  }
  async function searchFood(q) {
    const [log, meals] = await Promise.all([loadDoc('food', []), loadDoc('meals', [])]);
    return searchFoods({ fetchImpl: fetch, q, log, meals, usdaKey: env('USDA_API_KEY') || 'DEMO_KEY' });
  }

  // ---------- Wearables: sync for the current person ----------
  const tokenFile = (p) => `${udir()}/wearable-${p}.json`;
  const loadTok = (p) => readFile(tokenFile(p), 'utf8').then(JSON.parse, () => null);
  const saveTok = async (p, t) => { await mkdir(udir(), { recursive: true }); await writeFile(tokenFile(p), JSON.stringify(t), { mode: 0o600 }); };
  const creds = (p) => ({ clientId: env(wear.OAUTH[p].idKey), clientSecret: env(wear.OAUTH[p].secretKey) });
  async function syncWearables({ only } = {}) {
    const store = await d.loadMetrics();
    store.sync ??= {};
    const now = Date.now(), result = {};
    const since = (p) => { const at = store.sync[p]?.at; return at ? Math.max(Date.parse(at) - 3 * DAY, now - 30 * DAY) : now - 30 * DAY; };
    const run = async (p, fn) => {
      if (only && only !== p) return;
      const t = await loadTok(p);
      if (!t) return;
      try {
        const n = d.mergeAll(store, await fn(t), now);
        store.sync[p] = { at: new Date(now).toISOString(), error: null, points: n };
      } catch (e) { store.sync[p] = { ...store.sync[p], error: String(e.message).slice(0, 200), triedAt: new Date(now).toISOString() }; }
      result[p] = store.sync[p];
    };
    const oauth = async (p, pull) => run(p, async (t) => { const f = await wear.fresh(fetch, p, t, creds(p), now); if (f !== t) await saveTok(p, f); return pull(f.accessToken, since(p), now); });
    await oauth('oura', (tok, s, n) => wear.pullOura(fetch, tok, s, n));
    await oauth('fitbit', (tok, s, n) => wear.pullFitbit(fetch, tok, s, n));
    await oauth('polar', (tok) => wear.pullPolar(fetch, tok));
    await run('intervals', (t) => wear.pullIntervals(fetch, t, since('intervals'), now));
    if (!only || only === 'hevy') {
      const t = await loadTok('hevy');
      if (t) {
        try { const logs = await wear.pullHevy(fetch, t.apiKey); const r = await d.importStrength(logs); store.sync.hevy = { at: new Date(now).toISOString(), error: null, points: r.added }; }
        catch (e) { store.sync.hevy = { ...store.sync.hevy, error: String(e.message).slice(0, 200) }; }
        result.hevy = store.sync.hevy;
      }
    }
    await d.saveMetrics(store);
    return result;
  }

  // ---------- Reminders: medicines due, fast finished, stock low (through Home Assistant, like other alerts) ----------
  async function runReminders(now = Date.now()) {
    const f = await features();
    const profile = await loadDoc('profile', {});
    if (!d.canNotify(profile)) return [];
    const sent = [];
    const tell = async (title, message) => { await d.notify(profile.notifyService, title, message); sent.push(title); };
    if (f.meds && profile.alerts?.meds !== false) {
      const m = await loadMeds();
      for (const dose of meds.dueReminders(m.items, m.log, m.sent, now)) {
        try { await tell(`Time for ${dose.name}`, `${dose.dose ? `${dose.dose}. ` : ''}${dose.withFood ? 'Take it with food. ' : ''}Tap Medicines in the app to mark it taken.`); m.sent[dose.key] = now; } catch (e) { console.error('Meds reminder:', e.message); }
      }
      for (const x of m.items) {
        const s = meds.stockInfo(x), key = `stock:${x.id}:${dayKey(now)}`;
        if (s?.low && x.active && !m.sent[key] && new Date(now).getHours() >= 9) { try { await tell(`${x.name} is running low`, `${s.stock} left${s.daysLeft !== null ? `, about ${s.daysLeft} days` : ''}. Time to reorder.`); m.sent[key] = now; } catch { /* next run */ } }
      }
      // Forget reminder marks older than a week.
      for (const [k, t] of Object.entries(m.sent)) if (now - t > 7 * DAY) delete m.sent[k];
      await saveDoc('meds', m);
    }
    const h = new Date(now).getHours(), qa = profile.quietStart ?? 22, qb = profile.quietEnd ?? 7;
    const quiet = qa > qb ? h >= qa || h < qb : h >= qa && h < qb;
    if (f.fasting && profile.alerts?.fasting !== false) {
      const st = await loadFast();
      const a = st.active;
      if (a && !a.notified && !quiet && now >= Date.parse(a.start) + a.targetH * 3600_000) {
        try { await tell('Fast complete', `You've reached ${a.targetH} hours. End the fast in the app when you eat.`); a.notified = true; await saveDoc('fasting', st); } catch { /* next run */ }
      }
    }
    return sent;
  }

  // ---------- Family sharing: answer as the owner when they shared that part with you ----------
  /** Returns a new request context for X-View-As, or throws a 403. */
  async function viewAs(req, url, who) {
    const target = String(req.headers['x-view-as'] ?? '');
    const me = who?.user;
    if (!me) throw Object.assign(new Error('Sign in to see someone else’s data'), { status: 401 });
    const owner = await auth.findById(target);
    if (!owner) throw Object.assign(new Error('That person isn’t on this app any more'), { status: 404 });
    const [grant, ownerFeatures] = await asUser(owner, async () => [sharing.grantFor(await loadDoc('sharing', {}), me.id), await features()]);
    if (!ownerFeatures.sharing || !sharing.allowed(grant, url.pathname, req.method)) throw Object.assign(new Error(`${owner.name} hasn’t shared this with you`), { status: 403 });
    return { uid: owner.id, user: owner, viewer: me, perms: grant };
  }

  // ---------- Claude connection (MCP tools) ----------
  const num = { type: 'number' };
  const tools = [
    { name: 'get_overview', title: 'Today at a glance', readOnly: true, description: 'Today\'s readiness, recovery, strain and sleep scores, calories eaten against target, water, fasting, medicines due and this week\'s training summary.', inputSchema: { type: 'object', properties: {} },
      run: async () => {
        const f = await features();
        const ctx = await d.gather();
        const out = { date: dayKey(Date.now()), readiness: readiness(ctx), week: weekSummary(ctx) };
        try { const s = dailyScores(ctx); out.scores = { recovery: s.recovery.score, strain: s.strain.score, sleep: s.sleep.score, sleepHours: s.sleep.hours }; } catch { /* no health data */ }
        if (f.food) { const fd = await foodDay(); out.food = { kcal: fd.totals.kcal ?? 0, protein: fd.totals.protein, target: calorieTarget(ctx.profile, ctx.weights.at(-1)?.[1], ctx.goals.find((g) => g.type === 'weight')) ?? null, entries: fd.entries.length }; }
        if (f.water) { const h = (await loadDoc('habit', [])).filter((x) => dayOf(x.time) === out.date); out.drinks = { waterMl: h.filter((x) => x.kind === 'water').reduce((a, x) => a + x.amount, 0), caffeineMg: h.filter((x) => x.kind === 'caffeine').reduce((a, x) => a + x.amount, 0) }; }
        if (f.fasting) out.fasting = fasting.status(await loadFast()).current;
        if (f.meds) out.medicinesToday = (await medsView()).today.map(({ name, dose, time, state }) => ({ name, dose, time, state }));
        return out;
      } },
    { name: 'get_workouts', title: 'Recent workouts', readOnly: true, description: 'Workouts saved in Pulse (bike, treadmill, rower, outdoor, strength) over the last N days.', inputSchema: { type: 'object', properties: { days: { ...num, description: 'How many days back (default 14, max 365)' } } },
      run: async ({ days = 14 }) => { const from = Date.now() - Math.min(365, Math.max(1, days)) * DAY; return { workouts: (await d.loadWorkouts()).filter((w) => Date.parse(w.start) > from).slice(0, 200).map(({ kind, name, start, durationS, distanceM, avgPower, avgHr, kcal, volumeKg, reps }) => ({ kind, name, start, minutes: Math.round((durationS ?? 0) / 60), km: distanceM ? Math.round(distanceM / 100) / 10 : undefined, avgPower, avgHr, kcal, volumeKg, reps })) }; } },
    { name: 'get_health_metrics', title: 'Health metrics', readOnly: true, description: 'Latest values of every health sensor (sleep, HRV, resting heart rate, weight, steps…). Give "sensor" (an id from the list) and "days" to get its daily history.', inputSchema: { type: 'object', properties: { sensor: { type: 'string' }, days: num } },
      run: async ({ sensor, days = 30 }) => {
        const sensors = await d.healthSensors();
        if (!sensor) return { sensors: sensors.map(({ id, name, state, unit, updated, source }) => ({ id, name, value: state, unit, updated, source })) };
        const hist = await d.healthHistory([sensor], Math.min(365, days));
        return { sensor, points: (hist[sensor] ?? []).map(([t, v]) => [new Date(t).toISOString().slice(0, 16), v]) };
      } },
    { name: 'get_food_log', title: 'Food log for a day', readOnly: true, feature: 'food', description: 'Everything logged on a day (default today) with calorie, macro and nutrient totals against UK reference intakes.', inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' } } },
      run: async ({ date }) => foodDay(/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date : undefined) },
    { name: 'search_food', title: 'Search foods', readOnly: true, feature: 'food', description: 'Search the user\'s own foods, saved meals, Open Food Facts and USDA. Results give nutrition per 100 g (and a usual serving where known).', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
      run: async ({ query }) => { const r = await searchFood(query); return { results: r.results.slice(0, 12), errors: r.errors }; } },
    { name: 'log_food', title: 'Log food', feature: 'food', description: 'Add a food to the log. Give calories and macros for the amount eaten (use search_food for per-100 g values and scale by grams), or saved_meal_id to log a saved meal or recipe.', inputSchema: { type: 'object', properties: { name: { type: 'string' }, kcal: num, protein: num, carbs: num, fat: num, fibre: num, sugars: num, satFat: num, salt: num, grams: num, meal: { type: 'string', enum: ['Breakfast', 'Lunch', 'Dinner', 'Snacks'] }, time: { type: 'string', description: 'ISO time, default now' }, saved_meal_id: { type: 'string' }, servings: num } },
      run: async (a) => {
        const time = Number.isFinite(Date.parse(a.time)) ? new Date(a.time).toISOString() : new Date().toISOString();
        if (a.saved_meal_id) {
          const m = (await loadDoc('meals', [])).find((x) => x.id === a.saved_meal_id || x.name.toLowerCase() === String(a.saved_meal_id).toLowerCase());
          if (!m) throw new Error('No saved meal with that id or name');
          const entries = mealEntries(m, { servings: a.servings ?? 1, time, meal: a.meal }); await addFood(entries);
          return { logged: entries.map((e) => `${e.name} ${e.kcal} kcal`) };
        }
        if (!a.name || !(a.kcal >= 0)) throw new Error('Give a name and kcal (or saved_meal_id)');
        const e = { time, source: 'claude', ...cleanItem(a), ...(a.meal ? { meal: a.meal } : {}) };
        await addFood([e]);
        return { logged: `${e.name} ${e.kcal} kcal`, time };
      } },
    { name: 'log_drink', title: 'Log a drink', feature: 'water', description: 'Log water (ml), caffeine (mg) or alcohol (UK units).', inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['water', 'caffeine', 'alcohol'] }, amount: num }, required: ['kind', 'amount'] },
      run: async ({ kind, amount }) => { if (!(amount > 0)) throw new Error('Amount must be above zero'); await addHabit({ time: new Date().toISOString(), kind, amount }); return { logged: `${amount} ${kind === 'water' ? 'ml water' : kind === 'caffeine' ? 'mg caffeine' : 'units alcohol'}` }; } },
    { name: 'log_mood', title: 'Log mood', feature: 'mood', description: 'Today\'s check-in: mood, stress and energy from 1 (low) to 5 (high), with an optional note.', inputSchema: { type: 'object', properties: { mood: { type: 'integer' }, stress: { type: 'integer' }, energy: { type: 'integer' }, note: { type: 'string' } } },
      run: async (a) => { for (const k of ['mood', 'stress', 'energy']) if (a[k] !== undefined && !(a[k] >= 1 && a[k] <= 5)) throw new Error(`${k} is 1 to 5`); await addMood({ time: new Date().toISOString(), mood: a.mood, stress: a.stress, energy: a.energy, note: a.note ? String(a.note).slice(0, 500) : undefined }); return { logged: true }; } },
    { name: 'log_weight', title: 'Log weight', feature: 'body', description: 'Add a weigh-in in kilograms.', inputSchema: { type: 'object', properties: { kg: num, bodyFatPct: num }, required: ['kg'] },
      run: async ({ kg, bodyFatPct }) => { if (!(kg > 20 && kg < 400)) throw new Error('That weight looks wrong (kg)'); await d.addWeighIn({ time: new Date().toISOString(), weightKg: kg, ...(bodyFatPct > 0 ? { fatPct: bodyFatPct } : {}), source: 'claude' }); return { logged: `${kg} kg` }; } },
    { name: 'get_medicines', title: 'Medicines and supplements', readOnly: true, feature: 'meds', description: 'What the user takes, today\'s doses and whether they were taken, 30-day adherence and stock.', inputSchema: { type: 'object', properties: {} }, run: () => medsView() },
    { name: 'log_medicine_dose', title: 'Mark a dose taken', feature: 'meds', description: 'Mark a medicine or supplement as taken (or skipped). Give its name; for a scheduled dose today, the nearest due dose is used.', inputSchema: { type: 'object', properties: { name: { type: 'string' }, status: { type: 'string', enum: ['taken', 'skipped'] } }, required: ['name'] },
      run: async ({ name, status = 'taken' }) => {
        const m = await loadMeds();
        const item = m.items.find((x) => x.name.toLowerCase() === String(name).toLowerCase()) ?? m.items.find((x) => x.name.toLowerCase().includes(String(name).toLowerCase()));
        if (!item) throw new Error(`No medicine called ${name}. Known: ${m.items.map((x) => x.name).join(', ') || 'none'}`);
        const open = meds.today(m.items, m.log).filter((x) => x.medId === item.id && !['taken', 'skipped'].includes(x.state)).sort((a, b) => Math.abs(a.at - Date.now()) - Math.abs(b.at - Date.now()))[0];
        const e = meds.logDose(m, { medId: item.id, key: open?.key, status });
        await saveDoc('meds', m);
        return { logged: `${item.name} ${status}${open ? ` (${open.time} dose)` : ''}`, at: e.time };
      } },
    { name: 'fasting', title: 'Fasting timer', feature: 'fasting', description: 'See the fasting timer, or start or end a fast. action: status (default), start (target_hours, default 16) or end.', inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['status', 'start', 'end'] }, target_hours: num } },
      run: async ({ action = 'status', target_hours }) => {
        const st = await loadFast();
        if (action === 'start') { fasting.start(st, { targetH: target_hours }); await saveDoc('fasting', st); }
        if (action === 'end') { const done = fasting.stop(st); await saveDoc('fasting', st); return { ended: done, ...fasting.status(st) }; }
        return fasting.status(st);
      } },
    { name: 'get_week_plan', title: 'This week\'s training plan', readOnly: true, feature: 'week', description: 'The My week training plan with each session, and which are done.', inputSchema: { type: 'object', properties: {} },
      run: async () => { const [plan, plans] = await Promise.all([loadDoc('weekplan', null), loadDoc('plans', {})]); return { sessions: plan?.cache ?? [], done: plans.week ?? [], goal: plan?.goal ?? null }; } },
    { name: 'get_cycle', title: 'Cycle', readOnly: true, feature: 'cycle', description: 'Cycle day, phase, next period and fertile window predictions, with training notes for the phase.', inputSchema: { type: 'object', properties: {} }, run: async () => cycle.predict(await loadCycle()) },
    { name: 'log_cycle_day', title: 'Log cycle day', feature: 'cycle', description: `Log a day's period flow (${cycle.FLOWS.join(', ')}) and symptoms (${cycle.SYMPTOMS.join(', ')}).`, inputSchema: { type: 'object', properties: { day: { type: 'string', description: 'YYYY-MM-DD, default today' }, flow: { type: 'string', enum: cycle.FLOWS }, symptoms: { type: 'array', items: { type: 'string' } }, note: { type: 'string' } } },
      run: async (a) => { const c = await loadCycle(); cycle.logDay(c, { ...a, day: a.day ?? dayKey(Date.now()) }); await saveDoc('cycle', c); return cycle.predict(c); } },
    { name: 'get_blood_tests', title: 'Blood test results', readOnly: true, feature: 'doctor', description: 'Saved blood test reports and marker trends.', inputSchema: { type: 'object', properties: {} },
      run: async () => ({ reports: (await loadDoc('labs', [])).map(({ takenOn, lab, markers }) => ({ takenOn, lab, markers })) }) },
  ];

  // ---------- Routes ----------
  async function handle(req, res, url, who, isAdmin) {
    const p = url.pathname;
    if (!p.startsWith('/api/')) return false;

    // Claude connection: POST JSON-RPC. The key comes from Authorization: Bearer or the URL (/api/mcp/<key>).
    if (p === '/api/mcp' || p.startsWith('/api/mcp/')) {
      const origin = req.headers.origin;
      if (origin && origin !== rp.origin) return send(res, 403, { error: 'Origin not allowed' }), true;
      if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); res.end(); return true; }
      if (!who) { res.writeHead(401, { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' }); res.end(JSON.stringify({ error: 'Make a Claude key in Settings > Claude connection' })); return true; }
      const f = await features();
      if (!f.mcp) return send(res, 403, { error: 'The Claude connection is turned off in Settings > Features' }), true;
      const body = await jsonBody(req, 1024 * 1024).catch(() => null);
      if (!body) return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }), true;
      const [status, out] = await handleBody(body, { tools, featureOn: (id) => f[id] !== false });
      if (!out) { res.writeHead(status); res.end(); return true; }
      return send(res, status, out), true;
    }

    // Translations are shared (they're the app's words, not anyone's data) and cached on the server.
    if (p === '/api/translate/languages') return send(res, 200, { languages: LANGUAGES, ai: d.aiConfigured() }), true;

    if (p.startsWith('/api/auth/') ) return authExtras(req, res, url, who, isAdmin);
    // Fitbit/Oura/Polar send people back here after they sign in (no session header on that hop).
    const cb = p.match(/^\/api\/(oura|fitbit|polar)\/callback$/);
    if (cb) return oauthCallback(req, res, url, cb[1]);

    if (!who) return false; // index.mjs answers "Please sign in" for the rest
    const fid = featureForPath(p);
    if (fid) { const f = await features(); if (!f[fid]) return send(res, 403, { error: 'This feature is turned off in Settings > Features', feature: fid }), true; }

    if (p === '/api/features') {
      if (req.method === 'PUT') { const cur0 = await loadDoc('features', {}); await saveDoc('features', { ...cur0, ...cleanFeatures(await jsonBody(req)) }); }
      return send(res, 200, { features: FEATURES, on: await features() }), true;
    }

    // ----- Food: search, nutrients, meals and recipes -----
    if (p === '/api/food/search') return send(res, 200, await searchFood(url.searchParams.get('q'))), true;
    if (p === '/api/food/day') return send(res, 200, await foodDay(/^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') ?? '') ? url.searchParams.get('date') : undefined)), true;
    if (p === '/api/food/nutrients-info') return send(res, 200, { nutrients: NUTRIENTS }), true;
    if (p === '/api/food/meals') {
      const list = await loadDoc('meals', []);
      if (req.method === 'POST') { const m = cleanMeal(await jsonBody(req, 512 * 1024), randomUUID()); await saveDoc('meals', [...list, m].slice(-300)); return send(res, 200, { meal: { ...m, portion: mealPortion(m, 1) } }), true; }
      return send(res, 200, { meals: list.sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0) || a.name.localeCompare(b.name)).map((m) => ({ ...m, portion: mealPortion(m, 1) })) }), true;
    }
    const mm = p.match(/^\/api\/food\/meals\/([\w-]+)(\/log)?$/);
    if (mm) {
      const list = await loadDoc('meals', []);
      const i = list.findIndex((x) => x.id === mm[1]);
      if (i < 0) return send(res, 404, { error: 'That meal has gone' }), true;
      if (mm[2] && req.method === 'POST') {
        const b = await jsonBody(req);
        const entries = mealEntries(list[i], { servings: b.servings, time: Number.isFinite(Date.parse(b.time)) ? b.time : new Date().toISOString(), meal: b.meal });
        await addFood(entries);
        list[i] = { ...list[i], uses: (list[i].uses ?? 0) + 1 }; await saveDoc('meals', list);
        return send(res, 200, { entries }), true;
      }
      if (req.method === 'PUT') { list[i] = cleanMeal({ ...(await jsonBody(req, 512 * 1024)), created: list[i].created, uses: list[i].uses }, list[i].id); await saveDoc('meals', list); return send(res, 200, { meal: list[i] }), true; }
      if (req.method === 'DELETE') { list.splice(i, 1); await saveDoc('meals', list); return send(res, 200, { ok: true }), true; }
    }
    if (p === '/api/food/recipe-import' && req.method === 'POST') {
      const b = await jsonBody(req);
      let page;
      try { page = new URL(String(b.url ?? '')); } catch { return send(res, 400, { error: 'Paste the full web address of the recipe' }), true; }
      if (!/^https?:$/.test(page.protocol) || /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(page.hostname)) return send(res, 400, { error: 'That address can’t be read' }), true;
      const r = await fetch(page, { headers: { 'User-Agent': 'Mozilla/5.0 (PulseFitness recipe import)', Accept: 'text/html' }, signal: AbortSignal.timeout(15000), redirect: 'follow' }).catch(() => null);
      if (!r?.ok) return send(res, 502, { error: `Couldn’t open that page${r ? ` (${r.status})` : ''}` }), true;
      const html = (await r.text()).slice(0, 3_000_000);
      const parsed = parseRecipeHtml(html);
      if (!parsed) return send(res, 422, { error: 'No recipe found on that page. Build it from ingredients instead.' }), true;
      const exact = recipeFromPage(parsed, page.href);
      if (exact) return send(res, 200, { recipe: exact, from: 'page' }), true;
      if (!d.aiConfigured() || !parsed.ingredients.length) return send(res, 200, { recipe: { kind: 'recipe', name: parsed.name, servings: parsed.servings, url: page.href, note: parsed.ingredients.join('\n'), items: [] }, from: 'none', message: 'The page has no nutrition. Add the ingredients from search below.' }), true;
      const est = await d.recipeEstimate(parsed);
      return send(res, 200, { recipe: { kind: 'recipe', name: parsed.name, servings: parsed.servings, url: page.href, note: [est.note, ...parsed.ingredients].filter(Boolean).join('\n'), items: est.items }, from: 'ai' }), true;
    }

    // ----- Medicines -----
    if (p === '/api/meds' && req.method === 'GET') return send(res, 200, await medsView()), true;
    if (p === '/api/meds/items' && req.method === 'POST') { const m = await loadMeds(); const it = meds.cleanMed(await jsonBody(req), randomUUID()); m.items.push(it); await saveDoc('meds', m); return send(res, 200, await medsView()), true; }
    const mi = p.match(/^\/api\/meds\/items\/([\w-]+)$/);
    if (mi) {
      const m = await loadMeds(); const i = m.items.findIndex((x) => x.id === mi[1]);
      if (i < 0) return send(res, 404, { error: 'Not found' }), true;
      if (req.method === 'PUT') m.items[i] = meds.cleanMed({ ...(await jsonBody(req)), created: m.items[i].created }, m.items[i].id);
      else if (req.method === 'DELETE') m.items.splice(i, 1);
      await saveDoc('meds', m); return send(res, 200, await medsView()), true;
    }
    if (p === '/api/meds/log' && req.method === 'POST') { const m = await loadMeds(); meds.logDose(m, await jsonBody(req)); await saveDoc('meds', m); return send(res, 200, await medsView()), true; }
    const ml = p.match(/^\/api\/meds\/log\/([\w.:-]+)$/);
    if (ml && req.method === 'DELETE') { const m = await loadMeds(); meds.undoDose(m, ml[1]); await saveDoc('meds', m); return send(res, 200, await medsView()), true; }

    // ----- Fasting -----
    if (p.startsWith('/api/fasting')) {
      const st = await loadFast();
      if (p === '/api/fasting/start' && req.method === 'POST') { fasting.start(st, await jsonBody(req)); await saveDoc('fasting', st); }
      else if (p === '/api/fasting/stop' && req.method === 'POST') { fasting.stop(st, await jsonBody(req)); await saveDoc('fasting', st); }
      else if (p === '/api/fasting/cancel' && req.method === 'POST') { st.active = null; await saveDoc('fasting', st); }
      else if (p === '/api/fasting/target' && req.method === 'PUT') { const b = await jsonBody(req); st.targetH = Math.min(72, Math.max(1, Number(b.targetH) || 16)); if (st.active) st.active.targetH = st.targetH; await saveDoc('fasting', st); }
      else if (p === '/api/fasting/history' && req.method === 'DELETE') { st.history = st.history.filter((x) => x.start !== url.searchParams.get('start')); await saveDoc('fasting', st); }
      else if (p !== '/api/fasting') return send(res, 404, { error: 'Not found' }), true;
      return send(res, 200, fasting.status(st)), true;
    }

    // ----- Cycle -----
    if (p.startsWith('/api/cycle')) {
      const c = await loadCycle();
      if (p === '/api/cycle/day' && req.method === 'POST') { cycle.logDay(c, await jsonBody(req)); await saveDoc('cycle', c); }
      else if (p === '/api/cycle/settings' && req.method === 'PUT') { const b = await jsonBody(req); c.settings = { cycleLen: Math.min(60, Math.max(15, Number(b.cycleLen) || 28)), periodLen: Math.min(10, Math.max(1, Number(b.periodLen) || 5)) }; await saveDoc('cycle', c); }
      else if (p !== '/api/cycle') return send(res, 404, { error: 'Not found' }), true;
      return send(res, 200, { days: c.days, settings: c.settings, prediction: cycle.predict(c), patterns: cycle.symptomPatterns(c), flows: cycle.FLOWS, symptoms: cycle.SYMPTOMS, phases: cycle.PHASES }), true;
    }

    // ----- Family sharing -----
    if (p.startsWith('/api/sharing')) {
      const me = cur();
      if (!me) return send(res, 409, { error: 'Sharing needs accounts. Set them up in Settings > Accounts first.' }), true;
      const users = await auth.loadUsers();
      const sm = p.match(/^\/api\/sharing\/([\w-]+)$/);
      if (sm && req.method === 'PUT') {
        if (sm[1] === me.id || !users.some((u) => u.id === sm[1])) return send(res, 400, { error: 'Pick someone else on the app' }), true;
        await saveDoc('sharing', sharing.setGrant(await loadDoc('sharing', {}), sm[1], (await jsonBody(req)).perms));
      } else if (p !== '/api/sharing') return send(res, 404, { error: 'Not found' }), true;
      const mine = await loadDoc('sharing', { grants: [] });
      const withMe = [];
      for (const u of users) {
        if (u.id === me.id) continue;
        const [grant, f] = await asUser(u, async () => [sharing.grantFor(await loadDoc('sharing', {}), me.id), await features()]);
        if (grant && f.sharing) withMe.push({ from: { id: u.id, name: u.name }, perms: grant, features: f });
      }
      const nameOf = (id) => users.find((u) => u.id === id)?.name ?? 'Former member';
      return send(res, 200, { categories: sharing.CATEGORIES, people: users.filter((u) => u.id !== me.id).map((u) => ({ id: u.id, name: u.name })), mine: (mine.grants ?? []).map((g) => ({ ...g, name: nameOf(g.to) })), withMe }), true;
    }

    // ----- More wearables -----
    if (p === '/api/wearables/status') {
      const store = await d.loadMetrics();
      const out = {};
      for (const pr of ['oura', 'fitbit', 'polar', 'intervals', 'hevy']) {
        const t = await loadTok(pr);
        out[pr] = { connected: !!t, available: wear.OAUTH[pr] ? Boolean(creds(pr).clientId && creds(pr).clientSecret) : true, at: store.sync?.[pr]?.at ?? null, error: store.sync?.[pr]?.error ?? null, ...(wear.OAUTH[pr] ? { dev: wear.OAUTH[pr].dev } : {}) };
      }
      return send(res, 200, { providers: out, callbackBase: `${PUBLIC_URL}/api` }), true;
    }
    if (p === '/api/wearables/sync' && req.method === 'POST') { const only = url.searchParams.get('source') ?? undefined; return send(res, 200, await syncWearables({ only })), true; }
    const wc = p.match(/^\/api\/(oura|fitbit|polar)\/(connect|disconnect)$/);
    if (wc) {
      const pr = wc[1];
      if (wc[2] === 'disconnect') { await rm(tokenFile(pr), { force: true }); const m = await d.loadMetrics(); delete m.sync?.[pr]; await d.saveMetrics(m); return send(res, 200, { ok: true }), true; }
      const c = creds(pr);
      if (!c.clientId || !c.clientSecret) return send(res, 409, { error: `${wear.OAUTH[pr].label} isn’t set up on the server yet. An admin adds its client ID and secret in Settings > Connections.` }), true;
      const state = randomBytes(16).toString('hex'), verifier = randomBytes(32).toString('base64url');
      d.pendingStates.set(state, { exp: Date.now() + 10 * 60_000, uid: cur()?.id ?? null, kind: pr, verifier });
      return send(res, 200, { url: wear.authorizeUrl(pr, { clientId: c.clientId, redirectUri: `${PUBLIC_URL}/api/${pr}/callback`, state, codeChallenge: createHash('sha256').update(verifier).digest('base64url') }) }), true;
    }
    const wk = p.match(/^\/api\/(intervals|hevy)\/key$/);
    if (wk && req.method === 'PUT') {
      const b = await jsonBody(req);
      if (!b.apiKey) { await rm(tokenFile(wk[1]), { force: true }); return send(res, 200, { ok: true }), true; }
      const t = { apiKey: String(b.apiKey).trim().slice(0, 200), ...(wk[1] === 'intervals' ? { athleteId: String(b.athleteId ?? '0').trim().slice(0, 20) || '0' } : {}) };
      await saveTok(wk[1], t);
      return send(res, 200, await syncWearables({ only: wk[1] })), true;
    }

    // ----- Translations -----
    if (p === '/api/translate' && req.method === 'POST') {
      const b = await jsonBody(req, 512 * 1024);
      const lang = String(b.lang ?? '');
      if (!LANGUAGES[lang]) return send(res, 400, { error: 'Unknown language' }), true;
      const file = `${DATA_DIR}/i18n/${lang}.json`;
      const cache = await readFile(file, 'utf8').then(JSON.parse, () => ({}));
      const wanted = [...new Set((Array.isArray(b.strings) ? b.strings : []).map((s) => String(s).slice(0, 400)).filter((s) => s.trim()))].slice(0, 400);
      const missing = wanted.filter((s) => cache[s] === undefined);
      if (missing.length && d.aiConfigured()) {
        for (let i = 0; i < missing.length; i += 80) {
          const part = missing.slice(i, i + 80);
          try { const out = await d.translateStrings(LANGUAGES[lang], part); part.forEach((s, k) => { cache[s] = out[k]; }); } catch (e) { console.error('Translate:', e.message); break; }
        }
        await mkdir(`${DATA_DIR}/i18n`, { recursive: true }); await writeFile(file, JSON.stringify(cache));
      }
      return send(res, 200, { lang, translations: Object.fromEntries(wanted.filter((s) => cache[s] !== undefined).map((s) => [s, cache[s]])), ai: d.aiConfigured() }), true;
    }
    if (p === '/api/translate/all' && req.method === 'GET') {
      const lang = url.searchParams.get('lang') ?? '';
      if (!LANGUAGES[lang]) return send(res, 400, { error: 'Unknown language' }), true;
      return send(res, 200, { translations: await readFile(`${DATA_DIR}/i18n/${lang}.json`, 'utf8').then(JSON.parse, () => ({})) }), true;
    }
    return false;
  }

  async function oauthCallback(req, res, url, pr) {
    const state = url.searchParams.get('state') ?? '';
    const pend = d.pendingStates.get(state);
    d.pendingStates.delete(state);
    if (!pend || pend.exp < Date.now() || pend.kind !== pr) return d.redirect(res, `/?${pr}=expired#/settings`), true;
    if (!url.searchParams.get('code')) return d.redirect(res, `/?${pr}=denied#/settings`), true;
    const u = pend.uid ? await auth.findById(pend.uid) : null;
    try {
      await als.run(u ? { uid: u.id, user: u } : {}, async () => {
        const t = await wear.exchange(fetch, pr, { ...creds(pr), code: url.searchParams.get('code'), redirectUri: `${PUBLIC_URL}/api/${pr}/callback`, codeVerifier: pr === 'fitbit' ? pend.verifier : undefined });
        if (pr === 'polar') await wear.registerPolar(fetch, t.accessToken, u?.id ?? 'owner');
        await saveTok(pr, t);
        await syncWearables({ only: pr });
      });
    } catch (e) { console.error(`${pr} link:`, e.message); return d.redirect(res, `/?${pr}=failed#/settings`), true; }
    return d.redirect(res, `/?${pr}=connected#/settings`), true;
  }

  // ---------- Two-step sign-in and passkeys ----------
  async function authExtras(req, res, url, who) {
    const p = url.pathname;
    // Second step of a password sign-in: a code from the authenticator app or a recovery code.
    if (p === '/api/auth/login/2fa' && req.method === 'POST') {
      const b = await jsonBody(req);
      if (d.tooMany(d.clientIp(req))) return send(res, 429, { error: 'Too many attempts. Wait 15 minutes.' }), true;
      const uid = tickets.peek(b.ticket);
      const u = uid && await auth.findById(uid);
      if (!u) return send(res, 401, { error: 'That took too long. Sign in again.' }), true;
      const step = sec.checkTotp(u.totp?.secret, b.code, { lastStep: u.totp?.lastStep ?? -1 });
      if (step !== null) await auth.setSecurity(u.id, { totp: { ...u.totp, lastStep: step } });
      else {
        const left = sec.useRecoveryCode(u.recovery, b.code);
        if (!left) return send(res, 401, { error: 'That code didn’t work' }), true;
        await auth.setSecurity(u.id, { recovery: left });
      }
      tickets.take(b.ticket);
      await auth.startSession(res, u.id);
      return send(res, 200, { user: auth.publicUser(u) }), true;
    }
    // Passkey sign-in (no password needed).
    if (p === '/api/auth/passkey/options' && req.method === 'POST') {
      const opts = await sec.passkeyLoginOptions(rp);
      return send(res, 200, { options: opts, ticket: tickets.put({ challenge: opts.challenge }) }), true;
    }
    if (p === '/api/auth/passkey/login' && req.method === 'POST') {
      const b = await jsonBody(req, 64 * 1024);
      if (d.tooMany(d.clientIp(req))) return send(res, 429, { error: 'Too many attempts. Wait 15 minutes.' }), true;
      const t = tickets.take(b.ticket);
      if (!t) return send(res, 401, { error: 'That took too long. Try again.' }), true;
      const u = await auth.findByPasskey(String(b.response?.id ?? ''));
      const pk = u?.passkeys?.find((x) => x.id === b.response?.id);
      if (!pk) return send(res, 401, { error: 'This passkey isn’t linked to an account here' }), true;
      const counter = await sec.passkeyLoginVerify(rp, b.response, t.challenge, pk);
      await auth.setSecurity(u.id, { passkeys: u.passkeys.map((x) => (x.id === pk.id ? { ...x, counter, lastUsed: new Date().toISOString() } : x)) });
      await auth.startSession(res, u.id);
      return send(res, 200, { user: auth.publicUser(u) }), true;
    }
    const me = who?.user;
    if (!me) return false;
    const fresh = () => auth.findById(me.id);
    if (p === '/api/auth/security' && req.method === 'GET') {
      const u = await fresh();
      return send(res, 200, { twoFactor: !!u.totp?.enabled, recoveryLeft: (u.recovery ?? []).length, passkeys: (u.passkeys ?? []).map(({ id, label, created, lastUsed, backedUp }) => ({ id, label, created, lastUsed: lastUsed ?? null, backedUp: !!backedUp })) }), true;
    }
    if (p === '/api/auth/2fa/setup' && req.method === 'POST') {
      const secret = sec.newTotpSecret();
      await auth.setSecurity(me.id, { totpPending: { secret, at: Date.now() } });
      return send(res, 200, { secret, url: sec.otpauthUrl(secret, me.email) }), true;
    }
    if (p === '/api/auth/2fa/enable' && req.method === 'POST') {
      const u = await fresh(), b = await jsonBody(req);
      const pend = u.totpPending;
      if (!pend || Date.now() - pend.at > 30 * 60_000) return send(res, 400, { error: 'Start again: the set-up code expired' }), true;
      const step = sec.checkTotp(pend.secret, b.code);
      if (step === null) return send(res, 400, { error: 'That code didn’t match. Check the time on your phone and try the newest code.' }), true;
      const rc = sec.newRecoveryCodes();
      await auth.setSecurity(me.id, { totp: { secret: pend.secret, enabled: true, lastStep: step, at: new Date().toISOString() }, totpPending: null, recovery: rc.hashes });
      return send(res, 200, { recoveryCodes: rc.codes }), true;
    }
    if (p === '/api/auth/2fa/recovery' && req.method === 'POST') {
      const u = await fresh();
      if (!u.totp?.enabled) return send(res, 400, { error: 'Turn on two-step sign-in first' }), true;
      const rc = sec.newRecoveryCodes(); await auth.setSecurity(me.id, { recovery: rc.hashes });
      return send(res, 200, { recoveryCodes: rc.codes }), true;
    }
    if (p === '/api/auth/2fa/disable' && req.method === 'POST') {
      const u = await fresh(), b = await jsonBody(req);
      if (!(await d.checkPassword(String(b.password ?? ''), u.pw))) return send(res, 401, { error: 'Your password is wrong' }), true;
      await auth.setSecurity(me.id, { totp: null, recovery: null, totpPending: null });
      return send(res, 200, { ok: true }), true;
    }
    if (p === '/api/auth/passkeys/options' && req.method === 'POST') {
      const opts = await sec.passkeyRegisterOptions(rp, await fresh());
      return send(res, 200, { options: opts, ticket: tickets.put({ challenge: opts.challenge, uid: me.id }) }), true;
    }
    if (p === '/api/auth/passkeys' && req.method === 'POST') {
      const b = await jsonBody(req, 64 * 1024);
      const t = tickets.take(b.ticket);
      if (!t || t.uid !== me.id) return send(res, 400, { error: 'That took too long. Try again.' }), true;
      const pk = await sec.passkeyRegisterVerify(rp, b.response, t.challenge);
      const u = await fresh();
      await auth.setSecurity(me.id, { passkeys: [...(u.passkeys ?? []).filter((x) => x.id !== pk.id), { ...pk, label: String(b.label ?? '').trim().slice(0, 40) || 'Passkey', created: new Date().toISOString() }].slice(-10) });
      return send(res, 200, { ok: true }), true;
    }
    const pkm = p.match(/^\/api\/auth\/passkeys\/([\w-]+)$/);
    if (pkm && req.method === 'DELETE') {
      const u = await fresh();
      await auth.setSecurity(me.id, { passkeys: (u.passkeys ?? []).filter((x) => x.id !== pkm[1]) });
      return send(res, 200, { ok: true }), true;
    }
    return false;
  }

  return { handle, viewAs, runReminders, syncWearables, tickets, tools };
}
