// Simple road-cycling model: converts rider power and road grade into virtual speed.
export interface RiderSetup {
  riderKg: number;
  bikeKg: number;
  cda: number; // drag area, m^2
  crr: number;
}

export const DEFAULT_RIDER: RiderSetup = { riderKg: 75, bikeKg: 9, cda: 0.32, crr: 0.004 };

const G = 9.81;
const RHO = 1.225;

/** Resistive force (N) at speed v (m/s) on gradient gradePct. */
export function resistiveForce(v: number, gradePct: number, r: RiderSetup): number {
  const m = r.riderKg + r.bikeKg;
  const theta = Math.atan(gradePct / 100);
  return m * G * Math.sin(theta) + r.crr * m * G * Math.cos(theta) + 0.5 * RHO * r.cda * v * Math.abs(v);
}

/** Advance speed by dt seconds given power (W). Returns new speed in m/s (never negative). */
export function stepSpeed(v: number, powerW: number, gradePct: number, dt: number, r: RiderSetup): number {
  const mEff = r.riderKg + r.bikeKg + 1.5; // include wheel inertia
  const drive = powerW / Math.max(v, 1); // cap force at very low speed
  const a = (drive - resistiveForce(v, gradePct, r)) / mEff;
  return Math.max(0, v + a * dt);
}

/** Steady-state speed for a given power and grade (bisection). Useful for tests and estimates. */
export function steadySpeed(powerW: number, gradePct: number, r: RiderSetup): number {
  let lo = 0, hi = 40;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (powerW - resistiveForce(mid, gradePct, r) * mid > 0) lo = mid; else hi = mid;
  }
  return lo;
}
