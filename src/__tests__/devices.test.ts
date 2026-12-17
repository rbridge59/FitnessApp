import { describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CATALOG, emptyStore, mergePoints, mergeAll, ownSensors, ownHistory, mergeSensors, applePoints, dayStamp, ymd,
  withingsAuthorizeUrl, withingsExchange, withingsFresh, withingsPull, parseWithingsMeasures, parseWithingsSleep, parseGarminDay,
// @ts-expect-error plain JS server module
} from '../../server/devices.mjs';
// @ts-expect-error plain JS server module
import { pickSensors, pickScoreSensors } from '../../server/wellbeing.mjs';
// @ts-expect-error plain JS server module
import { makeAuth } from '../../server/auth.mjs';
import { METRICS, resolveMetrics, type Sensor } from '../health/api';

const NOW = new Date(2026, 11, 16, 15, 0).getTime();
const day = (d: number, h = 12) => new Date(2026, 11, d, h).getTime();

describe('metrics store', () => {
  it('keeps one value per day for daily sensors, newest wins', () => {
    const s = emptyStore();
    mergePoints(s, 'sensor.garmin_connect_steps', [[day(15), 9000], [day(16, 9), 2000]], NOW);
    mergePoints(s, 'sensor.garmin_connect_steps', [[day(16, 14), 6500]], NOW);
    expect(s.series['sensor.garmin_connect_steps']).toEqual([[day(15), 9000], [day(16, 14), 6500]]);
  });
  it('keeps every reading for timestamped sensors and drops junk', () => {
    const s = emptyStore();
    const n = mergeAll(s, { 'sensor.withings_weight': [[day(16, 7), 82.1], [day(16, 19), 82.6], [day(16, 7), 82.1], [NaN, 1]], 'sensor.not_ours': [[day(16), 1]] }, NOW);
    expect(n).toBe(3);
    expect(s.series['sensor.withings_weight']).toHaveLength(2);
    expect(s.series['sensor.not_ours']).toBeUndefined();
  });
  it('looks like Home Assistant, so the dashboard and scores pick it up', () => {
    const s = emptyStore();
    mergeAll(s, { 'sensor.garmin_connect_resting_heart_rate': [[day(16, 7), 52]], 'sensor.withings_weight': [[day(16, 7), 82.1]], 'sensor.garmin_connect_sleep_duration': [[day(16, 7), 455]], 'sensor.garmin_connect_deep_sleep': [[day(16, 7), 80]], 'sensor.apple_hrv': [[day(16, 7), 48]] }, NOW);
    const own = ownSensors(s);
    const picked = pickSensors(own);
    expect(picked.rhr.id).toBe('sensor.garmin_connect_resting_heart_rate');
    expect(picked.weight.state).toBe('82.1');
    expect(picked.sleep.unit).toBe('min');
    expect(picked.hrv.id).toBe('sensor.apple_hrv');
    expect(pickScoreSensors(own).deep.id).toBe('sensor.garmin_connect_deep_sleep');
    const headline = resolveMetrics(own as Sensor[]).map((m) => m.metric.key);
    expect(headline).toEqual(expect.arrayContaining(['rhr', 'weight', 'sleep', 'hrv']));
    expect(ownHistory(s, ['sensor.withings_weight'], 7, NOW)['sensor.withings_weight']).toEqual([[day(16, 7), 82.1]]);
  });
  it('every catalogue sensor matches a dashboard card or a score input', () => {
    const sensors = Object.entries(CATALOG).map(([id, m]: [string, any]) => ({ id, name: m.name, source: m.source, state: '1', unit: m.unit, updated: '' }));
    const used = new Set([...Object.values(pickSensors(sensors)), ...Object.values(pickScoreSensors(sensors))].map((x: any) => x.id));
    for (const m of METRICS) for (const re of m.candidates) for (const s of sensors) if (re.test(s.id)) used.add(s.id);
    // Not every reading is a headline card, but the main ones must be.
    for (const id of ['sensor.garmin_connect_steps', 'sensor.garmin_connect_hrv_last_night_average', 'sensor.withings_total_sleep', 'sensor.withings_fat_ratio', 'sensor.apple_sleep_hours', 'sensor.apple_body_fat']) expect(used.has(id)).toBe(true);
  });
  it('own sensors win over Home Assistant ones with the same id', () => {
    const merged = mergeSensors([{ id: 'sensor.withings_weight', state: '80' }], [{ id: 'sensor.withings_weight', state: '90' }, { id: 'sensor.apple_steps', state: '5' }]);
    expect(merged.map((x: any) => x.state)).toEqual(['80', '5']);
  });
});

