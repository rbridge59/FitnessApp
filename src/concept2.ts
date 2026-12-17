// Browser side of the Concept2 Logbook link. The server keeps the client secret and the tokens.
import { getAppKey } from './strava';
import type { Sample } from './fit/exportFit';

export interface C2Status { configured: boolean; connected: boolean; user: { id: number; name: string } | null; server: string }
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, headers: { ...(init.headers ?? {}), 'X-App-Key': getAppKey() } });
  const body = await res.json().catch(() => ({ error: `Server error ${res.status}` }));
  if (!res.ok) throw new Error(body.error ?? `Server error ${res.status}`);
  return body as T;
}
export const c2Status = () => call<C2Status>('/api/concept2/status');
export const c2ConnectUrl = () => call<{ url: string }>('/api/concept2/connect');
export const c2Disconnect = () => call<{ connected: boolean }>('/api/concept2/disconnect', { method: 'POST' });
export const c2Weight = () => (localStorage.getItem('c2.weight') === 'L' ? 'L' : 'H');

/** Send a finished row (with its stroke-by-stroke-ish data, one point a second) to the Concept2 Logbook. */
export function c2Upload(samples: Sample[], o: { name: string; strokes: number; kcal: number }) {
  if (samples.length < 2) return Promise.reject(new Error('Nothing to upload yet'));
  const t0 = samples[0].time.getTime();
  // One sample per second of rowing (pauses are not counted).
  const t = samples.map((_s, i) => i + 1);
  const d = samples.map((s) => Math.round(s.distance * 10) / 10);
  const hrs = samples.map((s) => s.heartRate).filter((x): x is number => !!x);
  const spms = samples.map((s) => s.cadence).filter((x): x is number => !!x);
  const body = {
    start: new Date(t0).toISOString(), durationS: t[t.length - 1], distanceM: d[d.length - 1], name: o.name,
    strokes: o.strokes, kcal: o.kcal, avgSpm: spms.length ? spms.reduce((a, b) => a + b, 0) / spms.length : undefined,
    avgHr: hrs.length ? hrs.reduce((a, b) => a + b, 0) / hrs.length : undefined, maxHr: hrs.length ? Math.max(...hrs) : undefined,
    weightClass: c2Weight(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    stream: { t, d, spm: samples.map((s) => s.cadence ?? null), hr: samples.map((s) => s.heartRate ?? null) },
  };
  return call<{ id: number; url: string | null }>('/api/concept2/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
