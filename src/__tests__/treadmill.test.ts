import { describe, expect, it } from 'vitest';
import { encodeTargetIncline, encodeTargetSpeed, parseTreadmillData } from '../ble/treadmill';
import { WORKOUTS, stepAt, targetSpeed, totalSeconds } from '../sim/workouts';

describe('treadmill FTMS', () => {
  it('parses speed, distance, incline and HR', () => {
    // flags: distance(0x04) + incline(0x08) + HR(0x100)
    const b = new DataView(new ArrayBuffer(2 + 2 + 3 + 4 + 1));
    b.setUint16(0, 0x010c, true); b.setUint16(2, 1050, true);
    b.setUint16(4, 1234 & 0xffff, true); b.setUint8(6, 0);
    b.setInt16(7, 55, true); b.setInt16(9, 31, true); b.setUint8(11, 142);
    expect(parseTreadmillData(b)).toEqual({ speedKmh: 10.5, distanceM: 1234, inclinePct: 5.5, heartRate: 142 });
  });
  it('encodes speed and incline commands', () => {
    expect([...encodeTargetSpeed(8.5)]).toEqual([0x02, 0x52, 0x03]);
    expect([...encodeTargetIncline(-1.5)]).toEqual([0x03, 0xf1, 0xff]);
  });
});

describe('workouts', () => {
  it('finds the active step and ends cleanly', () => {
    const w = WORKOUTS.find((x) => x.id === 'walk-easy')!;
    expect(totalSeconds(w)).toBe(1800);
    expect(stepAt(w, 0)!.step.label).toBe('Warm up');
    expect(stepAt(w, 301)!.index).toBe(1);
    expect(stepAt(w, 1800)).toBeUndefined();
  });
  it('scales by intensity and caps at max speed', () => {
    const s = { label: 'x', minutes: 1, speedKmh: 12, inclinePct: 0 };
    expect(targetSpeed(s, 90, 20)).toBe(10.8);
    expect(targetSpeed(s, 120, 13)).toBe(13);
  });
  it('every workout has sensible targets', () => {
    for (const w of WORKOUTS) for (const s of w.steps) { expect(s.speedKmh).toBeGreaterThan(2); expect(s.speedKmh).toBeLessThan(16); expect(s.inclinePct).toBeLessThanOrEqual(12); }
  });
});
