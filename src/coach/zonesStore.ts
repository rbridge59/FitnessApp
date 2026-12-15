// Your zones (FTP, run threshold, 2K row split), kept in your profile on the server with a local copy,
// and raised automatically after workouts that show you've got fitter.
import { api, type Profile } from '../api';
import { bestAverage, zoneUpdates, type ZoneSettings } from '../sim/zones';
import type { Sample } from '../fit/exportFit';

type P = Profile & { ftpHistory?: number[]; thresholdKmh?: number; split2kS?: number; zonesAuto?: boolean; zoneHistory?: ZoneSettings['history'] };

export function localZones(): ZoneSettings {
  const n = (k: string) => Number(localStorage.getItem(k)) || undefined;
  return { ftp: n('bike.ftp') ?? 200, thresholdKmh: n('zones.runKmh'), split2kS: n('zones.split2k'), auto: localStorage.getItem('zones.auto') !== '0' };
}
const keepLocal = (z: Partial<ZoneSettings>) => {
  if (z.ftp) localStorage.setItem('bike.ftp', String(z.ftp));
  if (z.thresholdKmh) localStorage.setItem('zones.runKmh', String(z.thresholdKmh));
  if (z.split2kS) localStorage.setItem('zones.split2k', String(z.split2kS));
  if (z.auto !== undefined) localStorage.setItem('zones.auto', z.auto ? '1' : '0');
};

export async function loadZones(): Promise<ZoneSettings> {
  try {
    const { profile } = await api<{ profile: P }>('/api/profile');
    const z: ZoneSettings = { ftp: profile.ftp || localZones().ftp, thresholdKmh: profile.thresholdKmh ?? localZones().thresholdKmh, split2kS: profile.split2kS ?? localZones().split2kS, auto: profile.zonesAuto !== false, history: profile.zoneHistory ?? [] };
    keepLocal(z);
    return z;
  } catch { return localZones(); }
}

export async function saveZones(z: Partial<ZoneSettings>, why?: string) {
  keepLocal(z);
  try {
    const { profile } = await api<{ profile: P }>('/api/profile');
    const hist = [...(profile.zoneHistory ?? [])];
    const at = new Date().toISOString();
    if (z.ftp && z.ftp !== profile.ftp) hist.push({ at, what: 'ftp', from: profile.ftp ?? 0, to: z.ftp, why: why ?? 'Set by hand' });
    if (z.thresholdKmh && z.thresholdKmh !== profile.thresholdKmh) hist.push({ at, what: 'run', from: profile.thresholdKmh ?? 0, to: z.thresholdKmh, why: why ?? 'Set by hand' });
    if (z.split2kS && z.split2kS !== profile.split2kS) hist.push({ at, what: 'row', from: profile.split2kS ?? 0, to: z.split2kS, why: why ?? 'Set by hand' });
    const ftpHistory = z.ftp && z.ftp !== profile.ftp ? [...(profile.ftpHistory ?? []), z.ftp].slice(-20) : profile.ftpHistory;
    await api('/api/profile', { method: 'PUT', body: { ...profile, ...(z.ftp ? { ftp: z.ftp, ftpHistory } : {}), ...(z.thresholdKmh ? { thresholdKmh: z.thresholdKmh } : {}), ...(z.split2kS ? { split2kS: z.split2kS } : {}), ...(z.auto !== undefined ? { zonesAuto: z.auto } : {}), zoneHistory: hist.slice(-40) } });
  } catch { /* offline: local copy is kept */ }
}

export interface ZoneChange { what: 'ftp' | 'run' | 'row'; from: number; to: number; why: string }

/** After a workout: work out best 20-minute efforts and raise zones if they show you're fitter. */
export async function autoZonesAfter(kind: 'bike' | 'run' | 'row' | 'strength', samples: Sample[]): Promise<ZoneChange[]> {
  const z = localZones();
  if (!z.auto || samples.length < 1200) return [];
  const best: { best20W?: number; best20Kmh?: number; best20Split?: number } = {};
  if (kind === 'bike') best.best20W = bestAverage(samples.map((s) => s.power), 1200);
  if (kind === 'run') { const v = bestAverage(samples.map((s) => s.speed * 3.6), 1200); if (v && v > 6) best.best20Kmh = v; }
  if (kind === 'row') { const v = bestAverage(samples.map((s) => s.speed), 1200); if (v && v > 1) best.best20Split = 500 / v; }
  const changes = zoneUpdates(z, best);
  if (!changes.length) return [];
  const patch: Partial<ZoneSettings> = {};
  for (const c of changes) { if (c.what === 'ftp') patch.ftp = c.to; if (c.what === 'run') patch.thresholdKmh = c.to; if (c.what === 'row') patch.split2kS = c.to; }
  await saveZones(patch, changes.map((c) => c.why).join('; '));
  window.dispatchEvent(new CustomEvent('zones-updated', { detail: changes }));
  return changes;
}
