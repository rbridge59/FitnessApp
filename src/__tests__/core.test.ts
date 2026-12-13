import { describe, expect, it } from 'vitest';
import { Decoder, Stream } from '@garmin/fitsdk';
import { encodeSimulation, parseIndoorBikeData } from '../ble/ftms';
import { parseHeartRate } from '../ble/heartRate';
import { DEFAULT_RIDER, steadySpeed, stepSpeed } from '../sim/physics';
import { BUILT_IN_ROUTES, buildRoute, gradeAt } from '../sim/route';
import { encodeActivity } from '../fit/exportFit';

const dv = (bytes: number[]) => new DataView(new Uint8Array(bytes).buffer);

describe('FTMS', () => {
  it('parses speed, cadence and power from Indoor Bike Data', () => {
    // flags 0x0044: speed present (bit0 clear), cadence (bit2), power (bit6)
    const d = parseIndoorBikeData(dv([0x44, 0x00, 0xc4, 0x09, 0xaa, 0x00, 0xfa, 0x00]));
    expect(d.speedKmh).toBeCloseTo(25.0);
    expect(d.cadence).toBe(85);
    expect(d.power).toBe(250);
  });

  it('skips optional fields it does not use and reads heart rate', () => {
    // flags: avg speed (1), distance (4), power (6), energy (8), HR (9) => 0x0352
    const d = parseIndoorBikeData(dv([0x52, 0x03, 0x10, 0x27, 0, 0, 0x10, 0x27, 0x00, 0x50, 0x00, 1, 0, 2, 0, 3, 0x8c]));
    expect(d.speedKmh).toBeCloseTo(100);
    expect(d.distanceM).toBe(10000);
    expect(d.power).toBe(80);
    expect(d.heartRate).toBe(140);
  });

  it('encodes simulation parameters with 0.01% grade resolution', () => {
    const b = encodeSimulation({ gradePct: 5.5 });
    const v = new DataView(b.buffer);
    expect(b[0]).toBe(0x11);
    expect(v.getInt16(3, true)).toBe(550);
    expect(encodeSimulation({ gradePct: -3 })[3]).toBe(0xd4); // -300 little-endian low byte
    expect(b[5]).toBe(40); // crr 0.004
  });

  it('parses 8 and 16 bit heart rate', () => {
    expect(parseHeartRate(dv([0x00, 72]))).toBe(72);
    expect(parseHeartRate(dv([0x01, 0x2c, 0x01]))).toBe(300);
  });
});

describe('physics', () => {
  it('gives realistic speeds', () => {
    const flat = steadySpeed(200, 0, DEFAULT_RIDER) * 3.6;
    const climb = steadySpeed(250, 8, DEFAULT_RIDER) * 3.6;
    expect(flat).toBeGreaterThan(30); expect(flat).toBeLessThan(37);
    expect(climb).toBeGreaterThan(9); expect(climb).toBeLessThan(13);
  });

  it('converges towards steady speed', () => {
    let v = 0;
    for (let i = 0; i < 400; i++) v = stepSpeed(v, 200, 0, 0.25, DEFAULT_RIDER);
    expect(v).toBeCloseTo(steadySpeed(200, 0, DEFAULT_RIDER), 1);
  });
});

describe('routes', () => {
  it('computes grade on a constant slope', () => {
    const r = buildRoute('ramp', [{ d: 0, ele: 0 }, { d: 1000, ele: 50 }]);
    expect(gradeAt(r, 500)).toBeCloseTo(5, 1);
    expect(r.ascentM).toBeCloseTo(50, 0);
  });

  it('built-in routes have sensible gradients', () => {
    for (const r of BUILT_IN_ROUTES) {
      for (let d = 0; d < r.lengthM; d += 100) expect(Math.abs(gradeAt(r, d))).toBeLessThan(15);
    }
  });
});

describe('FIT export', () => {
  it('produces a file the Garmin SDK can decode', () => {
    const t0 = Date.UTC(2026, 11, 13, 14, 0, 0);
    const samples = Array.from({ length: 60 }, (_, i) => ({
      time: new Date(t0 + i * 1000), power: 200, cadence: 90, heartRate: 140, speed: 9, distance: i * 9, altitude: 50,
    }));
    const bytes = encodeActivity(samples);
    const decoder = new Decoder(Stream.fromByteArray(bytes));
    expect(decoder.isFIT()).toBe(true);
    expect(decoder.checkIntegrity()).toBe(true);
    const { messages, errors } = decoder.read();
    expect(errors).toHaveLength(0);
    expect(messages.recordMesgs).toHaveLength(60);
    expect(messages.sessionMesgs?.[0].avgPower).toBe(200);
    expect(messages.sessionMesgs?.[0].sport).toBe('cycling');
  });
});

import { bearing, lerpAngle } from '../sim/bearing';
describe('camera heading', () => {
  it('computes compass bearings', () => {
    expect(bearing({ lat: 51, lon: 0 }, { lat: 51.01, lon: 0 })).toBeCloseTo(0, 0);
    expect(bearing({ lat: 51, lon: 0 }, { lat: 51, lon: 0.01 })).toBeCloseTo(90, 0);
  });
  it('turns the short way round', () => {
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(0, 5);
    expect(lerpAngle(10, 350, 0.5)).toBeCloseTo(0, 5);
  });
});
