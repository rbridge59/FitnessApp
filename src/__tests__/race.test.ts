import { describe, expect, it } from 'vitest';
import { inDraft, makeRace, ordinal, results, rng, standings, stepRace } from '../sim/race';
import { DEFAULT_RIDER, steadySpeed } from '../sim/physics';

const flat = () => 0;

describe('race bots', () => {
  it('builds a repeatable field around the difficulty', () => {
    const a = makeRace('bike', 5000, 5, 'matched', 42), b = makeRace('bike', 5000, 5, 'matched', 42);
    expect(a.bots.map((x) => x.name)).toEqual(b.bots.map((x) => x.name));
    const avg = (r: typeof a) => r.bots.reduce((s, x) => s + x.ability, 0) / r.bots.length;
    expect(avg(a)).toBeGreaterThan(0.93); expect(avg(a)).toBeLessThan(0.99);
    expect(avg(makeRace('bike', 5000, 5, 'easy', 1))).toBeLessThan(0.9);
    expect(avg(makeRace('bike', 5000, 5, 'hard', 1))).toBeGreaterThan(1.02);
  });

  it('bike bots finish a flat 5 km in a sensible time and attack along the way', () => {
    const race = makeRace('bike', 5000, 7, 'matched', 7);
    const roll = rng(3);
    for (let i = 0; i < 4 * 1200 && race.bots.some((b) => b.finishT === undefined); i++) stepRace(race, 0.25, { gradeAt: flat, me: 0, bike: { refPower: 200, rider: DEFAULT_RIDER }, roll });
    const times = race.bots.map((b) => b.finishT!);
    expect(times.every((t) => t > 360 && t < 600)).toBe(true); // ~35 km/h at 200 W
    expect(race.events.some((e) => e.text.includes('attacks'))).toBe(true);
    expect(race.events.some((e) => e.text.includes('sprinting'))).toBe(true);
    // Riding at 200 W yourself, you'd be in the mix.
    const myT = 5000 / steadySpeed(200, 0, DEFAULT_RIDER);
    const res = results(race, myT);
    const pos = res.findIndex((p) => p.me);
    expect(pos).toBeGreaterThan(0); expect(pos).toBeLessThan(res.length - 1);
  });

  it('runners hold the race pace and slow uphill', () => {
    const flatR = makeRace('run', 1000, 3, 'matched', 5), hillR = makeRace('run', 1000, 3, 'matched', 5);
    for (let i = 0; i < 1000; i++) { stepRace(flatR, 0.5, { gradeAt: flat, me: 0, run: { refSpeedKmh: 10 }, roll: () => 0.5 }); stepRace(hillR, 0.5, { gradeAt: () => 6, me: 0, run: { refSpeedKmh: 10 }, roll: () => 0.5 }); }
    const ft = flatR.bots.map((b) => b.finishT!), ht = hillR.bots.map((b) => b.finishT!);
    expect(Math.min(...ft)).toBeGreaterThan(300); expect(Math.max(...ft)).toBeLessThan(420); // 6:00/km ± ability
    expect(ht[0]).toBeGreaterThan(ft[0]);
  });

  it('standings, draft and ordinals', () => {
    const race = makeRace('bike', 1000, 3, 'matched', 9);
    race.bots[0].d = 500; race.bots[1].d = 300; race.bots[2].d = 100;
    expect(standings(race, 400).map((p) => p.name)[1]).toBe('You');
    expect(inDraft(race, 495)).toBe(true);
    expect(inDraft(race, 400)).toBe(false);
    expect([1, 2, 3, 4, 11, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '22nd']);
  });
});
