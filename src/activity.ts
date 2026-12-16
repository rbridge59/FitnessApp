// Shares live workout numbers and finished-workout summaries with the server, so the Health page
// (on any device) can show them. Does nothing if no app key is set on this browser.
import { getAppKey } from './strava';
import { postOrQueue } from './api';
import type { Sample } from './fit/exportFit';
import { autoZonesAfter } from './coach/zonesStore';
import type { SessionScore } from './coach/score';

export interface LiveSnapshot {
  kind: 'bike' | 'run' | 'row' | 'strength'; state: string; name: string; elapsedS: number; distanceM: number;
  speedKmh: number; exercise?: string; reps?: number; target?: number; formPct?: number; kg?: number; hr?: number; power?: number; cadence?: number; gradePct?: number; inclinePct?: number; gear?: number;
}
export interface WorkoutSummary {
  kind: 'bike' | 'run' | 'row' | 'strength'; name: string; start: string; durationS: number; distanceM: number;
  avgSpeedKmh: number; reps?: number; formPct?: number; volumeKg?: number; avgHr?: number; maxHr?: number; avgPower?: number; maxPower?: number; climbM?: number; kcal?: number;
  steps?: number; hasStream?: boolean;
  /** Recorded outdoors with GPS (or imported from a watch): which sport, and where from. */
  outdoor?: 'walk' | 'run' | 'ride'; source?: 'phone' | 'garmin' | 'file' | 'watch'; descentM?: number; avgCadence?: number; strokes?: number; avgSpm?: number; plannedId?: string;
  /** How closely the session matched its plan (structured workouts only). */
  score?: SessionScore; minWbalPct?: number;
  /** Second-by-second data, sent to the server separately (not part of the stored summary). */
  samples?: Sample[];
}

const post = (path: string, body: unknown) => {
  const key = getAppKey();
  if (!key) return Promise.resolve();
  return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-App-Key': key }, body: JSON.stringify(body), keepalive: true }).then(() => {}, () => {});
};
// Finished workouts must not be lost when offline, so they go through the outbox.
const postKeep = (path: string, body: unknown) => postOrQueue(path, body).then(() => {});

let lastSent = 0;
export function reportLive(s: LiveSnapshot, force = false) {
  const now = Date.now();
  if (!force && now - lastSent < 2000) return;
  lastSent = now;
  post('/api/activity/live', s);
}

const avg = (v: (number | undefined)[]) => { const x = v.filter((n): n is number => n !== undefined && n > 0); return x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : undefined; };
const max = (v: (number | undefined)[]) => { const x = v.filter((n): n is number => n !== undefined); return x.length ? Math.max(...x) : undefined; };

/** Build a summary from recorded samples (1 per second). Returns null for very short sessions. */
export function summarise(kind: 'bike' | 'run' | 'row', name: string, samples: Sample[], climbM?: number, kcalIn?: number): WorkoutSummary | null {
  if (samples.length < 60) return null;
  const first = samples[0], last = samples[samples.length - 1];
  const durationS = Math.round((last.time.getTime() - first.time.getTime()) / 1000);
  const avgPower = avg(samples.map((s) => s.power));
  let climb = climbM ?? 0;
  if (climbM === undefined) for (let i = 1; i < samples.length; i++) climb += Math.max(0, samples[i].altitude - samples[i - 1].altitude);
  return {
    kind, name, start: first.time.toISOString(), durationS, distanceM: Math.round(last.distance),
    avgSpeedKmh: durationS ? Math.round((last.distance / durationS) * 36) / 10 : 0,
    avgHr: avg(samples.map((s) => s.heartRate)), maxHr: max(samples.map((s) => s.heartRate)),
    avgPower, maxPower: max(samples.map((s) => s.power)), climbM: Math.round(climb),
    // Cycling: mechanical work in kJ is roughly kcal burnt (body efficiency ~24%).
    kcal: kcalIn !== undefined ? Math.round(kcalIn) : kind === 'bike' && avgPower ? Math.round((avgPower * durationS) / 1000) : undefined,
    samples,
  };
}

