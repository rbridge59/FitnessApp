// W′ balance: how much of your above-threshold energy (W′, in joules) is left. Above critical power (CP)
// you spend it watt for watt; below CP it refills, faster the further below CP you are and the emptier it is
// (the differential form of the published W′bal model). CP is taken as your FTP.
export const DEFAULT_WPRIME_J = 20000;

/** One step of W′ balance. */
export function stepWbal(bal: number, power: number, dt: number, cp: number, w0: number): number {
  if (power > cp) return bal - (power - cp) * dt;
  // dW/dt = (CP − P)(W0 − W)/W0, solved over the step.
  return w0 - (w0 - bal) * Math.exp((-(cp - power) * dt) / w0);
}

/** W′ balance for a 1 Hz power stream. */
export function wbalSeries(powers: (number | undefined)[], cp: number, w0: number): number[] {
  let bal = w0;
  return powers.map((p) => (bal = stepWbal(bal, p ?? 0, 1, cp, w0)));
}

/** Seconds until W′ runs out at this power, or null if it isn't draining. */
export const timeToEmpty = (bal: number, power: number, cp: number) => (power > cp ? Math.max(0, bal) / (power - cp) : null);

/**
 * Will what's left last the rest of this interval? Returns the most you can hold for `remainingS` seconds
 * without emptying (null if the target is below CP).
 */
export function sustainable(bal: number, remainingS: number, cp: number) {
  return remainingS > 0 ? Math.round(cp + Math.max(0, bal) / remainingS) : null;
}

/** If you went past empty, your W′ is bigger than the setting: suggest the amount you actually used. */
export function suggestWprime(series: number[], w0: number): number | null {
  const min = Math.min(...series);
  return min < -0.05 * w0 ? Math.round((w0 - min) / 500) * 500 : null;
}

export const localWprime = () => Number(localStorage.getItem('bike.wprime')) || DEFAULT_WPRIME_J;
export const setLocalWprime = (j: number) => localStorage.setItem('bike.wprime', String(Math.round(j)));
