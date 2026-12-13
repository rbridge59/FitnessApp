import { describe, expect, it } from 'vitest';
import { derive, parseBodyComposition, parseWeight } from '../ble/scale';

const dv = (bytes: number[]) => new DataView(new Uint8Array(bytes).buffer);
const u16 = (n: number) => [n & 0xff, n >> 8];

describe('scale parsing', () => {
  it('reads weight in kg with BMI and height', () => {
    const r = parseWeight(dv([0x08, ...u16(16480), ...u16(254), ...u16(1800)]));
    expect(r.weightKg).toBeCloseTo(82.4); expect(r.bmi).toBe(25.4); expect(r.heightM).toBe(1.8);
  });
  it('reads weight in pounds', () => {
    expect(parseWeight(dv([0x01, ...u16(18166)])).weightKg).toBeCloseTo(82.4, 1);
  });
  it('reads a body composition packet', () => {
    // flags: BMR(0x08) muscle%(0x10) water(0x100) impedance(0x200) weight(0x400)
    const flags = 0x0718;
    const r = parseBodyComposition(dv([...u16(flags), ...u16(213), ...u16(7531), ...u16(412), ...u16(9800), ...u16(5123), ...u16(16480)]));
    expect(r.fatPct).toBe(21.3); expect(r.bmrKcal).toBe(1800); expect(r.musclePct).toBe(41.2);
    expect(r.waterKg).toBeCloseTo(49); expect(r.impedanceOhm).toBeCloseTo(512.3); expect(r.weightKg).toBeCloseTo(82.4); expect(r.more).toBe(false);
  });
  it('derives fat mass, water % and BMI', () => {
    const d = derive({ weightKg: 80, fatPct: 20, waterKg: 44 }, 180);
    expect(d.fatKg).toBe(16); expect(d.waterPct).toBe(55); expect(d.bmi).toBe(24.7);
  });
});
