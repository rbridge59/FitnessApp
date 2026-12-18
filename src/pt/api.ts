import { api } from '../api';
import type { PtPlan, SessionLog } from './programme';
import type { User } from '../auth';
import type { Gym } from './plates';

export interface PtNote { id: string; at: string; by: { id: string; name: string; role: string }; text: string }
export interface PtDoc { plan: PtPlan | null; planFrom: 'coach' | 'self' | 'builtin' | null; logs: SessionLog[]; notes: PtNote[]; gyms?: Gym[] }
export interface ClientRow { user: User; plan: { name: string; from: string } | null; lastAt: string | null; sessions7d: number; missedPct: number | null; lastNote: { at: string; by: string; fromClient: boolean } | null }

export const getPt = () => api<{ pt: PtDoc; coach: { id: string; name: string } | null }>('/api/pt');
export const setMyPlan = (plan: PtPlan | null, from: 'builtin' | 'self') => api<{ pt: PtDoc }>('/api/pt/plan', { method: 'PUT', body: { plan, from } }).then((r) => r.pt);
export const logSession = (log: SessionLog) => api('/api/pt/log', { method: 'POST', body: { log } });
export const setGyms = (gyms: Gym[]) => api<{ pt: PtDoc }>('/api/pt/gyms', { method: 'PUT', body: { gyms } }).then((r) => r.pt);
export const importLogs = (logs: SessionLog[]) => api<{ added: number; pt: PtDoc }>('/api/pt/import', { method: 'POST', body: { logs } });
export const addMyNote = (text: string) => api<{ pt: PtDoc }>('/api/pt/note', { method: 'POST', body: { text } }).then((r) => r.pt);

export const listClients = () => api<{ clients: ClientRow[] }>('/api/coach/clients').then((r) => r.clients);
export const getClient = (id: string) => api<{ user: User; pt: PtDoc }>(`/api/coach/clients/${id}`);
export const setClientPlan = (id: string, plan: PtPlan | null) => api<{ pt: PtDoc }>(`/api/coach/clients/${id}/plan`, { method: 'PUT', body: { plan } }).then((r) => r.pt);
export const addClientNote = (id: string, text: string) => api<{ pt: PtDoc }>(`/api/coach/clients/${id}/note`, { method: 'POST', body: { text } }).then((r) => r.pt);
