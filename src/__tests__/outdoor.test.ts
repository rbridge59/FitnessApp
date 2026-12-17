import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { fillHeartRate, fmtPace, haversine, outdoorKcalPerMin, splits, StepCounter, Track } from '../outdoor/track';
import { readFit, perSecond } from '../outdoor/importFile';
import { summariseOutdoor } from '../outdoor/save';
import { encodeActivity, type Sample } from '../fit/exportFit';
import { packStream, unpackStream } from '../activity';
// @ts-expect-error plain JS server module
import { fitFromZip } from '../../server/garmin.mjs';

// A straight walk north from a point in the UK at 1.4 m/s, one sample a second.
const LAT0 = 52.0, LON0 = -1.0;
const mPerDegLat = 111_195;
function walk(seconds: number, speed = 1.4, hr = (i: number) => 100 + Math.floor(i / 60)): Sample[] {
  const t0 = Date.UTC(2026, 11, 16, 9, 0, 0);
  return Array.from({ length: seconds }, (_, i) => ({
    time: new Date(t0 + i * 1000), distance: i * speed, speed, altitude: 50 + i * 0.01,
    lat: LAT0 + (i * speed) / mPerDegLat, lon: LON0, heartRate: hr(i), steps: Math.round(i * 1.8), cadence: 108,
  }));
}

describe('GPS track', () => {
  it('measures distance between points', () => {
    expect(haversine(LAT0, LON0, LAT0 + 1000 / mPerDegLat, LON0)).toBeCloseTo(1000, 0);
  });
  it('adds real movement, ignores jitter, glitches and inaccurate fixes', () => {
    const t = new Track('walk');
    const at = (s: number, m: number, acc = 5) => t.add({ t: s * 1000, lat: LAT0 + m / mPerDegLat, lon: LON0, acc });
    at(0, 0);
    for (let s = 1; s <= 60; s++) at(s, s * 1.4);
    expect(t.distance).toBeCloseTo(84, 0);
    expect(at(61, 84.5)).toBe(0); // 0.5 m: jitter
    expect(at(62, 400)).toBe(0); // 300 m in a second: glitch
    expect(at(63, 90, 80)).toBe(0); // 80 m accuracy: ignored
    expect(t.speed).toBeGreaterThan(0);
  });
  it('knows when you have stopped (auto-pause)', () => {
    const t = new Track('run');
    for (let s = 0; s <= 10; s++) t.add({ t: s * 1000, lat: LAT0, lon: LON0, acc: 5 });
    expect(t.stopped).toBe(true);
    for (let s = 11; s <= 20; s++) t.add({ t: s * 1000, lat: LAT0 + ((s - 10) * 3) / mPerDegLat, lon: LON0, acc: 5 });
    expect(t.stopped).toBe(false);
  });
  it('counts climb in steps so altitude noise does not add up', () => {
    const t = new Track('walk');
    for (let s = 0; s < 100; s++) t.add({ t: s * 1000, lat: LAT0 + (s * 1.4) / mPerDegLat, lon: LON0, acc: 5, alt: 50 + (s % 2 ? 1.5 : -1.5) });
    expect(t.climb).toBeLessThan(4);
    for (let s = 100; s < 300; s++) t.add({ t: s * 1000, lat: LAT0 + (s * 1.4) / mPerDegLat, lon: LON0, acc: 5, alt: 50 + (s - 100) * 0.1 });
    expect(t.climb).toBeGreaterThan(14);
  });
});

describe('step counter', () => {
  it('counts one step per acceleration peak', () => {
    const c = new StepCounter();
    // 2 steps a second for 10 s, sampled at 50 Hz.
    for (let i = 0; i < 500; i++) c.feed(9.81 + 3 * Math.sin((i / 50) * 2 * Math.PI * 2), i * 20);
    expect(c.steps).toBeGreaterThanOrEqual(18);
    expect(c.steps).toBeLessThanOrEqual(21);
  });
  it('ignores a phone lying still', () => {
    const c = new StepCounter();
    for (let i = 0; i < 500; i++) c.feed(9.81 + (i % 3) * 0.05, i * 20);
    expect(c.steps).toBe(0);
  });
});

