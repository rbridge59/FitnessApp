import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module from the server
import { readiness, goalProgress, adaptGoal, dueAlerts, weekSummary, calorieTarget, weightTrend, toCsv, weekStart } from '../../server/wellbeing.mjs';
import { matchCommand } from '../voice/commands';

const DAY = 86400_000;
const now = new Date('2026-12-17T19:30:00').getTime(); // a Thursday evening
const daily = (vals: number[]) => vals.map((v, i) => [now - (vals.length - 1 - i) * DAY - 3600_000, v] as [number, number]);
const workout = (daysAgo: number, kind: string, km: number, min = 45, extra = {}) => ({ kind, name: 'x', start: new Date(now - daysAgo * DAY).toISOString(), durationS: min * 60, distanceM: km * 1000, avgSpeedKmh: 0, ...extra });

describe('readiness', () => {
  it('drops when resting HR is up and sleep is short', () => {
    const good = readiness({ rhr: daily([52, 51, 53, 52, 52, 51, 52, 52, 53, 52, 51, 52, 52, 52, 51]), sleep: 8, sleepUnit: 'h', now });
    const bad = readiness({ rhr: daily([52, 51, 53, 52, 52, 51, 52, 52, 53, 52, 51, 52, 52, 52, 61]), sleep: 4.5, sleepUnit: 'h', now });
    expect(good.score).toBeGreaterThan(85);
    expect(bad.score).toBeLessThan(50);
    expect(bad.suggestion.level).toBe('rest');
  });
});

describe('goals', () => {
  const workouts = [workout(1, 'bike', 30), workout(2, 'bike', 25), workout(9, 'bike', 70)];
  it('measures weekly progress', () => {
    const p = goalProgress({ id: 'a', type: 'bike_km', target: 100 }, { workouts, now });
    expect(p.current).toBe(55);
    expect(Math.round(p.pct)).toBe(55);
  });
  it('raises an adaptive goal after a week you beat it', () => {
    const g = adaptGoal({ id: 'a', type: 'bike_km', target: 60, adaptive: true, created: '2026-11-01T00:00:00Z' }, { workouts, now }, now);
    expect(g.target).toBe(65); // 60 × 1.05 = 63, rounded to 5
    expect(g.history.at(-1).pct).toBeGreaterThanOrEqual(100);
    // Only once per week.
    expect(adaptGoal(g, { workouts, now }, now)).toBe(g);
  });
  it('tracks a weight goal and its trend', () => {
    const weights = daily([92, 91.8, 91.5, 91.4, 91.2, 91, 90.9]);
    const p = goalProgress({ id: 'w', type: 'weight', target: 86, startKg: 92 }, { weights, now });
    expect(p.pct).toBeGreaterThan(15);
    expect(weightTrend(weights, now)).toBeLessThan(0);
    expect(calorieTarget({ heightCm: 183, birthYear: 1975, sex: 'male' }, 91, { type: 'weight', target: 86 })).toBeLessThan(calorieTarget({ heightCm: 183, birthYear: 1975, sex: 'male' }, 91));
  });
});

describe('alerts', () => {
  it('warns about a raised resting heart rate once a day and respects quiet hours', () => {
    const rhr = daily([52, 51, 53, 52, 52, 51, 52, 52, 53, 52, 51, 52, 52, 52, 62]);
    const a = dueAlerts({ profile: {}, rhr, workouts: [workout(1, 'run', 5)], now });
    expect(a.map((x: { id: string }) => x.id)).toContain('rhrHigh');
    const sent = Object.fromEntries(a.map((x: { id: string; key: string }) => [x.id, x.key]));
    expect(dueAlerts({ profile: {}, rhr, workouts: [workout(1, 'run', 5)], sent, now })).toHaveLength(0);
    expect(dueAlerts({ profile: { quietStart: 19, quietEnd: 7 }, rhr, now })).toHaveLength(0);
  });
  it('nudges after a few inactive days and when behind on a goal', () => {
    const ids = dueAlerts({ profile: {}, workouts: [workout(5, 'bike', 20)], goals: [{ id: 'g', type: 'sessions', target: 5 }], goalCtx: { workouts: [workout(5, 'bike', 20)], now }, now }).map((x: { id: string }) => x.id);
    expect(ids).toContain('inactive');
    expect(ids).toContain('goalBehind');
  });
});

describe('weekly summary and export', () => {
  it('compares with last week', () => {
    const s = weekSummary({ workouts: [workout(1, 'bike', 30), workout(8, 'bike', 20)], now });
    expect(s.thisWeek.bikeKm).toBe(30);
    expect(s.lastWeek.bikeKm).toBe(20);
    expect(s.lines.join(' ')).toMatch(/Cycling: 30 km, 10 km more/);
    expect(new Date(weekStart(now)).getDay()).toBe(1);
  });
  it('writes CSV with quoting', () => {
    expect(toCsv([{ name: 'Beans, baked', kcal: 150 }])).toBe('name,kcal\n"Beans, baked",150\n');
  });
});

describe('voice commands', () => {
  it('matches whole words only', () => {
    const cmds = { next: ['next'], rest: ['skip rest'], faster: ['faster'] };
    expect(matchCommand('Next please', cmds)).toBe('next');
    expect(matchCommand('okay skip rest', cmds)).toBe('rest');
    expect(matchCommand('nextdoor', cmds)).toBeNull();
  });
});
