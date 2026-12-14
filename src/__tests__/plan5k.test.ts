import { beforeEach, describe, expect, it } from 'vitest';
import { PLAN_5K, markPlan5k, nextPlan5k, plan5kDone } from '../sim/plan5k';
import { totalSeconds } from '../sim/workouts';

const jogMin = (id: string) => PLAN_5K.find((w) => w.id === id)!.steps.filter((s) => s.speedKmh >= 8).reduce((a, s) => a + s.minutes, 0);

describe('walk to 5K plan', () => {
  beforeEach(() => { const m = new Map<string, string>(); globalThis.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as Storage; });
  it('has 9 weeks of 3 runs that build up', () => {
    expect(PLAN_5K).toHaveLength(27);
    const w = (n: number) => jogMin(`p5k-${n}-1`);
    for (let n = 2; n <= 9; n++) expect(w(n)).toBeGreaterThanOrEqual(w(n - 1));
    expect(jogMin('p5k-9-2')).toBe(30);
    for (const s of PLAN_5K) expect(totalSeconds(s)).toBeLessThanOrEqual(50 * 60);
  });
  it('remembers progress', () => {
    expect(nextPlan5k()?.id).toBe('p5k-1-1');
    markPlan5k('p5k-1-1'); markPlan5k('p5k-1-1');
    expect(plan5kDone()).toEqual(['p5k-1-1']);
    expect(nextPlan5k()?.id).toBe('p5k-1-2');
  });
});
