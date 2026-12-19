// Feature switches (Settings > Features). The server keeps them per person; this browser keeps a copy so
// the menu draws straight away and works offline. See server/features.mjs for the list.
import { useEffect, useState } from 'react';
import { api } from './api';
import type { Page } from './Home';

export interface FeatureInfo { id: string; group: string; label: string; text: string; on: boolean }
type On = Record<string, boolean>;

const KEY = 'features.on';
let on: On = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } })();
let catalog: FeatureInfo[] = [];
const listeners = new Set<() => void>();
const changed = () => { localStorage.setItem(KEY, JSON.stringify(on)); listeners.forEach((f) => f()); };

/** Is this feature on? Unknown or not yet loaded counts as on (except the ones that start off). */
export const featureOn = (id: string) => on[id] ?? !OFF_BY_DEFAULT.has(id);
const OFF_BY_DEFAULT = new Set(['cycle']);

export async function loadFeatures() {
  const r = await api<{ features: FeatureInfo[]; on: On }>('/api/features');
  catalog = r.features; on = r.on; changed();
  return r;
}
export async function setFeatures(patch: On) {
  on = { ...on, ...patch }; changed();
  const r = await api<{ features: FeatureInfo[]; on: On }>('/api/features', { method: 'PUT', body: patch });
  on = r.on; changed();
}
export const featureCatalog = () => catalog;

/** Re-render when switches change. */
export function useFeatures() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return featureOn;
}

/** Which switch hides which page. Pages not listed are always there (home, settings, coach…). */
export const PAGE_FEATURE: Partial<Record<Page, string>> = {
  ride: 'bike', run: 'treadmill', row: 'rower', outdoor: 'outdoor', week: 'week', stamina: 'plans', history: 'history', duel: 'duel',
  pt: 'pt', exercises: 'exercises', trainer: 'trainer', challenges: 'challenges', darts: 'darts', dashboard: 'dashboard', health: 'health',
  body: 'body', doctor: 'doctor', food: 'food', scan: 'scan', meds: 'meds', fasting: 'fasting', cycle: 'cycle', family: 'sharing',
};
export const pageOn = (p: Page) => { const f = PAGE_FEATURE[p]; return !f || featureOn(f); };
