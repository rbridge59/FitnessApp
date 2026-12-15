import { describe, expect, it } from 'vitest';
import { bestAverage, powerZoneOf, powerZones, zoneUpdates } from '../sim/zones';
import { buildPlan, mondayOf, type PlanSetup } from '../plan/weekPlan';
import { parsePm5Extra1, parsePm5General, parseRowerData, splitFromWatts, wattsFromSplit } from '../ble/rower';
import { fitWorkout, garminWorkout, icsOf } from '../plan/export';
import { feedbackFor, tipsFor } from '../coach/tips';
import { Decoder, Stream } from '@garmin/fitsdk';

const dv = (bytes: number[]) => new DataView(new Uint8Array(bytes).buffer);

describe('zones', () => {
  it('builds 7 power zones from FTP', () => {
    const z = powerZones(250);
    expect(z).toHaveLength(7);
    expect(powerZoneOf(250, 250)).toBe(5);
    expect(powerZoneOf(120, 250)).toBe(1);
  });
  it('finds the best rolling average', () => {
    const v = [...Array(100).fill(100), ...Array(20).fill(300), ...Array(100).fill(100)];
    expect(bestAverage(v, 20)).toBe(300);
    expect(bestAverage([1, 2], 20)).toBeUndefined();
  });
  it('only raises zones, never lowers them', () => {
    expect(zoneUpdates({ ftp: 200 }, { best20W: 240 })[0]).toMatchObject({ what: 'ftp', to: 228 });
    expect(zoneUpdates({ ftp: 250 }, { best20W: 240 })).toHaveLength(0);
    expect(zoneUpdates({ ftp: 200, split2kS: 120 }, { best20Split: 125 })[0]).toMatchObject({ what: 'row', to: 116 });
  });
});

describe('week plan', () => {
  const setup: PlanSetup = { goal: 'fitness', level: 'regular', weeks: 8, start: mondayOf(new Date('2027-01-06')), minutes: [45, 0, 60, 0, 45, 90, 0], machines: { bike: true, run: true, row: false, strength: false } } as PlanSetup;
  const plan = buildPlan(setup);
  it('uses only the days you have', () => {
    expect(plan.length).toBe(8 * 4);
    for (const s of plan) {
      const day = (new Date(`${s.date}T12:00:00`).getDay() + 6) % 7;
      expect(setup.minutes[day]).toBeGreaterThan(0);
      expect(s.minutes).toBeLessThanOrEqual(setup.minutes[day]);
    }
  });
  it('puts the long session on the longest day and keeps hard days apart', () => {
    const wk1 = plan.filter((s) => s.week === 1);
    expect(wk1.find((s) => s.type === 'long')?.date).toBe('2027-01-09');
    const hard = new Set(['tempo', 'sweetspot', 'threshold', 'vo2', 'test']);
    const days = wk1.filter((s) => hard.has(s.type)).map((s) => new Date(`${s.date}T12:00:00`).getTime() / 864e5);
    for (let i = 1; i < days.length; i++) expect(days[i] - days[i - 1]).toBeGreaterThan(1);
  });
  it('has an easier 4th week and tests in the last week', () => {
    const vol = (w: number) => plan.filter((s) => s.week === w).reduce((a, s) => a + s.minutes, 0);
    expect(vol(4)).toBeLessThan(vol(3));
    expect(plan.filter((s) => s.week === 8).some((s) => s.type === 'test')).toBe(true);
  });
  it('every cardio session has a workout to run', () => {
    for (const s of plan) expect(s.bike ?? s.run ?? s.row).toBeTruthy();
  });
  it('exports to Garmin, FIT and calendar', () => {
    const bike = plan.find((s) => s.machine === 'bike' && s.type !== 'test')!;
    const g = garminWorkout(bike, { ftp: 250 });
    expect(g.sportType.sportTypeKey).toBe('cycling');
    expect(g.workoutSegments[0].workoutSteps.length).toBeGreaterThan(0);
    const fit = fitWorkout(bike, { ftp: 250 });
    const { messages, errors } = new Decoder(Stream.fromByteArray(fit)).read();
    expect(errors).toHaveLength(0);
    expect(messages.workoutStepMesgs?.length).toBe(g.workoutSegments[0].workoutSteps.length);
    expect(icsOf(plan.slice(0, 2))).toContain('BEGIN:VEVENT');
  });
});

describe('rower', () => {
  it('parses FTMS rower data', () => {
    // flags: distance (0x04) + pace (0x08) + power (0x20) + elapsed (0x800); stroke rate present (bit0 clear)
    const d = parseRowerData(dv([0x2c, 0x08, 56, 0x2a, 0x00, 0xe8, 0x03, 0x00, 0x78, 0x00, 0xc8, 0x00, 0x3c, 0x00]));
    expect(d).toMatchObject({ strokeRate: 28, strokes: 42, distanceM: 1000, splitS: 120, powerW: 200, elapsedS: 60 });
  });
  it('parses Concept2 PM5 notifications', () => {
    expect(parsePm5General(dv([0x70, 0x17, 0, 0x10, 0x27, 0, 0, 0, 0, 0]))).toMatchObject({ elapsedS: 60, distanceM: 1000 });
    const x = parsePm5Extra1(dv([0, 0, 0, 0, 0, 26, 140, 0xe0, 0x2e, 0, 0]));
    expect(x.strokeRate).toBe(26); expect(x.heartRate).toBe(140); expect(x.splitS).toBe(120);
  });
  it('converts split and watts both ways', () => {
    expect(Math.round(wattsFromSplit(120))).toBe(203);
    expect(Math.round(splitFromWatts(wattsFromSplit(110)))).toBe(110);
  });
});

describe('coach tips', () => {
  it('gives tips and feedback', () => {
    const t = tipsFor({ machine: 'bike', minutes: 60, type: 'threshold', hardMinutes: 24 }, { readiness: 40 });
    expect(t.tips.length).toBeGreaterThan(1);
    expect(feedbackFor({ machine: 'run', minutes: 30, type: 'endurance', hardMinutes: 0 }, { durationS: 900, plannedS: 1800 }).length).toBeGreaterThan(0);
  });
});
