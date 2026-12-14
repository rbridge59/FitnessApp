// Shares live workout numbers and finished-workout summaries with the server, so the Health page
// (on any device) can show them. Does nothing if no app key is set on this browser.
import { getAppKey } from './strava';
import { postOrQueue } from './api';
import type { Sample } from './fit/exportFit';

export interface LiveSnapshot {
  kind: 'bike' | 'run' | 'strength'; state: string; name: string; elapsedS: number; distanceM: number;
  speedKmh: number; exercise?: string; reps?: number; target?: number; formPct?: number; kg?: number; hr?: number; power?: number; cadence?: number; gradePct?: number; inclinePct?: number; gear?: number;
}
export interface WorkoutSummary {
  kind: 'bike' | 'run' | 'strength'; name: string; start: string; durationS: number; distanceM: number;
  avgSpeedKmh: number; reps?: number; formPct?: number; volumeKg?: number; avgHr?: number; maxHr?: number; avgPower?: number; maxPower?: number; climbM?: number; kcal?: number;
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
export function summarise(kind: 'bike' | 'run', name: string, samples: Sample[], climbM?: number, kcalIn?: number): WorkoutSummary | null {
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
  };
}

const saved = new Set<string>();
export function saveWorkout(w: WorkoutSummary | null) {
  if (!w || saved.has(w.start)) return;
  saved.add(w.start);
  void postKeep('/api/activity/workouts', w);
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { 'X-App-Key': getAppKey() } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Server error ${res.status}`);
  return body as T;
}
export const fetchLive = () => get<{ live: (LiveSnapshot & { at: number }) | null }>('/api/activity/live');
export const fetchWorkouts = () => get<{ workouts: WorkoutSummary[] }>('/api/activity/workouts');
