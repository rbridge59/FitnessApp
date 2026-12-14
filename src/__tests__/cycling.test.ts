import { describe, expect, it, beforeEach } from 'vitest';
import { BIKE_WORKOUTS, bestAverage, ftpFromRamp, targetAt, workoutLength, zoneFor } from '../sim/bikeWorkouts';
import { encodeTargetPower } from '../ble/ftms';
import { ghostDistance, ghostGap, loadGhost, offerGhost } from '../sim/ghosts';
import { computeBadges } from '../sim/badges';
import type { WorkoutSummary } from '../activity';

describe('ERG', () => {
  it('encodes Set Target Power as op 0x05 + sint16 LE', () => {
    expect([...encodeTargetPower(250)]).toEqual([0x05, 250, 0]);
    expect([...encodeTargetPower(300)]).toEqual([0x05, 0x2c, 0x01]);
  });
});

describe('bike workouts', () => {
  const ss = BIKE_WORKOUTS.find((w) => w.id === 'sweet-spot')!;
  it('ramps the warm up and holds sweet spot', () => {
    expect(targetAt(ss, 0, 200).watts).toBe(90);
    expect(targetAt(ss, 599, 200).watts).toBeGreaterThan(135);
    expect(targetAt(ss, 700, 200)).toMatchObject({ watts: 180, interval: { label: 'Sweet spot' } });
    expect(targetAt(ss, workoutLength(ss) + 1, 200).done).toBe(true);
  });
  it('ramp test steps 20 W a minute', () => {
    const r = BIKE_WORKOUTS.find((w) => w.ramp)!;
    expect(targetAt(r, 0, 200).watts).toBe(100);
    expect(targetAt(r, 125, 200).watts).toBe(140);
  });
  it('FTP is 75% of best minute', () => {
    const p = [...Array(120).fill(150), ...Array(60).fill(320), ...Array(30).fill(100)];
    expect(bestAverage(p, 60)).toBe(320);
    expect(ftpFromRamp(p)).toBe(240);
  });
  it('zones', () => { expect(zoneFor(50).n).toBe(1); expect(zoneFor(95).n).toBe(4); expect(zoneFor(200).n).toBe(7); });
});

describe('ghosts', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), clear: () => m.clear() };
  });
  const ride = (speed: number, len: number) => Array.from({ length: Math.ceil(len / speed) }, (_, i) => ({ elapsed: i + 1, distance: Math.min(len, (i + 1) * speed) }));
  it('keeps only faster rides and interpolates', () => {
    expect(offerGhost('R', ride(10, 1000), 1000)).toBe(true);
    expect(offerGhost('R', ride(8, 1000), 1000)).toBe(false);
    const g = loadGhost('R')!;
    expect(g.seconds).toBe(100);
    expect(ghostDistance(g, 50)).toBeCloseTo(500, -1);
    expect(ghostGap(g, 40, 500)).toBeCloseTo(10, 0); // ghost reached 500 m at 50 s
    expect(offerGhost('R', ride(12.5, 1000), 1000)).toBe(true);
  });
  it('ignores unfinished rides', () => { expect(offerGhost('S', ride(10, 500), 1000)).toBe(false); });
});

describe('badges', () => {
  it('awards and levels up', () => {
    const w = (kind: WorkoutSummary['kind'], day: number, km: number, climbM = 0): WorkoutSummary => ({ kind, name: 'x', start: new Date(2026, 11, day, 9).toISOString(), durationS: 3600, distanceM: km * 1000, avgSpeedKmh: 30, climbM });
    const ws = [w('bike', 1, 55, 600), w('run', 2, 5), w('strength', 3, 0), w('bike', 4, 30), w('bike', 5, 20)];
    const r = computeBadges(ws, [200, 220]);
    const got = r.badges.filter((b) => b.earned).map((b) => b.id);
    expect(got).toEqual(expect.arrayContaining(['first-ride', 'fifty-km', 'hundred-week', 'streak', 'all-rounder', 'ftp-up']));
    expect(got).not.toContain('thousand');
    expect(r.level).toBeGreaterThan(1);
    expect(r.xp).toBeGreaterThanOrEqual(r.levelStartXp);
  });
});

import { bikeKcal, runKcalPerMin, stepsPerMin } from '../sim/calories';
import { parseTreadmillData } from '../ble/treadmill';
describe('calories and steps', () => {
  it('estimates treadmill kcal sensibly', () => {
    // 80 kg running 10 km/h flat: ~ 13 kcal/min; walking 5 km/h: ~ 4.5 kcal/min.
    expect(runKcalPerMin(10, 0, 80)).toBeGreaterThan(12);
    expect(runKcalPerMin(10, 0, 80)).toBeLessThan(15);
    expect(runKcalPerMin(5, 0, 80)).toBeGreaterThan(3.5);
    expect(runKcalPerMin(5, 5, 80)).toBeGreaterThan(runKcalPerMin(5, 0, 80));
    expect(bikeKcal(200 * 3600)).toBe(720);
  });
  it('estimates steps per minute', () => {
    expect(stepsPerMin(5)).toBeGreaterThan(110);
    expect(stepsPerMin(10)).toBeGreaterThan(150);
    expect(stepsPerMin(0)).toBe(0);
  });
  it('reads FTMS treadmill energy', () => {
    const b = new DataView(new ArrayBuffer(9));
    b.setUint16(0, 0x0080, true); b.setUint16(2, 850, true); b.setUint16(4, 123, true); b.setUint16(6, 0xffff, true); b.setUint8(8, 0xff);
    expect(parseTreadmillData(b)).toMatchObject({ speedKmh: 8.5, kcal: 123 });
  });
});
