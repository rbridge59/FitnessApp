import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module from the server
import { buildDashboard, cleanPrefs, garminActivities, byDay, foodDays, OWNER_DEFAULTS, GENERIC_DEFAULTS } from '../../server/dashboard.mjs';
import { autoDone, bpStatus, phases, sessions, sportSplit, thisWeek, weekly, baseline, type DashData } from '../dashboard/model';
import { theme } from '../dashboard/theme';

const DAY = 86400_000;
const now = new Date('2026-12-18T20:00:00').getTime(); // a Friday evening
const at = (daysAgo: number, h = 8) => { const d = new Date(now - daysAgo * DAY); d.setHours(h, 0, 0, 0); return d.getTime(); };

const sensors = [
  { id: 'sensor.withings_weight', source: 'withings', state: '89.042', unit: 'kg', updated: '2026-12-16T08:23:00Z' },
  { id: 'sensor.garmin_connect_weight', source: 'garmin', state: '92.08', unit: 'kg', updated: '2026-12-18T08:37:00Z' },
  { id: 'sensor.garmin_connect_hrv_last_night_average', source: 'garmin', state: '23', unit: 'ms' },
  { id: 'sensor.garmin_connect_resting_heart_rate', source: 'garmin', state: 'unknown', unit: 'bpm' },
  { id: 'sensor.apple_resting_heart_rate', source: 'apple', state: '54', unit: 'bpm' },
  { id: 'sensor.garmin_connect_yesterday_steps', source: 'garmin', state: '5158', unit: 'steps' },
  { id: 'sensor.withings_systolic_blood_pressure', source: 'withings', state: '148', unit: 'mmHg' },
  { id: 'sensor.withings_diastolic_blood_pressure', source: 'withings', state: '96', unit: 'mmHg' },
  { id: 'sensor.garmin_connect_last_activities', source: 'garmin', state: '1', unit: '' },
];
const rawActivities = [
  { activityId: 1, activityName: 'Treadmill Running', activityType: 'treadmill_running', startTime: '2026-12-13 13:09:43+00:00', duration: 1191.6, distance: 22.9, averageHR: 107, activityTrainingLoad: 29.17, startLatitude: 50.8, startLongitude: 0.25 },
  { activityId: 2, activityName: 'Rother eBiking', activityType: 'e_bike_fitness', startTime: '2026-10-04 08:42:09+00:00', duration: 9501.8, distance: 6979.2, averageHR: 99, activityTrainingLoad: 140.19 },
];

describe('dashboard data (server)', () => {
  it('prefers Withings weight over the stuck Garmin value and skips non-numeric sensors', () => {
    const d = buildDashboard({ sensors, hist: {}, prefs: OWNER_DEFAULTS, now });
    expect(d.metrics.weight.id).toBe('sensor.withings_weight');
    expect(d.metrics.weight.value).toBeCloseTo(89.042);
    expect(d.metrics.rhr.id).toBe('sensor.apple_resting_heart_rate');
  });
  it('drops locations from Garmin activities', () => {
    const list = garminActivities(rawActivities);
    expect(list[0].name).toBe('Treadmill Running');
    expect(JSON.stringify(list)).not.toMatch(/atitude|ongitude/);
    expect(list[0].load).toBeCloseTo(29.17);
  });
  it('shifts "yesterday" steps back a day', () => {
    const t = at(0, 9);
    expect(byDay([[t, 5000]], 1)[0][0]).toBe(new Date(t - DAY).toISOString().slice(0, 10));
  });
  it('ignores a value written again after a restart', () => {
    expect(byDay([[at(60), 148], [at(2), 148], [at(1), 150]])).toEqual([[new Date(at(60)).toISOString().slice(0, 10), 148], [new Date(at(1)).toISOString().slice(0, 10), 150]]);
  });
  it('totals food per day for 7 days', () => {
    const f = foodDays([{ time: new Date(at(0, 12)).toISOString(), name: 'x', kcal: 500, protein: 30 }, { time: new Date(at(0, 18)).toISOString(), name: 'y', kcal: 300, protein: 20.5 }], 7, now);
    expect(f).toHaveLength(7);
    expect(f[6]).toMatchObject({ entries: 2, kcal: 800, protein: 50.5 });
    expect(f[0].entries).toBe(0);
  });
  it('keeps only valid prefs', () => {
    const p = cleanPrefs({ style: 'night', accent: 'nope', trainingDays: [3, 9, 6], targets: { kcal: '2100', protein: -1 }, goal: { title: 'x', date: 'soon' } }, OWNER_DEFAULTS);
    expect(p.style).toBe('night');
    expect(p.accent).toBe('ocean');
    expect(p.trainingDays).toEqual([3, 6]);
    expect(p.targets).toEqual({ kcal: 2100 });
    expect(p.goal).toEqual(OWNER_DEFAULTS.goal);
    expect(GENERIC_DEFAULTS.goal).toBeNull();
  });
});

