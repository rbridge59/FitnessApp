import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module from the server
import { resolveFeatures, cleanFeatures, featureForPath, DEFAULTS } from '../../server/features.mjs';
// @ts-expect-error plain JS module from the server
import { offPer100, usdaPer100, scale, nutrientReport, searchMine, cleanMeal, mealEntries, mealPortion, parseRecipeHtml, recipeFromPage, searchFoods } from '../../server/nutrition.mjs';
// @ts-expect-error plain JS module from the server
import * as meds from '../../server/meds.mjs';
// @ts-expect-error plain JS module from the server
import * as fasting from '../../server/fasting.mjs';
// @ts-expect-error plain JS module from the server
import * as cycle from '../../server/cycle.mjs';
// @ts-expect-error plain JS module from the server
import { allowed, setGrant, grantFor, categoryFor } from '../../server/sharing.mjs';
// @ts-expect-error plain JS module from the server
import { base32Encode, base32Decode, totpAt, checkTotp, newRecoveryCodes, useRecoveryCode, makeTickets } from '../../server/security.mjs';
// @ts-expect-error plain JS module from the server
import { handleRpc, handleBody, checkArgs } from '../../server/mcp.mjs';
// @ts-expect-error plain JS module from the server
import { parseOura, parseFitbit, parsePolar, parseIntervals, hevyToLogs, authorizeUrl } from '../../server/wearables.mjs';
// @ts-expect-error plain JS module from the server
import { CATALOG } from '../../server/devices.mjs';
// @ts-expect-error plain JS module from the server
import { pickSensors } from '../../server/wellbeing.mjs';
import { translatable } from '../i18n';

