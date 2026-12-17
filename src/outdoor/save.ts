// Turning an outdoor recording into a saved session, and the Garmin Connect helpers behind
// "Import from Garmin" and the heart-rate fill-in.
import type { Sample } from '../fit/exportFit';
import type { WorkoutSummary } from '../activity';
import { getAppKey } from '../strava';
import { kindOf, type OutdoorSport } from './track';

const avg = (v: (number | undefined)[]) => { const x = v.filter((n): n is number => n !== undefined && n > 0); return x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : undefined; };
const max = (v: (number | undefined)[]) => { const x = v.filter((n): n is number => n !== undefined); return x.length ? Math.max(...x) : undefined; };

export const sportName: Record<OutdoorSport, string> = { walk: 'Walk', run: 'Run', ride: 'Ride' };
export function defaultName(sport: OutdoorSport, start: Date): string {
  const h = start.getHours();
  const part = h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night';
  return `${part} ${sportName[sport].toLowerCase()}`;
}

/** Summary of an outdoor session. `movingS` excludes pauses; climb/descent come from the cleaned track when known. */
export function summariseOutdoor(sport: OutdoorSport, samples: Sample[], o: { name?: string; kcal?: number; movingS?: number; climbM?: number; descentM?: number; source: 'phone' | 'garmin' | 'file' | 'watch' }): WorkoutSummary | null {
  if (samples.length < 2) return null;
  const first = samples[0], last = samples[samples.length - 1];
  const distanceM = Math.round(last.distance - first.distance);
  const durationS = Math.round(o.movingS ?? (last.time.getTime() - first.time.getTime()) / 1000);
  if (durationS < 30) return null;
  let climb = 0, descent = 0;
  for (let i = 1; i < samples.length; i++) { const d = samples[i].altitude - samples[i - 1].altitude; if (d > 0) climb += d; else descent -= d; }
  const steps = last.steps !== undefined ? Math.round(last.steps - (first.steps ?? 0)) : undefined;
  return {
    kind: kindOf(sport), outdoor: sport, source: o.source, name: o.name || defaultName(sport, first.time), start: first.time.toISOString(),
    durationS, distanceM, avgSpeedKmh: durationS ? Math.round((distanceM / durationS) * 36) / 10 : 0,
    avgHr: avg(samples.map((s) => s.heartRate)), maxHr: max(samples.map((s) => s.heartRate)),
    avgPower: avg(samples.map((s) => s.power)), maxPower: max(samples.map((s) => s.power)), avgCadence: avg(samples.map((s) => s.cadence)),
    climbM: Math.round(o.climbM ?? climb), descentM: Math.round(o.descentM ?? descent), kcal: o.kcal !== undefined ? Math.round(o.kcal) : undefined,
    ...(steps !== undefined ? { steps } : {}), samples,
  };
}

async function call<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { 'X-App-Key': getAppKey() } });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error(b.error ?? `Server error ${res.status}`); }
  return res.json() as Promise<T>;
}

export interface GarminActivity { id: number; name: string; type: string; start: string | null; distanceM: number; durationS: number; avgHr: number | null; steps: number | null; gps: boolean }
export const garminActivities = (start = 0) => call<{ activities: GarminActivity[] }>(`/api/garmin/activities?start=${start}`).then((r) => r.activities);
export async function garminActivityFit(id: number): Promise<Uint8Array> {
  const res = await fetch(`/api/garmin/activity?id=${id}`, { headers: { 'X-App-Key': getAppKey() } });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error(b.error ?? `Server error ${res.status}`); }
  return new Uint8Array(await res.arrayBuffer());
}
/** Garmin's all-day heart rate for the local date of `d`. */
export function garminDayHr(d: Date) {
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return call<{ values: [number, number][] }>(`/api/garmin/hr?date=${day}`).then((r) => r.values);
}