const data = (over: Partial<DashData> = {}): DashData => ({
  pulledAt: new Date(now).toISOString(), person: { name: 'Russell', initials: 'R' }, prefs: OWNER_DEFAULTS, photos: {}, metrics: {},
  garmin: { device: 'Garmin Connect', activities: garminActivities(rawActivities) },
  workouts: [
    { start: new Date(at(3, 15)).toISOString(), kind: 'run', name: 'Run-walk', durationS: 153, distanceM: 223, kcal: 14 },
    { start: new Date(at(4, 17)).toISOString(), kind: 'strength', name: 'Free: Shoulder press', durationS: 104, distanceM: 0 },
    { start: new Date(at(4, 16)).toISOString(), kind: 'run', name: 'Easy walk', durationS: 1927, distanceM: 2201, avgHr: 103 },
    { start: '2026-12-13T13:10:00Z', kind: 'run', name: 'Treadmill (imported)', durationS: 1190, distanceM: 22, source: 'garmin' },
  ],
  food: [], goals: [], readiness: null, ...over,
});

describe('dashboard model', () => {
  it('merges Garmin and app sessions, dropping app copies of Garmin activities', () => {
    const s = sessions(data());
    expect(s.map((x) => x.name)).toEqual(['Run-walk', 'Free: Shoulder press', 'Easy walk', 'Treadmill Running', 'Rother eBiking']);
    expect(s.find((x) => x.name === 'Easy walk')?.sport).toBe('walk');
    expect(s.find((x) => x.name === 'Rother eBiking')?.sport).toBe('bike');
  });
  it('counts this week Monday to Sunday', () => {
    const w = thisWeek(sessions(data()), now);
    expect(w).toHaveLength(7);
    expect(w[0].label).toBe('Mon');
    expect(w.reduce((a, x) => a + x.count, 0)).toBe(3); // Mon 14th and Tue 15th
  });
  it('builds weekly minutes and load, and the sport split', () => {
    const wk = weekly(sessions(data()), now, 12);
    expect(wk).toHaveLength(12);
    expect(wk.at(-2)!.load).toBe(29); // week of 7 Dec holds the treadmill run
    const split = sportSplit(sessions(data()), now, 90);
    expect(split[0].sport).toBe('bike');
  });
  it('rates home blood pressure by the NHS home thresholds', () => {
    expect(bpStatus(148, 96).status).toBe('bad');
    expect(bpStatus(125, 78).status).toBe('warn');
    expect(bpStatus(115, 75).status).toBe('good');
  });
  it('ticks checklist items from the data', () => {
    const d = data({ metrics: { stepsToday: { id: 's', source: 'apple', unit: 'steps', value: 6400, series: undefined, updated: new Date(now - 3600_000).toISOString() } }, food: [{ day: '2026-12-18', entries: 2, kcal: 900, protein: 60, carbs: 0, fat: 0 }] });
    expect(autoDone({ id: 'steps', label: '', auto: 'steps', target: 6000 }, d, now)?.done).toBe(true);
    expect(autoDone({ id: 'protein', label: '', auto: 'protein', target: 140 }, d, now)?.done).toBe(false);
    expect(autoDone({ id: 'food', label: '', auto: 'food' }, d, now)?.done).toBe(true);
    expect(autoDone({ id: 'lights', label: '' }, d, now)).toBeNull();
  });
  it('lays the 5K phases out from January to the goal date', () => {
    const p = phases('2027-09-30', now);
    expect(p.map((x) => x.name)).toEqual(['Walking base', 'Walk to 5K', 'Build', 'Hold and test']);
    expect(new Date(p[0].from).getMonth()).toBe(0);
    expect(p.at(-1)!.to).toBe(new Date(2027, 8, 30).getTime());
  });
  it('takes a 30-day median as the baseline, holding each reading until the next', () => {
    // 51 from 4 Nov, 54 from 28 Nov: 20 of the last 30 days were 54.
    expect(baseline({ id: 'x', source: 'apple', unit: 'bpm', value: 54, series: [['2026-11-04', 51], ['2026-11-28', 54]] }, now)).toBe(54);
    expect(baseline({ id: 'x', source: 'apple', unit: 'bpm', value: 54, series: [['2026-12-15', 51], ['2026-12-16', 54]] }, now)).toBeUndefined();
  });
  it('uses white charts on Glass and the accent elsewhere', () => {
    expect(theme('glass', 'ocean', 'earth').ink).toBe('#FFFFFF');
    expect(theme('calm', 'ocean', 'earth').ink).toBe('#0091A8');
    expect(theme('night', 'ocean', 'earth').accent).toBe('#22C3D6');
    expect(theme('calm', 'ocean', 'earth').accent2).toBe('#A8521F');
  });
});
