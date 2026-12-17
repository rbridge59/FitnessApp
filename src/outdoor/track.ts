// Outdoor recording: GPS clean-up, distance, auto-pause, step counting, calories and splits.
// Pure functions and small classes so they can be tested without a phone.
import type { Sample } from '../fit/exportFit';
import { runKcalPerMin } from '../sim/calories';

export type OutdoorSport = 'walk' | 'run' | 'ride';
export const SPORTS: { id: OutdoorSport; label: string; icon: string }[] = [
  { id: 'walk', label: 'Walk', icon: '🚶' }, { id: 'run', label: 'Run', icon: '🏃' }, { id: 'ride', label: 'Ride', icon: '🚴' },
];
export const sportIcon = (s?: OutdoorSport) => SPORTS.find((x) => x.id === s)?.icon ?? '📍';
/** The history "kind" each outdoor sport is filed under (walks and runs sit with runs, rides with bike). */
export const kindOf = (s: OutdoorSport): 'bike' | 'run' => (s === 'ride' ? 'bike' : 'run');

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;
/** Distance in metres between two lat/lon points. */
export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface Fix { t: number; lat: number; lon: number; acc: number; alt?: number | null; altAcc?: number | null }

/** Fastest believable speed (m/s) for each sport: faster jumps are GPS glitches. */
const MAX_SPEED: Record<OutdoorSport, number> = { walk: 4, run: 9, ride: 25 };
/** Below this speed for a while, the session pauses itself (when auto-pause is on). */
const PAUSE_SPEED: Record<OutdoorSport, number> = { walk: 0.35, run: 0.6, ride: 1.2 };

/**
 * Turns raw GPS fixes into a clean track: drops inaccurate fixes and impossible jumps, ignores
 * standing-still jitter, and keeps a smoothed altitude and speed.
 */
export class Track {
  distance = 0;
  climb = 0;
  descent = 0;
  speed = 0;
  lastFix: Fix | null = null;
  altitude: number | null = null;
  private altBase: number | null = null;
  private recent: { t: number; d: number }[] = [];
  sport: OutdoorSport;
  maxAccuracy: number;
  constructor(sport: OutdoorSport, maxAccuracy = 35) { this.sport = sport; this.maxAccuracy = maxAccuracy; }

  /** Add a fix. Returns the metres moved (0 if ignored). */
  add(f: Fix): number {
    if (!(f.acc <= this.maxAccuracy)) return 0;
    this.smoothAltitude(f);
    const prev = this.lastFix;
    if (!prev) { this.lastFix = f; this.pushSpeed(f.t, 0); return 0; }
    const dt = (f.t - prev.t) / 1000;
    if (dt <= 0) return 0;
    const d = haversine(prev.lat, prev.lon, f.lat, f.lon);
    if (d / dt > MAX_SPEED[this.sport] * 1.5) return 0; // glitch: keep the old anchor
    // Jitter: a move smaller than the fixes' own uncertainty isn't movement yet.
    if (d < Math.max(2, Math.min(prev.acc, f.acc) * 0.5)) { this.pushSpeed(f.t, 0); return 0; }
    this.distance += d;
    this.lastFix = f;
    this.pushSpeed(f.t, d);
    return d;
  }

  private pushSpeed(t: number, d: number) {
    this.recent.push({ t, d });
    while (this.recent.length > 1 && t - this.recent[0].t > 8000) this.recent.shift();
    const span = (t - this.recent[0].t) / 1000;
    const dist = this.recent.slice(1).reduce((a, x) => a + x.d, 0);
    this.speed = span >= 2 ? dist / span : this.speed;
  }