const H = 3600_000, DAY = 24 * H;
const at = (y: number, m: number, d: number, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();

describe('feature switches', () => {
  it('fills in defaults and ignores unknown keys', () => {
    const f = resolveFeatures({ darts: false, nonsense: true, food: 'no' });
    expect(f.darts).toBe(false);
    expect(f.food).toBe(true);
    expect(f.cycle).toBe(false); // off until switched on
    expect('nonsense' in f).toBe(false);
    expect(cleanFeatures({ meds: false, x: true })).toEqual({ meds: false });
    expect(Object.keys(DEFAULTS).length).toBeGreaterThan(30);
  });
  it('maps API paths to the feature that owns them', () => {
    expect(featureForPath('/api/meds/log')).toBe('meds');
    expect(featureForPath('/api/food/meals/abc/log')).toBe('recipes');
    expect(featureForPath('/api/food/search')).toBe(null);
    expect(featureForPath('/api/oura/connect')).toBe('wearables');
  });
});

describe('nutrition', () => {
  it('reads Open Food Facts nutriments, converting units', () => {
    const p = offPer100({ 'energy-kcal_100g': 250, proteins_100g: 10, carbohydrates_100g: 30, fat_100g: 9, fiber_100g: 6, sodium_100g: 0.4, calcium_100g: 0.12, 'vitamin-d_100g': 0.0000025 });
    expect(p).toMatchObject({ kcal: 250, protein: 10, fibre: 6, salt: 1, calcium: 120 });
    expect(p.vitD).toBeCloseTo(2.5);
  });
  it('reads USDA nutrients by number', () => {
    const p = usdaPer100([{ nutrientNumber: '957', value: 89 }, { nutrientNumber: '203', value: 1.1 }, { nutrientNumber: '307', value: 1 }, { nutrientNumber: '306', value: 358 }, { nutrientNumber: '401', value: 8.7 }]);
    expect(p).toMatchObject({ kcal: 89, protein: 1.1, potassium: 358, vitC: 8.7 });
    expect(p.salt).toBeCloseTo(0.0025);
  });
  it('scales per 100 g and reports against UK reference intakes', () => {
    expect(scale({ kcal: 89, protein: 1.1, potassium: 358 }, 120)).toEqual({ kcal: 107, protein: 1.32, potassium: 429.6 });
    const r = nutrientReport([{ name: 'A', kcal: 100, fibre: 15, salt: 7 }, { name: 'B', kcal: 50 }], 'female');
    const fibre = r.find((x: { key: string }) => x.key === 'fibre');
    expect(fibre).toMatchObject({ value: 15, target: 30, pct: 50, coverage: 50, kind: 'aim' });
    expect(r.find((x: { key: string }) => x.key === 'salt')).toMatchObject({ kind: 'max', pct: 117 });
    expect(r.find((x: { key: string }) => x.key === 'iron').target).toBe(14.8);
  });
  it('finds your own foods first, one per name, with per-100 g where grams are known', () => {
    const log = [{ name: 'Greek yoghurt', kcal: 130, protein: 10, grams: 100, time: '2' }, { name: 'Greek yoghurt', kcal: 260, grams: 200, time: '1' }, { name: 'Toast', kcal: 90, time: '0' }];
    const r = searchMine(log, 'greek');
    expect(r).toHaveLength(1);
    expect(r[0].per100).toMatchObject({ kcal: 130, protein: 10 });
  });
  it('builds saved meals and recipes and logs them', () => {
    const meal = cleanMeal({ name: 'Porridge', items: [{ name: 'Oats', grams: 50, kcal: 190, fibre: 5 }, { name: 'Milk', kcal: 94 }] }, 'm1', '2026-01-01T00:00:00Z');
    const e = mealEntries(meal, { servings: 2, time: '2026-12-18T08:00:00Z', meal: 'Breakfast' });
    expect(e.map((x: { kcal: number }) => x.kcal)).toEqual([380, 188]);
    expect(new Set(e.map((x: { time: string }) => x.time)).size).toBe(2);
    const rec = cleanMeal({ kind: 'recipe', name: 'Chilli', servings: 4, items: [{ name: 'All', kcal: 2000, protein: 160 }] }, 'r1');
    expect(mealPortion(rec, 1)).toMatchObject({ kcal: 500, protein: 40 });
    expect(mealEntries(rec, { servings: 1.5, time: '2026-12-18T19:00:00Z' })[0]).toMatchObject({ name: 'Chilli (1.5 servings)', kcal: 750 });
    expect(() => cleanMeal({ name: 'x', items: [] }, 'e')).toThrow();
  });
  it('imports a schema.org recipe with nutrition', () => {
    const html = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":["Recipe"],"name":"Veg chilli","recipeYield":["4 servings"],"recipeIngredient":["1 onion","400g beans"],"nutrition":{"calories":"420 kcal","proteinContent":"18 g","fatContent":"9g","sodiumContent":"600 mg"}}]}</script>`;
    const p = parseRecipeHtml(html);
    expect(p).toMatchObject({ name: 'Veg chilli', servings: 4, ingredients: ['1 onion', '400g beans'] });
    expect(p.perServing.salt).toBeCloseTo(1.5);
    const r = recipeFromPage(p, 'https://x');
    expect(r.items[0].kcal).toBe(1680);
    expect(parseRecipeHtml('<html></html>')).toBe(null);
  });
  it('keeps searching when one food database fails', async () => {
    const fetchImpl = async (url: string) => {
      if (url.includes('openfoodfacts')) return { ok: false, status: 503 };
      return { ok: true, json: async () => ({ foods: [{ fdcId: 1, description: 'BANANAS, RAW', foodNutrients: [{ nutrientNumber: '208', value: 89 }] }] }) };
    };
    const r = await searchFoods({ fetchImpl, q: 'banana', log: [], meals: [{ id: 'm', name: 'Banana smoothie', items: [{ name: 'x', kcal: 200 }], servings: 1 }] });
    expect(r.results.map((x: { source: string }) => x.source)).toEqual(['meal', 'usda']);
    expect(r.results[1].name).toBe('Bananas, raw');
    expect(r.errors[0]).toMatch(/Open Food Facts/);
  });
});

describe('medicines', () => {
  const state = () => ({ items: [meds.cleanMed({ name: 'Vit D', times: ['08:00', '20:00'], stock: 10, created: '2026-01-01T00:00:00Z' }, 'd'), meds.cleanMed({ name: 'Statin', times: ['21:00'], days: [0, 2, 4], created: '2026-01-01T00:00:00Z' }, 's')], log: [] as { id?: string; key?: string; status: string }[], sent: {} });
  it('schedules doses by weekday and gives each a state', () => {
    const s = state();
    const mon = at(2026, 12, 14, 9); // a Monday, 9 am
    const t = meds.today(s.items, s.log, mon);
    expect(t.map((d: { name: string; time: string; state: string }) => `${d.name} ${d.time} ${d.state}`)).toEqual(['Vit D 08:00 due', 'Vit D 20:00 later', 'Statin 21:00 later']);
    expect(meds.today(s.items, s.log, at(2026, 12, 15, 11)).map((d: { state: string }) => d.state)).toEqual(['missed', 'later']); // Tuesday: no statin
  });
  it('logs doses, uses stock and puts it back on undo', () => {
    const s = state();
    const key = `d@2026-12-14T08:00`;
    const e = meds.logDose(s, { medId: 'd', key, status: 'taken' }, at(2026, 12, 14, 8, 5));
    expect(s.items[0].stock).toBe(9);
    meds.logDose(s, { medId: 'd', key, status: 'skipped' }, at(2026, 12, 14, 8, 6));
    expect(s.items[0].stock).toBe(10);
    expect(s.log).toHaveLength(1);
    meds.logDose(s, { medId: 'd', key, status: 'taken' }, at(2026, 12, 14, 8, 7));
    meds.undoDose(s, s.log[0].id);
    expect(s.items[0].stock).toBe(10);
    expect(e.status).toBe('taken');
  });
  it('reminds once when a dose comes due, and warns on low stock', () => {
    const s = state();
    const now = at(2026, 12, 14, 8, 10);
    expect(meds.dueReminders(s.items, s.log, {}, now).map((d: { key: string }) => d.key)).toEqual(['d@2026-12-14T08:00']);
    expect(meds.dueReminders(s.items, s.log, { 'd@2026-12-14T08:00': now }, now)).toEqual([]);
    expect(meds.stockInfo(s.items[0])).toEqual({ stock: 10, daysLeft: 5, low: true });
  });
  it('works out adherence', () => {
    const s = state();
    const now = at(2026, 12, 14, 22);
    meds.logDose(s, { medId: 'd', key: 'd@2026-12-14T08:00' }, now);
    meds.logDose(s, { medId: 's', key: 's@2026-12-14T21:00' }, now);
    const a = meds.adherence(s.items, s.log, 1, now);
    expect(a).toMatchObject({ due: 3, taken: 2, pct: 67 });
  });
});

describe('fasting', () => {
  it('runs a fast, reports the stage and keeps a streak', () => {
    const s = fasting.emptyFasting();
    const start = at(2026, 12, 17, 20);
    fasting.start(s, { at: new Date(start).toISOString(), targetH: 16 }, start + H);
    expect(() => fasting.start(s, {}, start + H)).toThrow();
    const st = fasting.status(s, start + 13 * H);
    expect(st.current).toMatchObject({ pct: 81, stage: { label: 'Fat burning' } });
    const done = fasting.stop(s, {}, start + 17 * H);
    expect(done).toMatchObject({ hours: 17, met: true });
    expect(fasting.status(s, start + 18 * H)).toMatchObject({ current: null, streak: 1, last30: { count: 1, met: 1, avgH: 17 } });
  });
});

describe('cycle', () => {
  it('predicts from logged periods', () => {
    const c = cycle.emptyCycle();
    for (const d of ['2026-10-01', '2026-10-02', '2026-10-30', '2026-10-31', '2026-11-28']) cycle.logDay(c, { day: d, flow: 'medium' });
    cycle.logDay(c, { day: '2026-11-29', flow: 'light', symptoms: ['cramps', 'made-up'] });
    expect(c.days['2026-11-29'].symptoms).toEqual(['cramps']);
    expect(cycle.periodStarts(c.days)).toEqual(['2026-10-01', '2026-10-30', '2026-11-28']);
    const p = cycle.predict(c, at(2026, 12, 10));
    expect(p).toMatchObject({ cycleLen: 29, last: '2026-11-28', day: 13, nextPeriod: '2026-12-27' });
    expect(p.fertile).toMatchObject({ ovulation: '2026-12-13', from: '2026-12-08', to: '2026-12-14' });
    expect(p.phase.key).toBe('follicular');
    expect(cycle.predict(c, at(2026, 12, 13)).phase.key).toBe('ovulation');
    cycle.logDay(c, { day: '2026-11-29' });
    expect(c.days['2026-11-29']).toBeUndefined();
  });
});

describe('family sharing', () => {
  it('allows only what was shared, and logging only when allowed', () => {
    const sh = setGrant({}, 'bob', { food: 'log', mood: 'view', bogus: 'view', doctor: 'admin' });
    const g = grantFor(sh, 'bob');
    expect(g).toEqual({ food: 'log', mood: 'view' });
    expect(allowed(g, '/api/log/food', 'POST')).toBe(true);
    expect(allowed(g, '/api/food/photo', 'POST')).toBe(false); // AI costs stay the owner's choice
    expect(allowed(g, '/api/log/mood', 'GET')).toBe(true);
    expect(allowed(g, '/api/log/mood', 'POST')).toBe(false);
    expect(allowed(g, '/api/doctor', 'GET')).toBe(false);
    expect(allowed(g, '/api/config', 'GET')).toBe(false);
    expect(allowed(g, '/api/profile', 'GET')).toBe(true);
    expect(allowed(g, '/api/profile', 'PUT')).toBe(false);
    expect(categoryFor('/api/activity/workouts')).toBe('workouts');
    expect(grantFor(setGrant(sh, 'bob', {}), 'bob')).toBe(null);
  });
});

describe('two-step sign-in', () => {
  it('matches the RFC 6238 test vector and rejects reused codes', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(base32Decode(secret).toString()).toBe('12345678901234567890');
    expect(totpAt(secret, Math.floor(59 / 30))).toBe('287082');
    const now = 1111111109_000;
    const code = totpAt(secret, Math.floor(now / 30000));
    const step = checkTotp(secret, code, { now });
    expect(step).toBe(Math.floor(now / 30000));
    expect(checkTotp(secret, code, { now, lastStep: step })).toBe(null);
    expect(checkTotp(secret, '000000', { now })).toBe(null);
  });
  it('recovery codes work once', () => {
    const { codes, hashes } = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    const left = useRecoveryCode(hashes, codes[3].toUpperCase());
    expect(left).toHaveLength(9);
    expect(useRecoveryCode(left, codes[3])).toBe(null);
  });
  it('tickets are single use', () => {
    const t = makeTickets();
    const id = t.put('u1');
    expect(t.peek(id)).toBe('u1');
    expect(t.take(id)).toBe('u1');
    expect(t.take(id)).toBe(null);
  });
});

