// Browser side of the Strava integration. The server keeps the Strava secret and tokens.
const KEY_STORAGE = 'appKey';

let signedIn = false;
/** Signed in with an account: the session cookie does the work, so act as if a key is set. */
export const setSignedIn = (v: boolean) => { signedIn = v; };
export const getAppKey = () => localStorage.getItem(KEY_STORAGE) || (signedIn ? 'session' : '');
export const setAppKey = (k: string) => localStorage.setItem(KEY_STORAGE, k);

export interface StravaStatus { configured: boolean; connected: boolean; athlete: { id: number; name: string } | null }

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, headers: { ...(init.headers ?? {}), 'X-App-Key': getAppKey() } });
  const body = await res.json().catch(() => ({ error: `Server error ${res.status}` }));
  if (!res.ok) throw new Error(body.error ?? `Server error ${res.status}`);
  return body as T;
}

export const stravaStatus = () => call<StravaStatus>('/api/strava/status');
export const stravaDisconnect = () => call<{ connected: boolean }>('/api/strava/disconnect', { method: 'POST' });
export const stravaConnectUrl = () => call<{ url: string }>('/api/strava/connect');

export function stravaUpload(fit: Uint8Array, name: string) {
  return call<{ url: string | null; status: string }>(`/api/strava/upload?name=${encodeURIComponent(name)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: fit as BodyInit,
  });
}

// Garmin Connect upload (server signs in with GARMIN_EMAIL / GARMIN_PASSWORD from .env).
export const garminStatus = () => call<{ configured: boolean; signedIn: boolean; own: string | null; key: 'own' | 'server' | null }>('/api/garmin/status');
export const garminAccount = (email: string, password: string) => call<{ ok: boolean }>('/api/garmin/account', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
/** Official Garmin API key, used to read activities and health data. An empty key removes it. */
export const garminSaveKey = (key: string) => call<{ ok: boolean }>('/api/garmin/key', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
export function garminUpload(fit: Uint8Array, name: string) {
  return call<{ url: string | null; status: string; duplicate: boolean }>(`/api/garmin/upload?name=${encodeURIComponent(name)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: fit as BodyInit,
  });
}
