// Hands your profile and today's workouts to Pulse Ride, the Windows game, and opens it.
import { api } from './api';
import { localZones } from './coach/zonesStore';
import { planDoneLocal } from './plans';
import { localPlan, sessionsOf, today, WEEK_PLAN } from './plan/weekPlan';
import { STAMINA_PLAN } from './sim/stamina';
import { DEFAULT_RIDER, type RiderSetup } from './sim/physics';
import type { BikeWorkout } from './sim/bikeWorkouts';
import type { Workout } from './sim/workouts';
import type { RowWorkout } from './sim/rowWorkouts';
import type { ZoneSettings } from './sim/zones';

export type GameKind = 'bike' | 'run' | 'row';
export interface GameStep { label: string; seconds: number; watts?: number; wattsEnd?: number; kmh?: number; incline?: number; split?: number; spm?: number }
export interface GameWorkout { id: string; kind: GameKind; name: string; chosen?: boolean; plan?: string; steps: GameStep[] }
type Source = { bike?: BikeWorkout; run?: Workout; row?: RowWorkout };

const LINKED = 'game.linked';
/** The game is a Windows program, so there is nothing to open on anything else. */
export const canPlay = () => /Windows/.test(navigator.userAgent);

const planOf = (id: string) => (id.startsWith('wk-') ? WEEK_PLAN : id.startsWith('st-') ? STAMINA_PLAN : id.startsWith('p5k-') ? 'walk5k' : undefined);

/** A workout with its targets worked out from your zones, so the game needn't know about them. */
export function gameWorkout(s: Source, z: ZoneSettings): GameWorkout | null {
  if (s.bike) {
    if (s.bike.ramp) return null; // the ramp test sets your FTP, so it stays in the app
    const w = (pct: number) => Math.round((pct * z.ftp) / 100);
    return { id: s.bike.id, kind: 'bike', name: s.bike.name, plan: planOf(s.bike.id), steps: s.bike.intervals.map((i) => ({ label: i.label, seconds: i.seconds, watts: w(i.pct), ...(i.pctEnd !== undefined ? { wattsEnd: w(i.pctEnd) } : {}) })) };
  }
  if (s.run) {
    if (s.run.id === 'free') return null;
    return { id: s.run.id, kind: 'run', name: s.run.name, plan: planOf(s.run.id), steps: s.run.steps.map((x) => ({ label: x.label, seconds: Math.round(x.minutes * 60), kmh: x.speedKmh, incline: x.inclinePct })) };
  }
  if (s.row) {
    if (s.row.id === 'free') return null;
    return { id: s.row.id, kind: 'row', name: s.row.name, plan: planOf(s.row.id), steps: s.row.steps.map((x) => ({ label: x.label, seconds: x.seconds, split: Math.round(((z.split2kS ?? 125) * x.splitPct) / 100), spm: x.spm })) };
  }
  return null;
}

function handover(chosen?: Source) {
  const z = localZones();
  let rider: RiderSetup = DEFAULT_RIDER;
  try { rider = { ...rider, ...JSON.parse(localStorage.getItem('rider') ?? '{}') }; } catch { /* keep the defaults */ }
  const done = planDoneLocal(WEEK_PLAN), day = today();
  const planned = sessionsOf(localPlan()).filter((s) => s.date === day && !s.skipped && !done.includes(s.id)).map((s) => gameWorkout(s, z)).filter((w): w is GameWorkout => !!w);
  const pick = chosen ? gameWorkout(chosen, z) : null;
  const workouts = pick ? [{ ...pick, chosen: true }, ...planned.filter((w) => w.id !== pick.id)] : planned;
  return { date: day, profile: { riderKg: rider.riderKg, bikeKg: rider.bikeKg, ftp: z.ftp, thresholdKmh: z.thresholdKmh, split2kS: z.split2kS }, workouts };
}

/** Opens the game on this PC, signed in as you, with this workout ready if there is one. */
export async function playInGame(kind: GameKind, chosen?: Source) {
  const { code } = await api<{ code: string }>('/api/game/link', { method: 'POST', body: handover(chosen) });
  localStorage.setItem(LINKED, '1');
  location.href = `pulseride://play?${new URLSearchParams({ app: location.origin, code, sport: kind })}`;
}

/** Keeps the game's copy of today's plan fresh, for when it's opened from the desktop instead. */
export function refreshGame() {
  if (localStorage.getItem(LINKED) !== '1') return;
  void api('/api/game', { method: 'PUT', body: handover() }).catch(() => {});
}