  private smoothAltitude(f: Fix) {
    if (f.alt === null || f.alt === undefined || !isFinite(f.alt) || (f.altAcc ?? 0) > 30) return;
    this.altitude = this.altitude === null ? f.alt : this.altitude + (f.alt - this.altitude) * 0.15;
    // Count climb in 3 m steps so GPS altitude noise doesn't add up to fake hills.
    if (this.altBase === null) this.altBase = this.altitude;
    const diff = this.altitude - this.altBase;
    if (diff >= 3) { this.climb += diff; this.altBase = this.altitude; }
    else if (diff <= -3) { this.descent -= diff; this.altBase = this.altitude; }
  }

  /** True when the speed has been under the sport's pause speed (used for auto-pause). */
  get stopped() { return this.speed < PAUSE_SPEED[this.sport]; }
}

/**
 * Counts steps from the phone's motion sensor: a peak in acceleration above a moving baseline,
 * at least 0.25 s after the last one (no one takes more than 4 steps a second).
 */
export class StepCounter {
  steps = 0;
  private avg = 9.81;
  private above = false;
  private lastStep = 0;
  private peak = 0;
  /** Feed one reading (total acceleration in m/s², time in ms). Returns true when a step was counted. */
  feed(mag: number, t: number): boolean {
    this.avg += (mag - this.avg) * 0.02;
    const d = mag - this.avg;
    if (!this.above && d > 1.2) { this.above = true; this.peak = d; }
    else if (this.above) {
      this.peak = Math.max(this.peak, d);
      if (d < 0.2) {
        this.above = false;
        if (t - this.lastStep >= 250 && this.peak > 1.5) { this.lastStep = t; this.steps++; return true; }
      }
    }
    return false;
  }
}

/** kcal per minute outdoors. Walk/run: ACSM equations with the slope; ride: estimated power (work in kJ ≈ kcal). */
export function outdoorKcalPerMin(sport: OutdoorSport, speedMs: number, gradePct: number, kg: number): number {
  if (sport !== 'ride') return runKcalPerMin(speedMs * 3.6, gradePct, kg);
  if (speedMs < 1) return 0;
  const m = kg + 10, g = gradePct / 100;
  const watts = Math.max(0, m * 9.81 * (0.005 + g) * speedMs + 0.5 * 1.2 * 0.4 * speedMs ** 3);
  return (watts * 60) / 1000; // kJ per minute ≈ kcal per minute
}

// ---------- Splits ----------
export type SplitBy = 'km' | 'half' | 'mile' | 'steps';
export const SPLIT_LABEL: Record<SplitBy, string> = { km: 'Every km', half: 'Every 500 m', mile: 'Every mile', steps: 'Every 1,000 steps' };
export interface Split {
  n: number; label: string; from: number; to: number; // sample indexes (inclusive)
  distanceM: number; durationS: number; paceSPerKm: number; speedKmh: number;
  avgHr?: number; maxHr?: number; minHr?: number; steps?: number; cadence?: number; power?: number;
  climbM: number; descentM: number; kcal?: number; partial: boolean;
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined);
const round = (v: number | undefined) => (v === undefined ? undefined : Math.round(v));