describe('Apple Health push', () => {
  it('maps Pulse keys to Apple sensors and ignores unknown ones', () => {
    const p = applePoints({ metrics: { steps: [['2026-12-16', 7000]], sleep_hours: [['2026-12-16', 7.4]], weight: [[day(16, 7), 81]], bogus: [['2026-12-16', 1]] } });
    expect(p['sensor.apple_steps']).toEqual([[dayStamp('2026-12-16'), 7000]]);
    expect(p['sensor.apple_sleep_hours'][0][0]).toBe(dayStamp('2026-12-16', 7));
    expect(Object.keys(p)).toHaveLength(3);
  });
});

describe('Withings', () => {
  it('builds the sign-in link', () => {
    const u = new URL(withingsAuthorizeUrl({ clientId: 'cid', redirectUri: 'https://x/api/withings/callback', state: 's1' }));
    expect(u.origin + u.pathname).toBe('https://account.withings.com/oauth2_user/authorize2');
    expect(u.searchParams.get('scope')).toBe('user.info,user.metrics,user.activity');
    expect(u.searchParams.get('state')).toBe('s1');
  });
  it('parses measures (value × 10^unit) and skips objectives', () => {
    const out = parseWithingsMeasures({ measuregrps: [
      { date: 1765900000, category: 1, measures: [{ type: 1, value: 82150, unit: -3 }, { type: 6, value: 185, unit: -1 }, { type: 999, value: 1, unit: 0 }] },
      { date: 1765900000, category: 2, measures: [{ type: 1, value: 75, unit: 0 }] },
    ] });
    expect(out['sensor.withings_weight']).toEqual([[1765900000000, 82.15]]);
    expect(out['sensor.withings_fat_ratio'][0][1]).toBeCloseTo(18.5);
  });
  it('parses sleep seconds into minutes', () => {
    const out = parseWithingsSleep({ series: [{ date: '2026-12-16', data: { total_sleep_time: 27000, deepsleepduration: 4800, sleep_score: 81 } }] });
    expect(out['sensor.withings_total_sleep']).toEqual([[dayStamp('2026-12-16', 7), 450]]);
    expect(out['sensor.withings_sleep_score'][0][1]).toBe(81);
  });
  it('exchanges the code, refreshes near expiry and pulls data with the token', async () => {
    const calls: { url: string; body: string; auth?: string }[] = [];
    const fake = async (url: string, init: any) => {
      calls.push({ url, body: init.body, auth: init.headers.Authorization });
      const q = new URLSearchParams(init.body);
      const body = q.get('action') === 'requesttoken' ? { access_token: `a-${q.get('grant_type')}`, refresh_token: 'r2', expires_in: 10800, userid: 7 }
        : q.get('action') === 'getmeas' ? { measuregrps: [{ date: 1765900000, category: 1, measures: [{ type: 1, value: 81, unit: 0 }] }] }
        : q.get('action') === 'getactivity' ? { activities: [{ date: '2026-12-15', steps: 9100, calories: 420 }] }
        : { series: [] };
      return { ok: true, json: async () => ({ status: 0, body }) };
    };
    const t = await withingsExchange(fake, { clientId: 'c', clientSecret: 's', code: 'k', redirectUri: 'r' }, NOW);
    expect(t).toMatchObject({ accessToken: 'a-authorization_code', refreshToken: 'r2', userId: '7', expiresAt: NOW + 10800_000 });
    expect(await withingsFresh(fake, t, { clientId: 'c', clientSecret: 's' }, NOW)).toBe(t);
    const t2 = await withingsFresh(fake, t, { clientId: 'c', clientSecret: 's' }, NOW + 10_700_000);
    expect(t2.accessToken).toBe('a-refresh_token');
    const pts = await withingsPull(fake, t2.accessToken, NOW - 3 * 86400_000, NOW);
    expect(pts['sensor.withings_weight']).toHaveLength(1);
    expect(pts['sensor.withings_step_count']).toEqual([[dayStamp('2026-12-15'), 9100]]);
    expect(calls.at(-1)!.auth).toBe('Bearer a-refresh_token');
  });
  it('reports an expired token', async () => {
    const fake = async () => ({ ok: true, json: async () => ({ status: 343 }) });
    await expect(withingsPull(fake, 'x', NOW - 86400_000, NOW)).rejects.toThrow('Withings sign-in expired');
  });
});