/** Attach the plan id and its score to a summary. */
export function withScore(w: WorkoutSummary | null, plannedId: string | undefined, score: SessionScore | null | undefined): WorkoutSummary | null {
  if (!w) return w;
  return { ...w, ...(plannedId ? { plannedId } : {}), ...(score ? { score } : {}) };
}

const saved = new Set<string>();
export function saveWorkout(w: WorkoutSummary | null) {
  if (!w || saved.has(w.start)) return;
  saved.add(w.start);
  const { samples, ...summary } = w;
  void postKeep('/api/activity/workouts', summary);
  if (samples?.length) void postKeep(`/api/activity/stream?start=${encodeURIComponent(w.start)}`, packStream(samples));
  if (samples?.length && w.kind !== 'strength' && w.outdoor !== 'walk') void autoZonesAfter(w.kind, samples).catch(() => {});
}

/** Save again after a change (e.g. heart rate filled in later): replaces the stored summary and data. */
export function updateWorkout(w: WorkoutSummary) {
  const { samples, ...summary } = w;
  void postKeep('/api/activity/workouts', summary);
  if (samples?.length) void postKeep(`/api/activity/stream?start=${encodeURIComponent(w.start)}`, packStream(samples));
}

// ---- Second-by-second streams, packed as columns to keep them small ----
export interface PackedStream { t0: number; t: number[]; d: number[]; v: number[]; alt: number[]; p?: (number | null)[]; cad?: (number | null)[]; hr?: (number | null)[]; lat?: (number | null)[]; lon?: (number | null)[]; st?: (number | null)[] }
const r1 = (x: number) => Math.round(x * 10) / 10;
const opt = (v: (number | undefined)[], f = (x: number) => Math.round(x)) => (v.some((x) => x !== undefined) ? v.map((x) => (x === undefined ? null : f(x))) : undefined);
export function packStream(s: Sample[]): PackedStream {
  const t0 = s[0].time.getTime();
  return {
    t0, t: s.map((x) => Math.round((x.time.getTime() - t0) / 1000)), d: s.map((x) => r1(x.distance)), v: s.map((x) => Math.round(x.speed * 100) / 100), alt: s.map((x) => r1(x.altitude)),
    p: opt(s.map((x) => x.power)), cad: opt(s.map((x) => x.cadence)), hr: opt(s.map((x) => x.heartRate)),
    lat: opt(s.map((x) => x.lat), (x) => Math.round(x * 1e6) / 1e6), lon: opt(s.map((x) => x.lon), (x) => Math.round(x * 1e6) / 1e6), st: opt(s.map((x) => x.steps)),
  };
}
export function unpackStream(p: PackedStream): Sample[] {
  const v = (a: (number | null)[] | undefined, i: number) => (a && a[i] !== null ? a[i]! : undefined);
  return p.t.map((t, i) => ({ time: new Date(p.t0 + t * 1000), distance: p.d[i], speed: p.v[i], altitude: p.alt[i], power: v(p.p, i), cadence: v(p.cad, i), heartRate: v(p.hr, i), lat: v(p.lat, i), lon: v(p.lon, i), steps: v(p.st, i) }));
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { 'X-App-Key': getAppKey() } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Server error ${res.status}`);
  return body as T;
}
export const fetchLive = () => get<{ live: (LiveSnapshot & { at: number }) | null }>('/api/activity/live');
export const fetchWorkouts = (all = false) => get<{ workouts: WorkoutSummary[] }>(`/api/activity/workouts${all ? '?all=1' : ''}`);
export const fetchStream = (start: string) => get<PackedStream>(`/api/activity/stream?start=${encodeURIComponent(start)}`);
export async function deleteWorkout(start: string) {
  const res = await fetch(`/api/activity/workouts?start=${encodeURIComponent(start)}`, { method: 'DELETE', headers: { 'X-App-Key': getAppKey() } });
  if (!res.ok) throw new Error(`Server error ${res.status}`);
}
