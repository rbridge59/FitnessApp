import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS server module
import { makeGarminApi, tokenExpiry, KEY_REJECTED } from '../../server/garminapi.mjs';
// @ts-expect-error plain JS server module
import { datesBetween, dayStamp, parseGarminDay } from '../../server/devices.mjs';
// @ts-expect-error plain JS server module
import { garminActivities } from '../../server/dashboard.mjs';

const NOW = Date.UTC(2026, 11, 24, 12);
const jwt = (exp: number, n = 0) => `h.${Buffer.from(JSON.stringify({ exp: exp / 1000, n })).toString('base64url')}.s`;

/** A stand-in for Garmin: hands out tokens and answers GETs from `routes` (path -> body or status). */
function garmin(routes: Record<string, any> = {}, { life = 24 * 3600_000 } = {}) {
  const calls: { path: string; q: Record<string, string>; auth: string }[] = [];
  let now = NOW, tokens = 0, revoked = -1;
  const reply = (status: number, body: any = '') => new Response(status === 204 ? null : typeof body === 'string' || body instanceof Uint8Array ? body as BodyInit : JSON.stringify(body), { status });
  const fetchImpl = async (url: string, init: any) => {
    const u = new URL(url);
    expect(u.origin).toBe('https://personal.connectapi.garmin.com');
    calls.push({ path: u.pathname, q: Object.fromEntries(u.searchParams), auth: init.headers.Authorization });
    if (init.method === 'POST') return init.headers.Authorization === 'ApiKey good-key' ? reply(200, `${jwt(now + life, ++tokens)}\n`) : reply(401);
    if (init.headers.Authorization === `Bearer ${jwt(NOW + life, revoked)}`) return reply(401);
    const r = routes[u.pathname];
    return typeof r === 'number' ? reply(r) : reply(200, typeof r === 'function' ? r(u.searchParams) : r ?? []);
  };
  const make = (key = 'good-key') => makeGarminApi({ key, fetchImpl, clock: () => now });
  return { calls, make, routes, posts: () => calls.filter((c) => c.path.endsWith('/token')).length, advance: (ms: number) => { now += ms; }, revoke: (n: number) => { revoked = n; } };
}

describe('Garmin official API: access', () => {
  it('reads how long a token lasts', () => {
    expect(tokenExpiry(jwt(NOW + 5000), NOW)).toBe(NOW + 5000);
    expect(tokenExpiry('nonsense', NOW)).toBeGreaterThan(NOW);
  });
  it('swaps the key once, shares the token, and renews it near the end', async () => {
    const g = garmin(), api = g.make();
    await Promise.all([api.activities(), api.activities(), api.heartRate('2026-12-24')]);
    expect(g.posts()).toBe(1);
    expect(g.calls.at(-1)!.auth).toMatch(/^Bearer h\./);
    g.advance(23.5 * 3600_000);
    await api.activities();
    expect(g.posts()).toBe(2);
  });
  it('renews a token that Garmin ended early', async () => {
    const g = garmin(), api = g.make();
    await api.activities();
    g.revoke(1);
    await expect(api.activities()).resolves.toEqual([]);
    expect(g.posts()).toBe(2);
  });
  it('says so when the key is refused, without showing the key', async () => {
    const api = garmin().make('expired-key');
    await expect(api.check()).rejects.toThrow(KEY_REJECTED);
    await expect(api.activities()).rejects.toThrow(KEY_REJECTED);
    expect(KEY_REJECTED).not.toContain('expired-key');
  });
});