describe('Claude connection (MCP)', () => {
  const tools = [
    { name: 'echo', description: 'Echo', inputSchema: { type: 'object', properties: { text: { type: 'string' }, n: { type: 'number' } }, required: ['text'] }, run: async (a: { text: string }) => ({ said: a.text }) },
    { name: 'meds_only', description: 'x', feature: 'meds', run: async () => 'ok' },
    { name: 'boom', description: 'x', run: async () => { throw new Error('Nope'); } },
  ];
  it('initialises, lists tools by feature and calls them', async () => {
    const init = await handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { tools });
    expect(init.result.protocolVersion).toBe('2025-06-18');
    const list = await handleRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { tools, featureOn: (f: string) => f !== 'meds' });
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(['echo', 'boom']);
    const call = await handleRpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'echo', arguments: { text: 'hi' } } }, { tools });
    expect(call.result.structuredContent).toEqual({ said: 'hi' });
    const bad = await handleRpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'echo', arguments: { n: 'x' } } }, { tools });
    expect(bad.result).toMatchObject({ isError: true, content: [{ text: 'Missing "text"' }] });
    const err = await handleRpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'boom' } }, { tools });
    expect(err.result.content[0].text).toBe('Nope');
    const hidden = await handleRpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'meds_only' } }, { tools, featureOn: () => false });
    expect(hidden.error.code).toBe(-32602);
  });
  it('answers notifications with 202 and batches with an array', async () => {
    expect(await handleBody({ jsonrpc: '2.0', method: 'notifications/initialized' }, { tools })).toEqual([202, null]);
    const [status, out] = await handleBody([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/x' }], { tools });
    expect(status).toBe(200);
    expect(out).toEqual([{ jsonrpc: '2.0', id: 1, result: {} }]);
    expect(checkArgs({ properties: { k: { type: 'string', enum: ['a'] } } }, { k: 'b' })).toMatch(/one of/);
  });
});

