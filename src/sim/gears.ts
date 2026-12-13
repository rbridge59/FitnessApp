// Virtual gears. Each gear multiplies the resistance the rider feels by a factor k
// (k = 1 in the middle gear). The KICKR forwards the *grade* to the Climb, so to keep the
// Climb showing the real road we leave the grade alone and fold the gear into the rolling
// resistance and wind-drag coefficients the trainer uses.

export const GEAR_COUNT = 24;
export const NEUTRAL_GEAR = 12; // 1-based
const MIN_K = 0.55, MAX_K = 1.8;

/** Resistance factor for a gear (1..GEAR_COUNT), spaced evenly on a log scale. */
export function gearFactor(gear: number): number {
  const g = Math.min(GEAR_COUNT, Math.max(1, gear));
  if (g <= NEUTRAL_GEAR) return Math.exp(Math.log(MIN_K) * (NEUTRAL_GEAR - g) / (NEUTRAL_GEAR - 1));
  return Math.exp(Math.log(MAX_K) * (g - NEUTRAL_GEAR) / (GEAR_COUNT - NEUTRAL_GEAR));
}

export interface TrainerResistance { gradePct: number; crr: number; cw: number }

/**
 * Trainer force ≈ m·g·(sinθ + crr) + ½·cw·v². We want k × that force without changing the grade,
 * so crr' = k·crr + (k−1)·sinθ and cw' = k·cw, clamped to what FTMS can carry.
 * (Easier gears on steep climbs are limited because crr can't go below zero.)
 */
export function resistanceForGear(gradePct: number, k: number, base = { crr: 0.004, cw: 0.51 }): TrainerResistance {
  const sin = Math.sin(Math.atan(gradePct / 100));
  const crr = Math.min(0.0255, Math.max(0, k * base.crr + (k - 1) * Math.max(0, sin)));
  const cw = Math.min(2.55, Math.max(0, k * base.cw));
  return { gradePct, crr, cw };
}