describe('stages (splits)', () => {
  const s = walk(1800); // 2.52 km
  it('cuts per km with time, pace, heart rate and steps', () => {
    const sp = splits(s, 'km');
    expect(sp).toHaveLength(3);
    expect(sp[0].partial).toBe(false);
    expect(sp[0].paceSPerKm).toBeCloseTo(1000 / 1.4, -1);
    expect(fmtPace(sp[0].paceSPerKm)).toBe('11:54');
    expect(sp[0].avgHr).toBeGreaterThanOrEqual(100);
    expect(sp[1].avgHr!).toBeGreaterThan(sp[0].avgHr!);
    expect(sp[0].steps).toBeGreaterThan(1200);
    expect(sp[2].partial).toBe(true);
    expect(sp[2].label).toBe('2.52 km');
  });
  it('cuts per 500 m, mile and 1,000 steps', () => {
    expect(splits(s, 'half').filter((x) => !x.partial)).toHaveLength(5);
    expect(splits(s, 'mile').filter((x) => !x.partial)).toHaveLength(1);
    const st = splits(s, 'steps');
    expect(st.filter((x) => !x.partial)).toHaveLength(3);
    expect(st[0].steps).toBeGreaterThanOrEqual(1000);
  });
});

describe('heart rate fill-in from the watch', () => {
  it('interpolates between readings every 2 minutes', () => {
    const s = walk(600, 1.4, () => 0).map((x) => ({ ...x, heartRate: undefined }));
    const t0 = s[0].time.getTime();
    const series: [number, number][] = [[t0 - 60000, 90], [t0 + 120000, 110], [t0 + 240000, 130], [t0 + 360000, 120], [t0 + 480000, 115], [t0 + 600000, 100]];
    expect(fillHeartRate(s, series)).toBe(600);
    expect(s[180].heartRate).toBe(120);
  });
});

describe('calories', () => {
  it('walking uphill burns more than flat, riding uses power', () => {
    expect(outdoorKcalPerMin('walk', 1.4, 8, 80)).toBeGreaterThan(outdoorKcalPerMin('walk', 1.4, 0, 80));
    const ride = outdoorKcalPerMin('ride', 7, 0, 80);
    expect(ride).toBeGreaterThan(5); expect(ride).toBeLessThan(15);
  });
});

describe('saving and importing', () => {
  it('keeps steps and GPS in the saved stream', () => {
    const back = unpackStream(JSON.parse(JSON.stringify(packStream(walk(120)))));
    expect(back[100].steps).toBe(180);
    expect(back[100].lat).toBeCloseTo(LAT0 + 140 / mPerDegLat, 5);
  });
  it('summarises an outdoor walk', () => {
    const w = summariseOutdoor('walk', walk(1800), { kcal: 150, source: 'phone' })!;
    expect(w).toMatchObject({ kind: 'run', outdoor: 'walk', source: 'phone', distanceM: 2519, steps: 3238, kcal: 150 });
    expect(w.name).toBe('Morning walk');
  });
  it('reads back a FIT file with GPS, heart rate and cadence', async () => {
    const fit = encodeActivity(walk(300), 'walking', true);
    const r = await readFit(fit);
    expect(r.sport).toBe('walk');
    const s = perSecond(r.samples);
    expect(s.length).toBe(300);
    expect(s[200].lat).toBeCloseTo(LAT0 + 280 / mPerDegLat, 5);
    expect(s[200].heartRate).toBe(103);
    expect(s[299].steps).toBeGreaterThan(500); // from cadence (FIT keeps strides per minute)
  });
  it('unzips the FIT file Garmin Connect sends', () => {
    const fit = Buffer.from(encodeActivity(walk(90), 'running', true));
    const name = Buffer.from('12345_ACTIVITY.fit');
    const data = deflateRawSync(fit);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(data.length, 18); h.writeUInt32LE(fit.length, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    const zip = Buffer.concat([h, name, data]);
    expect(Buffer.compare(fitFromZip(zip), fit)).toBe(0);
    expect(Buffer.compare(fitFromZip(fit), fit)).toBe(0);
  });
});
