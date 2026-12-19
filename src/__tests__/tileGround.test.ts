import { describe, expect, it } from 'vitest';
import { groundState, mostlyCovered, pickGround } from '../ui/tileGround';

describe('photoreal ground picking', () => {
  it('uses the road surface on open ground', () => {
    const st = groundState();
    for (let i = 0; i < 20; i++) pickGround(st, [102], 100);
    expect(pickGround(st, [102.5], 100)).toEqual({ offset: 2.5, covered: false });
  });

  it('ignores the tree canopy over a woodland path instead of standing on it', () => {
    const st = groundState();
    for (let i = 0; i < 20; i++) pickGround(st, [101], 100);
    const r = pickGround(st, [118], 100); // ray only hits treetops 18 m up
    expect(r.covered).toBe(true);
    expect(r.offset).toBeCloseTo(1, 5);
  });

  it('takes the ground under a canopy when the tiles have both', () => {
    const st = groundState();
    for (let i = 0; i < 10; i++) pickGround(st, [100], 100);
    expect(pickGround(st, [120, 100.5], 100)).toEqual({ offset: 0.5, covered: false });
  });

  it('does not learn the canopy as ground when a run starts in the woods', () => {
    const st = groundState();
    let r = { offset: 0, covered: false };
    for (let i = 0; i < 50; i++) r = pickGround(st, [115 + (i % 5)], 100);
    expect(r.offset).toBe(6);
    expect(r.covered).toBe(true);
    expect(mostlyCovered(st)).toBe(true);
  });

  it('keeps following real hills', () => {
    const st = groundState();
    let r = { offset: 0, covered: false };
    for (let i = 0; i < 30; i++) r = pickGround(st, [100 + i * 0.1 + 3], 100 + i * 0.1);
    expect(r.offset).toBeCloseTo(3, 5);
    expect(mostlyCovered(st)).toBe(false);
  });
});
