import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS, decodeProtobuf, detectShifts, findChangedSignal, signalsFromMessage } from '../ble/zwiftController';
import { gearFactor, resistanceForGear, NEUTRAL_GEAR, GEAR_COUNT } from '../sim/gears';

const pb = (...pairs: [number, number][]) => {
  const out: number[] = [];
  const varint = (v: number) => { do { let b = v & 0x7f; v = Math.floor(v / 128); if (v) b |= 0x80; out.push(b); } while (v); };
  for (const [f, v] of pairs) { varint(f * 8); varint(v); }
  return new Uint8Array(out);
};

describe('Zwift controller protocol', () => {
  it('decodes protobuf varints, including multi-byte', () => {
    expect(decodeProtobuf(pb([1, 1], [2, 300]))).toEqual([{ field: 1, wire: 0, value: 1 }, { field: 2, wire: 0, value: 300 }]);
  });

  it('detects a Click "+" press and ignores the release', () => {
    const idle = signalsFromMessage(55, pb([1, 1], [2, 1]));
    const plus = signalsFromMessage(55, pb([1, 0], [2, 1]));
    expect(detectShifts(idle, plus, DEFAULT_BINDINGS)).toEqual({ up: 1, down: 0 });
    expect(detectShifts(plus, idle, DEFAULT_BINDINGS)).toEqual({ up: 0, down: 0 });
    expect(detectShifts(plus, plus, DEFAULT_BINDINGS)).toEqual({ up: 0, down: 0 }); // held, not repeated
  });

  it('tells left and right Play controllers apart', () => {
    const left = signalsFromMessage(7, pb([1, 1], [6, 0]));
    expect(left['7.L.6']).toBe(0);
    expect(detectShifts({ '7.L.6': 1 }, left, DEFAULT_BINDINGS)).toEqual({ up: 0, down: 1 });
  });

  it('splits bitmaps into bits and learns a changed button', () => {
    const idle = signalsFromMessage(35, pb([1, 0xffffffff]));
    const pressed = signalsFromMessage(35, pb([1, 0xffffffff - 2 ** 9]));
    expect(findChangedSignal(idle, pressed)).toEqual({ signal: '35.1.b9', idle: 1 });
    const learned = { shiftUp: [{ signal: '35.1.b9', idle: 1 }], shiftDown: [] };
    expect(detectShifts(idle, pressed, learned)).toEqual({ up: 1, down: 0 });
  });
});

describe('virtual gears', () => {
  it('is neutral in the middle gear and increases monotonically', () => {
    expect(gearFactor(NEUTRAL_GEAR)).toBeCloseTo(1);
    for (let g = 2; g <= GEAR_COUNT; g++) expect(gearFactor(g)).toBeGreaterThan(gearFactor(g - 1));
  });

  it('keeps the grade for the Climb and moves resistance into crr/cw', () => {
    const hard = resistanceForGear(5, 1.5);
    expect(hard.gradePct).toBe(5);
    expect(hard.crr).toBeGreaterThan(0.004);
    expect(hard.cw).toBeCloseTo(0.765);
    const easy = resistanceForGear(0, 0.6);
    expect(easy.crr).toBeCloseTo(0.0024);
    expect(resistanceForGear(10, 0.5).crr).toBe(0); // can't go below zero on steep climbs
    expect(resistanceForGear(5, 1.8).crr).toBeLessThanOrEqual(0.0255);
  });
});
