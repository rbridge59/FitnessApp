// AI race bots for bike and treadmill races. Each bot has a racing style and an ability relative
// to you; they attack, sit in the draft, climb and sprint for the line. Original names and rules.
import { stepSpeed, type RiderSetup } from './physics';

export type Style = 'diesel' | 'attacker' | 'climber' | 'sprinter' | 'sitter';
export type Difficulty = 'easy' | 'matched' | 'hard';
export interface Bot {
  id: string; name: string; style: Style; ability: number;
  d: number; v: number; finishT?: number; status: string;
  attackUntil: number; recoverUntil: number; nextAttack: number; drafting: boolean;
}
export interface Race {
  kind: 'bike' | 'run'; distanceM: number; t: number; bots: Bot[]; events: { t: number; text: string }[]; seed: number;
}

const NAMES: [string, Style][] = [
  ['Mo Steady', 'diesel'], ['Jaz Rocket', 'attacker'], ['Ivy Peaks', 'climber'], ['Rex Dash', 'sprinter'],
  ['Pip Shadow', 'sitter'], ['Lou Grinder', 'diesel'], ['Nia Spark', 'attacker'], ['Theo Hill', 'climber'],
  ['Kai Bolt', 'sprinter'], ['Wren Quiet', 'sitter'],
];
export const STYLE_TEXT: Record<Style, string> = {
  diesel: 'steady all the way', attacker: 'attacks often', climber: 'strong uphill', sprinter: 'fast finish', sitter: 'sits in, then kicks',
};
const LEVEL: Record<Difficulty, number> = { easy: 0.86, matched: 0.96, hard: 1.06 }; // a bit under you, since bots draft each other

/** Small deterministic random generator, so races (and tests) are repeatable from a seed. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export function makeRace(kind: 'bike' | 'run', distanceM: number, size: number, difficulty: Difficulty, seed = Date.now() % 1e9): Race {
  const r = rng(seed);
  const pool = [...NAMES].sort(() => r() - 0.5).slice(0, Math.min(size, NAMES.length));
  const lvl = LEVEL[difficulty];
  // Spread abilities around the level so some finish ahead of you and some behind.
  const bots = pool.map(([name, style], i): Bot => ({
    id: `b${i}`, name, style, ability: +(lvl * (0.93 + (0.14 * i) / Math.max(1, pool.length - 1)) * (0.99 + r() * 0.02)).toFixed(3),
    d: 0, v: 0, status: '', attackUntil: 0, recoverUntil: 0, nextAttack: 60 + r() * 240, drafting: false,
  }));
  return { kind, distanceM, t: 0, bots, events: [], seed };
}

/** How hard a bot is pushing right now, as a multiple of its normal race effort. */
export function effort(b: Bot, race: Race, grade: number, ahead: Bot | { d: number } | null, roll: () => number): { f: number; status: string; event?: string } {
  const left = race.distanceM - b.d;
  const kick = race.kind === 'bike' ? 400 : 250;
  let f = 1, status = '', event: string | undefined;
  const gap = ahead ? ahead.d - b.d : Infinity;
  if (b.style === 'climber' && grade > 3) { f *= 1.08; status = 'climbing'; }
  if (b.style === 'diesel') f *= 1.01;
  if (b.style === 'sitter' && gap > 0 && gap < 15 && left > kick) { f *= 0.95; status = 'sitting in'; }
  if (b.style === 'attacker' || (b.style !== 'diesel' && b.style !== 'sitter' && roll() < 0.0015)) {
    if (race.t >= b.nextAttack && race.t > b.recoverUntil && left > kick * 2) {
      b.attackUntil = race.t + 20 + roll() * 25; b.recoverUntil = b.attackUntil + 40; b.nextAttack = b.recoverUntil + 120 + roll() * 240;
      event = `${b.name} attacks!`;
    }
  }
  if (race.t < b.attackUntil) { f *= 1.22; status = 'attacking'; }
  else if (race.t < b.recoverUntil) { f *= 0.92; status = 'recovering'; }
  // Everyone lifts the pace near the end; sprinters and sitters kick hardest.
  if (left < kick) {
    const k = b.style === 'sprinter' ? 1.3 : b.style === 'sitter' ? 1.22 : b.style === 'diesel' ? 1.05 : 1.12;
    f *= race.kind === 'run' ? 1 + (k - 1) * 0.6 : k;
    if (!b.status.startsWith('sprint')) event = `${b.name} is sprinting for the line!`;
    status = 'sprinting';
  }
  return { f, status, event };
}

