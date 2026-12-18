// Accounts: sign-in state and the account API. The server keeps a session cookie (HttpOnly).
import { setSignedIn } from './strava';
import { flushOutbox } from './api';
import { startAuthentication } from '@simplewebauthn/browser';

export type Role = 'admin' | 'coach' | 'member';
export interface User { id: string; email: string; name: string; role: Role; useHass: boolean; coachId: string | null; created: string; twoFactor?: boolean; passkeys?: number }
export interface Me { user: User | null; setupNeeded: boolean; keyConfigured: boolean }

let current: User | null = null;
export const currentUser = () => current;

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, { method, credentials: 'same-origin', headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({ error: `Server error ${res.status}` }));
  if (!res.ok) throw new Error(j.error ?? `Server error ${res.status}`);
  return j as T;
}

// Things this browser remembers that belong to one person. Cleared when someone else signs in.
const PERSONAL = /^(rider|bike\.ftp|bike\.ftpHistory|plan\.|trainer\.kg\.|trainer\.weightKg|heightCm|ghost\.|outbox)/;
function adopt(u: User | null) {
  current = u; setSignedIn(!!u);
  if (!u) return;
  const last = localStorage.getItem('account.last');
  if (last && last !== u.id) for (const k of Object.keys(localStorage)) if (PERSONAL.test(k)) localStorage.removeItem(k);
  localStorage.setItem('account.last', u.id);
  localStorage.removeItem('appKey'); // the session replaces the shared key on this device
}

export async function loadMe(): Promise<Me> { const m = await call<Me>('/api/auth/me'); adopt(m.user); return m; }
/** Password sign-in. With two-step sign-in on, returns a ticket for loginCode instead of the user. */
export async function login(email: string, password: string): Promise<User | { ticket: string }> {
  const r = await call<{ user?: User; need2fa?: boolean; ticket?: string }>('/api/auth/login', 'POST', { email, password });
  if (r.need2fa && r.ticket) return { ticket: r.ticket };
  adopt(r.user!); return r.user!;
}
export async function loginCode(ticket: string, code: string) { const r = await call<{ user: User }>('/api/auth/login/2fa', 'POST', { ticket, code }); adopt(r.user); return r.user; }
export async function loginPasskey() {
  const { options, ticket } = await call<{ options: Parameters<typeof startAuthentication>[0]['optionsJSON']; ticket: string }>('/api/auth/passkey/options', 'POST', {});
  const response = await startAuthentication({ optionsJSON: options });
  const r = await call<{ user: User }>('/api/auth/passkey/login', 'POST', { ticket, response });
  adopt(r.user); return r.user;
}
export async function setupAccounts(b: { appKey: string; email: string; name: string; password: string }) { const r = await call<{ user: User }>('/api/auth/setup', 'POST', b); adopt(r.user); return r.user; }
export async function logout() { await flushOutbox().catch(() => {}); await call('/api/auth/logout', 'POST'); current = null; setSignedIn(false); }
export const changePassword = (current: string, next: string) => call('/api/auth/password', 'POST', { current, next });
export const renameMe = (name: string) => call<{ user: User }>('/api/auth/profile', 'PATCH', { name }).then((r) => { current = r.user; return r.user; });

export const listUsers = () => call<{ users: User[] }>('/api/users').then((r) => r.users);
export const addUser = (b: { email: string; name: string; password: string; role: Role; useHass?: boolean; coachId?: string | null }) => call<{ user: User }>('/api/users', 'POST', b).then((r) => r.user);
export const updateUser = (id: string, patch: Partial<User> & { password?: string; resetSecurity?: boolean }) => call<{ user: User }>(`/api/users/${id}`, 'PATCH', patch).then((r) => r.user);
export const deleteUser = (id: string) => call(`/api/users/${id}`, 'DELETE');
