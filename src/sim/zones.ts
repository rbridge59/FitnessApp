// Training zones and automatic updates. Power zones come from FTP, run pace zones from your threshold
// speed (the pace you could hold for about an hour), row zones from your 2 km split.
// Zones update themselves from your best efforts, so targets keep up as you get fitter.

export interface Zone { n: number; name: string; lo: number; hi: number; feel: string }

/** Seven power zones, as fractions of FTP. */
const P = [
  ['Recovery', 0, 0.55, 'Very easy, chatty'], ['Endurance', 0.56, 0.75, 'All day, nose breathing'], ['Tempo', 0.76, 0.87, 'Comfortably hard, short sentences'],
  ['Sweet spot', 0.88, 0.94, 'Hard but sustainable'], ['Threshold', 0.95, 1.05, 'Hard, a few words at a time'], ['VO2 max', 1.06, 1.2, 'Very hard, 3–8 minutes'], ['Anaerobic', 1.21, 2.5, 'Flat out, under 2 minutes'],
] as const;
export const powerZones = (ftp: number): Zone[] => P.map(([name, lo, hi, feel], i) => ({ n: i + 1, name, lo: Math.round(lo * ftp), hi: Math.round(hi * ftp), feel }));
export const powerZoneOf = (w: number, ftp: number) => powerZones(ftp).find((z) => w <= z.hi)?.n ?? 7;

/** Five run zones, as fractions of threshold speed (km/h). */
const R = [['Easy', 0.7, 0.8, 'Conversational'], ['Steady', 0.81, 0.88, 'Comfortable, controlled'], ['Tempo', 0.89, 0.96, 'Comfortably hard'], ['Threshold', 0.97, 1.03, 'Hard, about 1 hour race effort'], ['Fast', 1.04, 1.25, '5K effort and faster']] as const;
export const paceZones = (thrKmh: number): Zone[] => R.map(([name, lo, hi, feel], i) => ({ n: i + 1, name, lo: Math.round(lo * thrKmh * 10) / 10, hi: Math.round(hi * thrKmh * 10) / 10, feel }));

/** Row zones as split per 500 m (seconds). Faster = lower split, so lo/hi are seconds per 500 m. */
const W = [['Easy', 1.18, 1.3, 'Long, relaxed strokes'], ['Steady', 1.1, 1.17, 'Firm but sustainable'], ['Threshold', 1.04, 1.09, 'Hard, controlled'], ['Race', 0.98, 1.03, '2K race effort'], ['Sprint', 0.85, 0.97, 'All out, short bursts']] as const;
export const rowZones = (split2kS: number): Zone[] => W.map(([name, slow, fast, feel], i) => ({ n: i + 1, name, lo: Math.round(fast * split2kS), hi: Math.round(slow * split2kS), feel }));

export const kmhToPace = (kmh: number) => { if (kmh < 1) return '–'; const s = 3600 / kmh; return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`; };
export const fmtSplit = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** Best average of `values` (one per second) over any `windowS`-second stretch. */
export function bestAverage(values: (number | undefined)[], windowS: number): number | undefined {
  if (values.length < windowS) return undefined;
  let sum = 0;
  for (let i = 0; i < windowS; i++) sum += values[i] ?? 0;
  let best = sum;
  for (let i = windowS; i < values.length; i++) { sum += (values[i] ?? 0) - (values[i - windowS] ?? 0); if (sum > best) best = sum; }
  return best / windowS;
}

export interface ZoneSettings { ftp: number; thresholdKmh?: number; split2kS?: number; auto?: boolean; history?: { at: string; what: 'ftp' | 'run' | 'row'; from: number; to: number; why: string }[] }

/**
 * Suggests new thresholds from a finished session's best efforts. Only ever raises them automatically;
 * a lower value needs a test (ramp test, 30-minute run, 2K row) so one off day never drags zones down.
 */
export function zoneUpdates(s: ZoneSettings, best: { best20W?: number; best20Kmh?: number; best20Split?: number }) {
  const out: { what: 'ftp' | 'run' | 'row'; from: number; to: number; why: string }[] = [];
  if (best.best20W) { const est = Math.round(best.best20W * 0.95); if (est >= s.ftp + 3) out.push({ what: 'ftp', from: s.ftp, to: est, why: `Best 20 minutes: ${Math.round(best.best20W)} W` }); }
  if (best.best20Kmh) { const est = Math.round(best.best20Kmh * 0.97 * 10) / 10; const cur = s.thresholdKmh ?? 0; if (est >= cur + 0.2) out.push({ what: 'run', from: cur, to: est, why: `Best 20 minutes: ${kmhToPace(best.best20Kmh)} /km` }); }
  if (best.best20Split) { const est = Math.round(best.best20Split * 0.93); const cur = s.split2kS ?? 0; if (!cur || est <= cur - 1) out.push({ what: 'row', from: cur, to: est, why: `Best 20 minutes: ${fmtSplit(best.best20Split)} /500 m` }); }
  return out;
}
