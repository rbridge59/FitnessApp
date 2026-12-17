import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module from the server
import { total, standings, status, cleanChallenge, cheer } from '../../server/challenges.mjs';

const now = new Date('2026-12-16T12:00:00').getTime();
const w = (day: string, kind: string, km: number, min = 30, extra = {}) => ({ kind, start: new Date(`${day}T08:00:00`).toISOString(), distanceM: km * 1000, durationS: min * 60, ...extra });
const c = { id: 'x', metric: 'bike_km', target: 100, start: '2026-12-10', end: '2026-12-20', members: ['a', 'b'], cheers: [] };

describe('challenges', () => {
  it('adds up only matching workouts inside the dates', () => {
    const ws = [w('2026-12-09', 'bike', 50), w('2026-12-10', 'bike', 20.25), w('2026-12-20', 'bike', 10), w('2026-12-21', 'bike', 99), w('2026-12-12', 'run', 8)];
    expect(total(c, ws)).toBe(30.3);
    expect(total({ ...c, metric: 'any_km' }, ws)).toBe(38.3);
    expect(total({ ...c, metric: 'sessions' }, ws)).toBe(3);
    expect(total({ ...c, metric: 'active_min' }, ws)).toBe(90);
    expect(total({ ...c, metric: 'strength_kg' }, [w('2026-12-11', 'strength', 0, 40, { volumeKg: 2500 })])).toBe(2500);
  });

  it('ranks people, sharing places on a tie, with progress to the target', () => {
    const b = standings(c, [{ id: 'a', name: 'Ann', total: 40 }, { id: 'b', name: 'Bob', total: 120 }, { id: 'c', name: 'Cat', total: 40 }]);
    expect(b.map((r: { name: string; place: number }) => [r.name, r.place])).toEqual([['Bob', 1], ['Ann', 2], ['Cat', 2]]);
    expect(b[0]).toMatchObject({ pct: 100, done: true });
    expect(b[1].pct).toBe(40);
  });

  it('knows when a challenge is upcoming, live or finished', () => {
    expect(status(c, now)).toBe('live');
    expect(status({ ...c, start: '2026-12-17' }, now)).toBe('upcoming');
    expect(status({ ...c, end: '2026-12-15' }, now)).toBe('finished');
  });

  it('checks new challenges', () => {
    const by = { id: 'a', name: 'Ann' };
    const ok = cleanChallenge({ metric: 'run_km', start: '2026-12-16', end: '2026-12-31', target: '50' }, by, now);
    expect(ok).toMatchObject({ metric: 'run_km', target: 50, members: ['a'], name: 'Running and walking distance challenge' });
    expect(() => cleanChallenge({ metric: 'nope', start: '2026-12-16', end: '2026-12-31' }, by, now)).toThrow(/measures/);
    expect(() => cleanChallenge({ metric: 'run_km', start: '2026-12-16', end: '2026-12-01' }, by, now)).toThrow(/end date/);
    expect(() => cleanChallenge({ metric: 'run_km', start: '2026-11-01', end: '2026-11-30' }, by, now)).toThrow(/already be over/);
  });

  it('lets members cheer each other once a day', () => {
    const once = cheer(c, 'a', 'b', now);
    expect(once.cheers).toHaveLength(1);
    expect(cheer(once, 'a', 'b', now + 3600_000).cheers).toHaveLength(1);
    expect(cheer(once, 'a', 'b', now + 86400_000).cheers).toHaveLength(2);
    expect(() => cheer(c, 'a', 'a', now)).toThrow();
    expect(() => cheer(c, 'a', 'z', now)).toThrow();
  });
});