describe('Garmin official API: health data', () => {
  const D = '2026-12-23';
  const routes = () => ({
    '/usersummary-service/v2/dailysummaries': { data: [{ calendarDate: D, movement: { steps: { value: 8123 } }, calories: { burnedActive: 540 }, intensityMinutes: { moderate: 20, vigorous: 10 }, heartRate: { restingValue: 51 }, bodyBattery: { latestValue: 64 }, stress: { avgLevel: 28 }, pulseOx: { avgValue: 96 }, respiration: { avgValue: 14 } }] },
    '/sleep-service/sleep/dailySleepSummariesByDate': [{ calendarDate: D, sleepTimeSeconds: 26400, deepSleepSeconds: 5400, sleepScores: { overall: { value: 83 } } }],
    [`/hrv-service/hrv/daily/2026-12-22/${D}`]: { hrvSummaries: [{ calendarDate: D, lastNightAvg: 47 }] },
    [`/weight-service/weight/range/2026-12-22/${D}`]: { dailyWeightSummaries: [{ summaryDate: D, latestWeight: { weight: 82300, bodyFat: 19.1 } }] },
  }) as Record<string, any>;

  it('gives the same readings as the Garmin sign-in does', async () => {
    const [[d1, empty], [d2, day]] = await garmin(routes()).make().days(['2026-12-22', D]);
    expect([d1, d2]).toEqual(['2026-12-22', D]);
    expect(parseGarminDay(d1, empty)).toEqual({});
    const out = parseGarminDay(d2, day), last = (k: string) => out[`sensor.garmin_connect_${k}`]?.[0][1];
    expect(out['sensor.garmin_connect_steps']).toEqual([[dayStamp(D), 8123]]);
    expect([last('active_calories'), last('intensity_minutes'), last('resting_heart_rate'), last('body_battery'), last('average_stress_level'), last('average_spo2'), last('avg_respiration')]).toEqual([540, 40, 51, 64, 28, 96, 14]);
    expect([last('sleep_duration'), last('deep_sleep'), last('sleep_score'), last('hrv_last_night_average')]).toEqual([440, 90, 83, 47]);
    expect(last('weight')).toBeCloseTo(82.3);
    expect(last('body_fat')).toBe(19.1);
  });
  it('takes weight in kilograms too', async () => {
    const r = routes(); r[`/weight-service/weight/range/2026-12-22/${D}`].dailyWeightSummaries[0].latestWeight.weight = 82.3;
    const days = await garmin(r).make().days(['2026-12-22', D]);
    expect(parseGarminDay(D, days[1][1])['sensor.garmin_connect_weight'][0][1]).toBeCloseTo(82.3);
  });
  it('skips data the watch doesn’t record, but not a failed request', async () => {
    const hrv = `/hrv-service/hrv/daily/2026-12-22/${D}`;
    const days = await garmin({ ...routes(), [hrv]: 404 }).make().days(['2026-12-22', D]);
    expect(days[1][1].hrv).toBeFalsy();
    expect(days[1][1].summary.totalSteps).toBe(8123);
    await expect(garmin({ ...routes(), [hrv]: 429 }).make().days(['2026-12-22', D])).rejects.toThrow('limiting requests');
  });
  it('asks for 90 days in pieces of at most 28', async () => {
    const dates = datesBetween(new Date(2026, 8, 26, 0, 30), new Date(2026, 11, 24, 23, 30)); // across the clock change
    expect(dates).toHaveLength(90);
    expect(new Set(dates).size).toBe(90);
    const g = garmin();
    expect(await g.make().days(dates)).toHaveLength(90);
    const asked = g.calls.filter((c) => c.path.endsWith('/dailysummaries')).map((c) => [c.q.startDate, c.q.endDate]);
    expect(asked).toEqual([['2026-09-26', '2026-10-23'], ['2026-10-24', '2026-11-20'], ['2026-11-21', '2026-12-18'], ['2026-12-19', '2026-12-24']]);
  });
  it('reads all-day heart rate by its column names', async () => {
    const api = garmin({ '/wellness-service/wellness/dailyHeartRate': { heartRateValueDescriptors: [{ index: 1, key: 'timestamp' }, { index: 0, key: 'heartrate' }], heartRateValues: [[61, NOW], [null, NOW + 1], [63, '2026-12-24T12:04:00Z']] } }).make();
    expect(await api.heartRate('2026-12-24')).toEqual([[NOW, 61], [NOW + 240_000, 63]]);
  });
});

describe('Garmin official API: activities', () => {
  const run = { activityId: 123, activityName: 'Morning run', activityType: { typeKey: 'running' }, startTimeGMT: '2026-12-20 08:01:02', startTimeLocal: '2026-12-20 08:01:02', distance: 5010, duration: 1800, averageHR: 150, hasPolyline: true, startLatitude: 51.5 };
  const list = { '/activitylist-service/activities/search/activities': [run] };
  it('lists them for import and pages through', async () => {
    const g = garmin(list);
    expect(await g.make().activities(30, 30)).toEqual([{ id: 123, name: 'Morning run', type: 'running', start: '2026-12-20T08:01:02Z', distanceM: 5010, durationS: 1800, avgHr: 150, steps: null, gps: true }]);
    expect(g.calls.at(-1)!.q).toEqual({ start: '30', limit: '30' });
  });
  it('feeds the dashboard, without the start location, asking at most every 5 minutes', async () => {
    const g = garmin(list), api = g.make();
    const [a] = garminActivities(await api.recentActivities());
    expect(a).toMatchObject({ id: '123', type: 'running', start: '2026-12-20T08:01:02Z', durationS: 1800 });
    expect(JSON.stringify(a)).not.toContain('51.5');
    const n = g.calls.length;
    await api.recentActivities();
    expect(g.calls).toHaveLength(n);
  });
  it('downloads the original FIT file', async () => {
    const fit = new Uint8Array(20); fit.set(Buffer.from('.FIT'), 8);
    const out = await garmin({ '/download-service/files/activity/123': fit }).make().activityFit('123');
    expect(Buffer.from(out).equals(Buffer.from(fit))).toBe(true);
  });
});
