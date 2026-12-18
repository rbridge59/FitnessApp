// Body-weight goal maths: one value per day, the weekly rate, and when you'll reach the goal.
export interface BodyGoal { mode: 'lose' | 'gain' | 'hold'; targetKg: number | null; rangeKg: number; ratePerWeek: number; at?: string }
export interface WeightPoint { t: number; kg: number; src: string }

/** One reading per day (the first of the day: usually the morning weigh-in), oldest first. */
export function dailyWeights(points: WeightPoint[]): WeightPoint[] {
  const by = new Map<string, WeightPoint>();
  for (const p of [...points].sort((a, b) => a.t - b.t)) { const k = new Date(p.t).toDateString(); if (!by.has(k)) by.set(k, p); }
  return [...by.values()];
}

/** kg per week over the last 28 days (least-squares slope), or null with fewer than 4 readings. */
export function weeklyRate(daily: WeightPoint[], now = Date.now()): number | null {
  const pts = daily.filter((p) => p.t >= now - 28 * 86400_000);
  if (pts.length < 4) return null;
  const xs = pts.map((p) => (p.t - pts[0].t) / (7 * 86400_000)), ys = pts.map((p) => p.kg);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0; xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
  return den ? Math.round((num / den) * 100) / 100 : null;
}

/** When the current rate gets you to the goal (null if it's heading the other way or too far off). */
export function etaDate(latest: number, target: number, rate: number | null, now = Date.now()): Date | null {
  if (rate == null || rate === 0 || Math.sign(target - latest) !== Math.sign(rate)) return null;
  const weeks = (target - latest) / rate;
  return weeks > 0 && weeks < 260 ? new Date(now + weeks * 7 * 86400_000) : null;
}
