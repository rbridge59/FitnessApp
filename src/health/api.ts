import { getAppKey } from '../strava';

export interface Sensor { id: string; name: string; source: 'garmin' | 'withings' | 'apple'; state: string; unit: string; updated: string }
export type Series = Record<string, [number, number][]>;

async function call<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { 'X-App-Key': getAppKey() } });
  const body = await res.json().catch(() => ({ error: `Server error ${res.status}` }));
  if (!res.ok) throw new Error(body.error ?? `Server error ${res.status}`);
  return body as T;
}
export const healthStates = () => call<{ configured: boolean; sensors: Sensor[] }>('/api/hass/states');
export const healthHistory = (ids: string[], days: number) => call<Series>(`/api/hass/history?ids=${ids.join(',')}&days=${days}`);

/** Headline metrics. Each lists candidate sensors in order of preference (first one that exists with a number wins). */
export interface Metric { key: string; label: string; group: 'Activity' | 'Heart' | 'Sleep' | 'Body' | 'Recovery'; candidates: RegExp[]; better?: 'up' | 'down'; fmt?: (v: number, unit: string) => string }
const mins = (v: number) => `${Math.floor(v / 60)}h ${String(Math.round(v % 60)).padStart(2, '0')}m`;
export const METRICS: Metric[] = [
  { key: 'steps', label: 'Steps', group: 'Activity', candidates: [/^sensor\.garmin_connect_steps$/, /^sensor\.apple_steps$/, /withings_step/], better: 'up', fmt: (v) => Math.round(v).toLocaleString() },
  { key: 'active', label: 'Active calories', group: 'Activity', candidates: [/^sensor\.garmin_connect_active_calories$/, /^sensor\.apple_active_energy$/, /withings_active_calories/], better: 'up' },
  { key: 'intensity', label: 'Intensity minutes', group: 'Activity', candidates: [/garmin_connect_.*intensity_minutes/, /withings_active_time_today/], better: 'up' },
  { key: 'rhr', label: 'Resting heart rate', group: 'Heart', candidates: [/^sensor\.garmin_connect_resting_heart_rate$/, /^sensor\.apple_resting_heart_rate$/, /withings.*heart_rate/], better: 'down' },
  { key: 'hrv', label: 'HRV', group: 'Heart', candidates: [/garmin_connect_.*hrv.*(last_night|average|weekly)/, /garmin_connect_.*hrv/, /^sensor\.apple_hrv$/], better: 'up' },
  { key: 'spo2', label: 'Blood oxygen', group: 'Heart', candidates: [/^sensor\.garmin_connect_average_spo2$/, /^sensor\.apple_blood_oxygen$/, /withings.*spo2/] },
  { key: 'bp', label: 'Blood pressure', group: 'Heart', candidates: [/withings_systolic_blood_pressure/, /apple_blood_pressure_systolic/, /garmin_connect_blood_pressure_systolic/] },
  { key: 'sleepScore', label: 'Sleep score', group: 'Sleep', candidates: [/^sensor\.garmin_connect_sleep_score$/, /withings_sleep_score/], better: 'up' },
  { key: 'sleep', label: 'Sleep', group: 'Sleep', candidates: [/garmin_connect_sleep_duration/, /garmin_connect_sleeping_time/, /^sensor\.apple_sleep_hours$/, /withings_total_sleep/], better: 'up', fmt: (v, u) => (u === 'min' ? mins(v) : u === 'h' ? mins(v * 60) : u === 's' ? mins(v / 60) : `${v}`) },
  { key: 'deep', label: 'Deep sleep', group: 'Sleep', candidates: [/garmin_connect_deep_sleep/, /withings_deep_sleep/], fmt: (v, u) => (u === 'min' ? mins(v) : u === 's' ? mins(v / 60) : `${v}`) },
  { key: 'battery', label: 'Body battery', group: 'Recovery', candidates: [/^sensor\.garmin_connect_body_battery$/, /garmin_connect_body_battery_most_recent/], better: 'up' },
  { key: 'stress', label: 'Stress', group: 'Recovery', candidates: [/^sensor\.garmin_connect_average_stress_level$/], better: 'down' },
  { key: 'recovery', label: 'Recovery time', group: 'Recovery', candidates: [/^sensor\.garmin_connect_recovery_time$/], better: 'down' },
  { key: 'vo2', label: 'VO2 max', group: 'Recovery', candidates: [/garmin_connect_.*vo2/, /^sensor\.apple_vo2_max$/], better: 'up' },
  { key: 'weight', label: 'Weight', group: 'Body', candidates: [/^sensor\.withings_weight$/, /^sensor\.apple_weight$/, /^sensor\.garmin_connect_weight$/] },
  { key: 'fat', label: 'Body fat', group: 'Body', candidates: [/withings_fat_ratio/, /^sensor\.apple_body_fat$/, /^sensor\.garmin_connect_body_fat$/] },
  { key: 'bmi', label: 'BMI', group: 'Body', candidates: [/^sensor\.apple_bmi$/, /^sensor\.garmin_connect_bmi$/, /withings_bmi/] },
  { key: 'muscle', label: 'Muscle / lean mass', group: 'Body', candidates: [/withings_muscle_mass/, /^sensor\.apple_lean_body_mass$/, /garmin_connect_muscle_mass/] },
];

export const isNum = (s: Sensor) => s.state !== '' && Number.isFinite(Number(s.state));

/** Pick the sensor for each headline metric. */
export function resolveMetrics(sensors: Sensor[]): { metric: Metric; sensor: Sensor }[] {
  const out: { metric: Metric; sensor: Sensor }[] = [];
  for (const m of METRICS) {
    let found: Sensor | undefined;
    for (const re of m.candidates) { found = sensors.find((s) => re.test(s.id) && isNum(s)); if (found) break; }
    if (found) out.push({ metric: m, sensor: found });
  }
  return out;
}

export function formatValue(m: Metric | undefined, s: Sensor): string {
  const v = Number(s.state);
  if (!Number.isFinite(v)) return s.state;
  if (m?.fmt) return m.fmt(v, s.unit);
  return Math.abs(v) >= 100 ? Math.round(v).toLocaleString() : String(Math.round(v * 10) / 10);
}

/** One value per day (the last reading of each day), for trends of daily totals and scores. */
export function dailyLast(points: [number, number][]): [number, number][] {
  const byDay = new Map<string, [number, number]>();
  for (const p of points) { const d = new Date(p[0]); byDay.set(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`, p); }
  return [...byDay.values()].sort((a, b) => a[0] - b[0]);
}