describe('more wearables', () => {
  it('turns Oura, Fitbit, Polar and Intervals.icu replies into daily sensors', () => {
    const o = parseOura({ dailySleep: [{ day: '2026-12-18', score: 82 }], sleep: [{ day: '2026-12-18', type: 'long_sleep', total_sleep_duration: 27000, deep_sleep_duration: 5400, average_hrv: 48, lowest_heart_rate: 52 }, { day: '2026-12-18', type: 'rest', total_sleep_duration: 1200 }], activity: [{ day: '2026-12-17', steps: 9000 }] });
    expect(o['sensor.oura_sleep_duration'][0][1]).toBe(450);
    expect(o['sensor.oura_hrv'][0][1]).toBe(48);
    expect(o['sensor.oura_steps'][0][1]).toBe(9000);
    const f = parseFitbit({ heart: [{ dateTime: '2026-12-18', value: { restingHeartRate: 58 } }], sleep: [{ dateOfSleep: '2026-12-18', isMainSleep: true, minutesAsleep: 400, levels: { summary: { deep: { minutes: 70 } } } }, { dateOfSleep: '2026-12-18', isMainSleep: false, minutesAsleep: 30 }], weight: [{ date: '2026-12-18', weight: 82.4, fat: 21 }] });
    expect(f['sensor.fitbit_sleep_duration']).toHaveLength(1);
    expect(f['sensor.fitbit_weight'][0][1]).toBe(82.4);
    const p = parsePolar({ nights: [{ date: '2026-12-18', light_sleep: 14400, deep_sleep: 3600, rem_sleep: 5400, sleep_score: 77 }], recharge: [{ date: '2026-12-18', heart_rate_variability_avg: 41, heart_rate_avg: 55 }] });
    expect(p['sensor.polar_sleep_duration'][0][1]).toBe(390);
    const i = parseIntervals([{ id: '2026-12-18', restingHR: 50, hrv: 60, sleepSecs: 28800, weight: 80 }]);
    expect(i['sensor.intervals_sleep_duration'][0][1]).toBe(480);
    for (const id of [...Object.keys(o), ...Object.keys(f), ...Object.keys(p), ...Object.keys(i)]) expect(CATALOG[id]).toBeTruthy();
  });
  it('feeds scores when they are the only source', () => {
    const s = pickSensors([{ id: 'sensor.oura_hrv', state: '48' }, { id: 'sensor.fitbit_resting_heart_rate', state: '58' }, { id: 'sensor.polar_sleep_duration', state: '400' }]);
    expect(s.hrv.id).toBe('sensor.oura_hrv');
    expect(s.rhr.id).toBe('sensor.fitbit_resting_heart_rate');
    expect(s.sleep.id).toBe('sensor.polar_sleep_duration');
  });
  it('maps Hevy workouts to strength logs', () => {
    const logs = hevyToLogs([{ title: 'Push', start_time: '2026-12-18T07:00:00Z', end_time: '2026-12-18T08:00:00Z', exercises: [{ title: 'Bench Press', sets: [{ type: 'warmup', weight_kg: 40, reps: 10 }, { type: 'normal', weight_kg: 80, reps: 5, rpe: 8 }] }] }]);
    expect(logs[0]).toMatchObject({ day: 'Push', minutes: 60, source: 'hevy' });
    expect(logs[0].exercises[0].sets[0].warmup).toBe(true);
    expect(logs[0].exercises[0].sets[1]).toMatchObject({ kg: 80, reps: 5, rpe: 8 });
  });
  it('adds PKCE only for Fitbit', () => {
    expect(authorizeUrl('fitbit', { clientId: 'c', redirectUri: 'https://x/cb', state: 's', codeChallenge: 'abc' })).toContain('code_challenge=abc');
    expect(authorizeUrl('oura', { clientId: 'c', redirectUri: 'https://x/cb', state: 's', codeChallenge: 'abc' })).not.toContain('code_challenge');
  });
});

describe('translation', () => {
  it('skips numbers and units', () => {
    expect(translatable('Start fast')).toBe(true);
    expect(translatable('120 kcal')).toBe(false);
    expect(translatable('16:8')).toBe(false);
    expect(translatable('x')).toBe(false);
  });
});

void DAY;
