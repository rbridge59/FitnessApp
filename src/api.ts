// Shared client for the private API. Writes that fail because the server can't be reached
// are kept in an outbox in this browser and sent when it's back (offline mode).
import { getAppKey } from './strava';

/** Family sharing: whose data the pages show. Empty = your own. Kept for this tab only. */
export const viewingAs = (): { id: string; name: string } | null => { try { return JSON.parse(sessionStorage.getItem('viewAs') ?? 'null'); } catch { return null; } };
export function setViewingAs(v: { id: string; name: string } | null) { if (v) sessionStorage.setItem('viewAs', JSON.stringify(v)); else sessionStorage.removeItem('viewAs'); }
const viewHeader = (): Record<string, string> => { const v = viewingAs(); return v ? { 'X-View-As': v.id } : {}; };

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? 'GET',
    headers: { 'X-App-Key': getAppKey(), ...viewHeader(), ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const body = await res.json().catch(() => ({ error: `Server error ${res.status}` }));
  if (!res.ok) throw Object.assign(new Error(body.error ?? `Server error ${res.status}`), { status: res.status });
  return body as T;
}

interface Pending { path: string; body: unknown; at: number }
const OUTBOX = 'outbox';
const readOutbox = (): Pending[] => { try { return JSON.parse(localStorage.getItem(OUTBOX) ?? '[]'); } catch { return []; } };
const writeOutbox = (p: Pending[]) => localStorage.setItem(OUTBOX, JSON.stringify(p.slice(-500)));
export const outboxSize = () => readOutbox().length;

/** POST that survives being offline: queued and retried later if the network fails. */
export async function postOrQueue(path: string, body: unknown): Promise<'sent' | 'queued' | 'nokey'> {
  if (!getAppKey()) return 'nokey';
  if (viewingAs()) { await api(path, { method: 'POST', body }); return 'sent'; }
  try {
    const json = JSON.stringify(body);
    // keepalive (survives closing the tab) only allows small bodies.
    // Logging for someone who shared with you goes straight to them (never queued under your name).
    const res = await fetch(path, { method: 'POST', headers: { 'X-App-Key': getAppKey(), ...viewHeader(), 'Content-Type': 'application/json' }, body: json, keepalive: json.length < 60000 });
    if (viewingAs() && !res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Not allowed');
    if (res.status >= 500 && res.status !== 501) throw new Error('server');
    return 'sent';
  } catch {
    writeOutbox([...readOutbox(), { path, body, at: Date.now() }]);
    return 'queued';
  }
}

let flushing = false;
export async function flushOutbox() {
  if (flushing || !getAppKey()) return;
  flushing = true;
  try {
    let list = readOutbox();
    while (list.length) {
      const p = list[0];
      const res = await fetch(p.path, { method: 'POST', headers: { 'X-App-Key': getAppKey(), 'Content-Type': 'application/json' }, body: JSON.stringify(p.body) }).catch(() => null);
      if (!res || res.status >= 500) break;
      list = list.slice(1); writeOutbox(list);
    }
  } finally { flushing = false; }
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { void flushOutbox(); });
  setInterval(() => { if (readOutbox().length) void flushOutbox(); }, 60_000);
  setTimeout(() => { void flushOutbox(); }, 3000);
}

/** Download a file from the private API (export). */
export async function download(path: string, filename: string) {
  const res = await fetch(path, { headers: { 'X-App-Key': getAppKey() } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Server error ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---------- Types shared with the server ----------
export interface Profile {
  name?: string; heightCm?: number; birthYear?: number; sex?: 'male' | 'female'; activity?: number;
  maxHr?: number; ftp?: number; notifyService?: string; alertsOn?: boolean; alerts?: Record<string, boolean>;
  quietStart?: number; quietEnd?: number; inactiveDays?: number; voiceCommands?: boolean;
}
export interface Goal { id: string; type: string; target: number; adaptive?: boolean; startKg?: number; label?: string; unit?: string; period?: string; progress?: { current: number; pct: number; trendKgPerWeek?: number }; history?: { week: string; target: number; pct: number }[] }
export interface Readiness { score: number | null; parts: { key: string; label: string; score: number; note: string }[]; suggestion: { level: string; title: string; text: string; link: string; workout?: string } }
export interface WeekStats { sessions: number; minutes: number; bikeKm: number; runKm: number; strengthKg: number; kcal: number; steps?: number; sleepH?: number; rhr?: number; weightKg?: number; mood?: number; stress?: number; kcalInAvg?: number }
export interface AiReview { headline: string; summary: string; wins: string[]; watch: string[]; nextWeek: string[] }
export interface IllnessCheck { level: 'none' | 'watch' | 'warning'; points: number; headline: string; advice: string; signals: { key: string; label: string; note: string; today?: number; usual?: number; unit?: string; big?: boolean; twoDays?: boolean }[] }
export interface Insights { readiness: Readiness; illness?: IllnessCheck; summary: { weekOf: string; thisWeek: WeekStats; lastWeek: WeekStats; lines: string[] }; goals: Goal[]; calorieTarget?: number; ai: AiReview | null; aiAt: string | null; aiConfigured: boolean; scores?: Scores }
export interface MoodEntry { time: string; mood?: number; stress?: number; energy?: number; note?: string }
export interface Nutrients { kcal?: number; protein?: number; carbs?: number; fat?: number; fibre?: number; sugars?: number; satFat?: number; salt?: number; potassium?: number; calcium?: number; iron?: number; magnesium?: number; zinc?: number; vitA?: number; vitC?: number; vitD?: number; b12?: number; folate?: number }
export interface FoodEntry extends Nutrients { time: string; name: string; kcal: number; source?: 'barcode' | 'photo' | 'manual' | 'search' | 'meal' | 'recipe' | 'claude'; barcode?: string; grams?: number; meal?: string; mealId?: string; servings?: number }
export interface DayScores { day: string; recovery: number | null; strain: number; sleep: number | null; sleepH?: number }
export interface Vital { key: string; label: string; unit: string; better?: 'up' | 'down'; today: number; baseline?: number; low?: number; high?: number; status: 'low' | 'normal' | 'high' | 'learning' }
export interface Scores {
  recovery: { score: number | null; parts: Readiness['parts'] };
  strain: { score: number; load: number; workouts: { key: string; label: string; minutes: number; load: number; kind: string }[]; everyday: number; maxHr: number; weekMinutes: number; target: { low: number; high: number } };
  sleep: { score: number | null; hours?: number; needH: number; debtH: number; stages: { deep?: number; light?: number; rem?: number; awake?: number } };
  history: DayScores[]; vitals: Vital[];
}
export interface HabitEntry { time: string; kind: 'water' | 'caffeine' | 'alcohol'; amount: number }
