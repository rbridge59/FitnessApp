// Calorie estimates.
// Treadmill: ACSM metabolic equations (walking below 7 km/h, running above), 1 L O2 ~ 5 kcal.
// Bike: mechanical work in kJ is roughly kcal burnt (body efficiency ~24% cancels the 4.184 kJ/kcal).

/** kcal per minute on a treadmill at a speed (km/h), incline (%) and body weight (kg). */
export function runKcalPerMin(speedKmh: number, inclinePct: number, kg: number): number {
  if (speedKmh <= 0.3) return 0;
  const v = (speedKmh * 1000) / 60; // m/min
  const g = Math.max(0, inclinePct) / 100;
  const vo2 = speedKmh < 7 ? 0.1 * v + 1.8 * v * g + 3.5 : 0.2 * v + 0.9 * v * g + 3.5; // ml/kg/min
  return (vo2 * kg * 5) / 1000;
}

/** kcal from cycling work in joules. */
export const bikeKcal = (workJ: number) => workJ / 1000;

/** Best known body weight: latest weigh-in on the server, else the bike rider weight, else 80 kg. */
export function localWeightKg(): number {
  try { const r = JSON.parse(localStorage.getItem('rider') ?? 'null'); if (r?.riderKg > 0) return r.riderKg; } catch { /* ignore */ }
  return 80;
}

/** Steps per minute on a treadmill: walking ~100-125, running ~155-175 (the treadmill doesn't count steps). */
export function stepsPerMin(speedKmh: number): number {
  if (speedKmh < 0.5) return 0;
  return speedKmh < 7 ? 95 + 4.5 * speedKmh : Math.min(185, 150 + 2.5 * (speedKmh - 7));
}