export interface StepOpts {
  gradeAt: (d: number) => number;
  me: number;                    // your distance
  bike?: { refPower: number; rider: RiderSetup };
  run?: { refSpeedKmh: number };
  roll?: () => number;
}

/** Advance the race by dt seconds. */
export function stepRace(race: Race, dt: number, o: StepOpts) {
  race.t += dt;
  const roll = o.roll ?? Math.random;
  const others = (b: Bot) => [...race.bots.filter((x) => x !== b && x.finishT === undefined).map((x) => x.d), o.me];
  for (const b of race.bots) {
    if (b.finishT !== undefined) continue;
    const ahead = others(b).filter((d) => d > b.d).sort((a, c) => a - c)[0];
    const grade = o.gradeAt(b.d);
    const e = effort(b, race, grade, ahead === undefined ? null : { d: ahead }, roll);
    if (e.event && e.status !== b.status) race.events.push({ t: race.t, text: e.event });
    b.status = e.status;
    b.drafting = ahead !== undefined && ahead - b.d > 1 && ahead - b.d < 12;
    if (o.bike) {
      const rider = { ...o.bike.rider, cda: o.bike.rider.cda * (b.drafting ? 0.8 : 1) };
      b.v = stepSpeed(b.v, o.bike.refPower * b.ability * e.f, grade, dt, rider);
    } else if (o.run) {
      const hill = 1 / (1 + 0.04 * Math.max(-2, grade)); // running uphill is slower, downhill a bit faster
      const target = (o.run.refSpeedKmh / 3.6) * b.ability * e.f * hill;
      b.v += (target - b.v) * Math.min(1, dt / 3);
    }
    const before = b.d;
    b.d += b.v * dt;
    if (b.d >= race.distanceM) {
      b.finishT = race.t - dt + ((race.distanceM - before) / Math.max(0.1, b.v));
      b.d = race.distanceM;
      race.events.push({ t: race.t, text: `${b.name} finishes ${ordinal(race.bots.filter((x) => x.finishT !== undefined).length)}.` });
    }
  }
  if (race.events.length > 30) race.events.splice(0, race.events.length - 30);
}

/** Is a rider at distance `me` in a bot's draft (1-12 m behind)? */
export const inDraft = (race: Race, me: number) => race.bots.some((b) => b.finishT === undefined && b.d - me > 1 && b.d - me < 12);

export function ordinal(n: number) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

export interface Placing { id: string; name: string; me?: boolean; d: number; time?: number; style?: Style; status?: string }

/** Current order, leader first. Finished riders are ordered by time. */
export function standings(race: Race, me: number, myTime?: number): Placing[] {
  const all: Placing[] = [
    ...race.bots.map((b) => ({ id: b.id, name: b.name, d: b.d, time: b.finishT, style: b.style, status: b.status })),
    { id: 'me', name: 'You', me: true, d: Math.min(me, race.distanceM), time: myTime },
  ];
  return all.sort((a, b) => (a.time !== undefined && b.time !== undefined ? a.time - b.time : a.time !== undefined ? -1 : b.time !== undefined ? 1 : b.d - a.d));
}

/** Final result once you cross the line; bots still racing get an estimated time. */
export function results(race: Race, myTime: number): Placing[] {
  const est = race.bots.map((b) => ({ id: b.id, name: b.name, style: b.style, d: race.distanceM, time: b.finishT ?? race.t + (race.distanceM - b.d) / Math.max(0.5, b.v || 1) }));
  return [...est, { id: 'me', name: 'You', me: true, d: race.distanceM, time: myTime }].sort((a, b) => a.time! - b.time!);
}
