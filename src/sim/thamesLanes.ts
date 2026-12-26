// Kept apart from thames.ts so the views can use it without loading the route's data.

/** Tight spots under bridges: from and to (metres round the loop), and how far out another boat may row there. */
const TIGHT = [[600, 640, 11], [3570, 3630, 10], [4470, 4540, 7.2], [5230, 5300, 7.2], [9280, 9320, 10.8]];
/** How far to the side of the rowing line another boat may be, steering in over the 80 m before a tight spot. */
export function laneRoom(d: number) {
  let room = 11.4;
  for (const [from, to, most] of TIGHT) { const away = Math.min(1, Math.max(0, from - d, d - to) / 80); room = Math.min(room, most + (11.4 - most) * away * away * (3 - 2 * away)); }
  return room;
}
