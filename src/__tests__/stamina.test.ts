import { describe, expect, it } from 'vitest';
import { STAMINA, sessionMinutes } from '../sim/stamina';
import { targetAt } from '../sim/bikeWorkouts';

describe('Stamina 10 plan', () => {
  it('has 10 weeks of 4 sessions alternating bike and treadmill', () => {
    expect(STAMINA).toHaveLength(40);
    for (const s of STAMINA) expect(s.machine).toBe(s.n % 2 ? 'bike' : 'run');
    expect(new Set(STAMINA.map((s) => s.id)).size).toBe(40);
  });
  it('has lighter recovery weeks and a final FTP test', () => {
    const week = (w: number) => STAMINA.filter((s) => s.week === w).reduce((a, s) => a + sessionMinutes(s), 0);
    expect(week(4)).toBeLessThan(week(3));
    expect(week(8)).toBeLessThan(week(7));
    expect(STAMINA.find((s) => s.id === 'st-10-3')!.bike!.ramp).toBe(true);
  });
  it('bike sessions give watts from FTP', () => {
    const s = STAMINA.find((x) => x.id === 'st-5-1')!.bike!;
    expect(targetAt(s, 15 * 60, 250).watts).toBe(230); // 92% of 250 in the first threshold block
  });
});
