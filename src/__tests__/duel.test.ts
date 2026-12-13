import { describe, expect, it } from 'vitest';
import { courseD, fairRunKm, lead, progress } from '../sim/duel';

describe('bike vs treadmill duel', () => {
  const L = 6000;
  it('places each athlete on the route by their own progress', () => {
    expect(courseD({ d: 4500, targetM: 9000, finishT: null }, L)).toBe(3000);
    expect(courseD({ d: 1500, targetM: 3000, finishT: null }, L)).toBe(3000);
    expect(progress({ d: 4000, targetM: 3000, finishT: null })).toBe(1);
    expect(fairRunKm(9, 3)).toBe(3);
  });
  it('works out the leader and the time gap', () => {
    const bike = { d: 6000, targetM: 9000, finishT: null }, run = { d: 1500, targetM: 3000, finishT: null };
    const l = lead(bike, run, L, 9, 3); // bike at 4000 m of course, runner at 3000 m
    expect(l.leader).toBe('bike');
    expect(Math.round(l.metres)).toBe(1000);
    expect(Math.round(l.seconds!)).toBe(167); // runner covers course at 3 * 6000/3000 = 6 m/s
    expect(lead({ ...bike, finishT: 1200 }, { ...run, finishT: 1100 }, L, 0, 0)).toMatchObject({ leader: 'run', seconds: 100 });
  });
});