/** Cut a session into stages (per km, 500 m, mile or 1,000 steps) with the vitals for each. */
export function splits(samples: Sample[], by: SplitBy = 'km', kcalPerSample?: number[]): Split[] {
  if (samples.length < 2) return [];
  const size = by === 'km' ? 1000 : by === 'half' ? 500 : by === 'mile' ? 1609.344 : 1000;
  const useSteps = by === 'steps';
  if (useSteps && !samples.some((s) => s.steps !== undefined)) return [];
  const measure = (s: Sample) => (useSteps ? s.steps ?? 0 : s.distance);
  const out: Split[] = [];
  let from = 0, n = 1;
  const base0 = measure(samples[0]);
  const close = (to: number, partial: boolean) => {
    const seg = samples.slice(from, to + 1);
    const a = samples[from], b = samples[to];
    const distanceM = b.distance - a.distance;
    const durationS = (b.time.getTime() - a.time.getTime()) / 1000;
    const hr = seg.map((s) => s.heartRate).filter((x): x is number => !!x);
    const cad = seg.map((s) => s.cadence).filter((x): x is number => !!x);
    const pw = seg.map((s) => s.power).filter((x): x is number => x !== undefined);
    let climb = 0, descent = 0;
    for (let i = 1; i < seg.length; i++) { const d = seg[i].altitude - seg[i - 1].altitude; if (d > 0) climb += d; else descent -= d; }
    const unit = by === 'mile' ? 'mi' : by === 'steps' ? 'k steps' : 'km';
    const endAt = useSteps ? n : by === 'half' ? n / 2 : n;
    out.push({
      n, label: partial ? `${useSteps ? ((measure(b) - base0) / 1000).toFixed(1) : ((b.distance - samples[0].distance) / (by === 'mile' ? 1609.344 : 1000)).toFixed(2)} ${unit}` : `${endAt} ${unit}`,
      from, to, distanceM, durationS,
      paceSPerKm: distanceM > 0 ? (durationS / distanceM) * 1000 : 0, speedKmh: durationS > 0 ? (distanceM / durationS) * 3.6 : 0,
      avgHr: round(mean(hr)), maxHr: hr.length ? Math.max(...hr) : undefined, minHr: hr.length ? Math.min(...hr) : undefined,
      steps: a.steps !== undefined && b.steps !== undefined ? Math.round(b.steps - a.steps) : undefined,
      cadence: round(mean(cad)), power: round(mean(pw)), climbM: Math.round(climb), descentM: Math.round(descent),
      kcal: kcalPerSample ? Math.round(kcalPerSample.slice(from + 1, to + 1).reduce((x, y) => x + y, 0)) : undefined, partial,
    });
    from = to; n++;
  };
  for (let i = 1; i < samples.length; i++) if (measure(samples[i]) - base0 >= n * size) close(i, false);
  if (from < samples.length - 1 && samples[samples.length - 1].time.getTime() - samples[from].time.getTime() >= 10000) close(samples.length - 1, true);
  return out;
}

/** Pace as m:ss per km (or "–"). */
export function fmtPace(sPerKm: number): string {
  if (!isFinite(sPerKm) || sPerKm <= 0 || sPerKm > 3600) return '–';
  const m = Math.floor(sPerKm / 60), s = Math.round(sPerKm % 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Fill in heart rate from a coarse all-day series (e.g. a Garmin watch's reading every 2 minutes),
 * interpolating between readings. Only touches samples with no heart rate of their own.
 */
export function fillHeartRate(samples: Sample[], series: [number, number][]): number {
  const pts = series.filter(([t, v]) => v > 0 && isFinite(t)).sort((a, b) => a[0] - b[0]);
  if (!pts.length) return 0;
  let j = 0, filled = 0;
  for (const s of samples) {
    if (s.heartRate) continue;
    const t = s.time.getTime();
    while (j < pts.length - 1 && pts[j + 1][0] <= t) j++;
    const a = pts[j], b = pts[j + 1];
    let v: number | undefined;
    if (t < a[0]) v = a[0] - t <= 180000 ? a[1] : undefined;
    else if (!b) v = t - a[0] <= 180000 ? a[1] : undefined;
    else if (b[0] - a[0] <= 600000) v = a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]);
    if (v !== undefined) { s.heartRate = Math.round(v); filled++; }
  }
  return filled;
}

/** Colour for a value between lo and hi (blue → green → yellow → red). */
export function heatColour(v: number, lo: number, hi: number): string {
  const f = hi > lo ? Math.max(0, Math.min(1, (v - lo) / (hi - lo))) : 0.5;
  const stops = [[59, 130, 246], [34, 197, 94], [250, 204, 21], [239, 68, 68]];
  const x = f * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), k = x - i;
  const c = stops[i].map((a, n) => Math.round(a + (stops[i + 1][n] - a) * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