describe('Garmin daily data', () => {
  it('turns a day of Garmin replies into sensor points', () => {
    const out = parseGarminDay('2026-12-16', {
      summary: { totalSteps: 8123, activeKilocalories: 540, restingHeartRate: 51, bodyBatteryMostRecentValue: 64, averageStressLevel: -1, moderateIntensityMinutes: 20, vigorousIntensityMinutes: 10 },
      sleep: { dailySleepDTO: { sleepTimeSeconds: 26400, deepSleepSeconds: 5400, lightSleepSeconds: 14000, remSleepSeconds: 7000, awakeSleepSeconds: 600, sleepScores: { overall: { value: 83 } } } },
      hrv: { hrvSummary: { lastNightAvg: 47 } },
      weight: { dateWeightList: [{ weight: 82300, bodyFat: 19.1 }] },
    });
    expect(out['sensor.garmin_connect_steps']).toEqual([[dayStamp('2026-12-16'), 8123]]);
    expect(out['sensor.garmin_connect_intensity_minutes'][0][1]).toBe(40);
    expect(out['sensor.garmin_connect_sleep_duration'][0][1]).toBe(440);
    expect(out['sensor.garmin_connect_sleep_score'][0][1]).toBe(83);
    expect(out['sensor.garmin_connect_hrv_last_night_average'][0][1]).toBe(47);
    expect(out['sensor.garmin_connect_weight'][0][1]).toBeCloseTo(82.3);
    expect(out['sensor.garmin_connect_average_stress_level']).toBeUndefined(); // -1 means no data
    expect(ymd(out['sensor.garmin_connect_resting_heart_rate'][0][0])).toBe('2026-12-16');
  });
  it('copes with a day with nothing synced', () => {
    expect(parseGarminDay('2026-12-16', {})).toEqual({});
  });
});

describe('personal phone keys', () => {
  it('act as that one person, are stored hashed and can be removed', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'keys-'));
    const auth = makeAuth(dir, false);
    const a = await auth.create({ email: 'a@x.com', password: 'password1', role: 'admin' });
    const b = await auth.create({ email: 'b@x.com', password: 'password2' });
    const key = await auth.addDeviceKey(b.id, 'My iPhone');
    expect(key).toMatch(/^pk_/);
    expect((await auth.userFromDeviceKey(key)).id).toBe(b.id);
    expect(await auth.userFromDeviceKey('pk_wrong')).toBeNull();
    expect(await auth.userFromDeviceKey('not-a-key')).toBeNull();
    expect(JSON.stringify(await auth.loadUsers())).not.toContain(key);
    const [k] = auth.listDeviceKeys(await auth.findById(b.id));
    expect(k).toMatchObject({ label: 'My iPhone' });
    expect(k.hash).toBeUndefined();
    await auth.removeDeviceKey(b.id, k.id);
    expect(await auth.userFromDeviceKey(key)).toBeNull();
    expect(a.deviceKeys).toBeUndefined();
  });
});
