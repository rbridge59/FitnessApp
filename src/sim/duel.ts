// Bike-vs-treadmill race on one screen. Each athlete has their own distance (a handicap, since
// cycling is about three times faster than running). On the shared route they're placed by how
// far through their own distance they are, so they meet the same hills at the same place.
export interface Athlete { d: number; targetM: number; finishT: number | null }

export const courseD = (a: Athlete, routeLen: number) => (Math.min(a.d, a.targetM) / a.targetM) * routeLen;
export const progress = (a: Athlete) => Math.min(1, a.d / a.targetM);

/** Suggested run distance for a fair race, from bike distance and the expected speed ratio. */
export const fairRunKm = (bikeKm: number, ratio: number) => Math.round((bikeKm / ratio) * 10) / 10;

/** Who is ahead, and by how much of the route (metres) and roughly how many seconds. */
export function lead(bike: Athlete, run: Athlete, routeLen: number, bikeSpeedMs: number, runSpeedMs: number) {
  if (bike.finishT != null || run.finishT != null) {
    const b = bike.finishT ?? Infinity, r = run.finishT ?? Infinity;
    return { leader: b <= r ? 'bike' as const : 'run' as const, metres: 0, seconds: Number.isFinite(b) && Number.isFinite(r) ? Math.abs(b - r) : null };
  }
  const gap = courseD(bike, routeLen) - courseD(run, routeLen);
  const leader = gap >= 0 ? 'bike' as const : 'run' as const;
  // Time for the one behind to cover the gap at their current course speed.
  const behind = leader === 'bike' ? run : bike;
  const behindSpeed = (leader === 'bike' ? runSpeedMs : bikeSpeedMs) * (routeLen / behind.targetM);
  return { leader, metres: Math.abs(gap), seconds: behindSpeed > 0.2 ? Math.abs(gap) / behindSpeed : null };
}
