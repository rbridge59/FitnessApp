import type { Hit } from './board';

export type GameKind = 'x01' | 'cricket' | 'atc';
export interface Player { name: string }
export interface Turn { player: number; darts: Hit[]; bust?: boolean; scoreBefore?: number }

// ---------- X01 ----------
export interface X01Options { start: 301 | 501 | 701; doubleOut: boolean; doubleIn: boolean }
export interface X01State { kind: 'x01'; opts: X01Options; players: Player[]; remaining: number[]; opened: boolean[]; turns: Turn[]; current: number; darts: Hit[]; winner?: number; legStart: number }

export const newX01 = (players: Player[], opts: X01Options): X01State =>
  ({ kind: 'x01', opts, players, remaining: players.map(() => opts.start), opened: players.map(() => !opts.doubleIn), turns: [], current: 0, darts: [], legStart: 0 });

/** Remaining score for the current player including darts thrown this turn (or the score before a bust). */
export function x01Live(s: X01State): { remaining: number; bust: boolean; checkedOut: boolean } {
  let rem = s.remaining[s.current], opened = s.opened[s.current];
  for (const d of s.darts) {
    if (!opened) { if (d.multiplier === 2) opened = true; else continue; }
    rem -= d.score;
    const finishOk = !s.opts.doubleOut || d.multiplier === 2;
    if (rem < 0 || (rem === 1 && s.opts.doubleOut) || (rem === 0 && !finishOk)) return { remaining: s.remaining[s.current], bust: true, checkedOut: false };
    if (rem === 0) return { remaining: 0, bust: false, checkedOut: true };
  }
  return { remaining: rem, bust: false, checkedOut: false };
}

export function x01Throw(s: X01State, hit: Hit): X01State {
  if (s.winner !== undefined || s.darts.length >= 3) return s;
  const next = { ...s, darts: [...s.darts, hit] };
  const live = x01Live(next);
  if (live.bust || live.checkedOut || next.darts.length === 3) return x01EndTurn(next);
  return next;
}

export function x01EndTurn(s: X01State): X01State {
  const live = x01Live(s);
  const remaining = [...s.remaining], opened = [...s.opened];
  if (!live.bust) {
    remaining[s.current] = live.remaining;
    if (s.darts.some((d) => d.multiplier === 2)) opened[s.current] = true;
    else if (s.darts.length && !s.opts.doubleIn) opened[s.current] = true;
  }
  const turn: Turn = { player: s.current, darts: s.darts, bust: live.bust, scoreBefore: s.remaining[s.current] };
  return {
    ...s, remaining, opened, turns: [...s.turns, turn], darts: [],
    winner: live.checkedOut ? s.current : undefined,
    current: live.checkedOut ? s.current : (s.current + 1) % s.players.length,
  };
}

/** Three-dart average for a player (points scored per 3 darts, busts count as zero). */
export function x01Average(s: X01State, p: number): number {
  const turns = s.turns.filter((t) => t.player === p);
  const darts = turns.reduce((a, t) => a + t.darts.length, 0);
  const pts = turns.reduce((a, t) => a + (t.bust ? 0 : t.darts.reduce((b, d) => b + d.score, 0)), 0);
  return darts ? (pts / darts) * 3 : 0;
}

// Checkout suggestions (double out), up to 3 darts. Prefers T20/T19 set-ups and common doubles.
const ALL: { label: string; score: number; double: boolean }[] = (() => {
  const out: { label: string; score: number; double: boolean }[] = [];
  for (let n = 20; n >= 1; n--) out.push({ label: `T${n}`, score: n * 3, double: false });
  out.push({ label: 'Bull', score: 50, double: true }, { label: '25', score: 25, double: false });
  for (let n = 20; n >= 1; n--) out.push({ label: `D${n}`, score: n * 2, double: true });
  for (let n = 20; n >= 1; n--) out.push({ label: `S${n}`, score: n, double: false });
  return out;
})();
const DOUBLE_PREF = ['D20', 'D16', 'D18', 'D12', 'D10', 'D8', 'Bull', 'D19', 'D17', 'D14', 'D15', 'D13', 'D11', 'D9', 'D6', 'D4', 'D2', 'D7', 'D5', 'D3', 'D1'];
const cache = new Map<string, string[] | null>();
export function checkout(score: number, dartsLeft = 3): string[] | null {
  const key = `${score}/${dartsLeft}`;
  if (cache.has(key)) return cache.get(key)!;
  let best: string[] | null = null;
  const doubles = DOUBLE_PREF.map((l) => ALL.find((a) => a.label === l)!);
  for (const d of doubles) if (d.score === score) { best = [d.label]; break; }
  if (!best && dartsLeft >= 2) {
    outer: for (const first of ALL) {
      if (first.score >= score) continue;
      for (const d of doubles) if (first.score + d.score === score) { best = [first.label, d.label]; break outer; }
    }
  }
  if (!best && dartsLeft >= 3) {
    outer3: for (const a of ALL) for (const b of ALL) {
      if (a.score + b.score >= score) continue;
      for (const d of doubles) if (a.score + b.score + d.score === score) { best = [a.label, b.label, d.label]; break outer3; }
    }
  }
  cache.set(key, best);
  return best;
}

// ---------- Cricket ----------
export const CRICKET_TARGETS = [20, 19, 18, 17, 16, 15, 25];
export interface CricketState { kind: 'cricket'; players: Player[]; marks: number[][]; points: number[]; turns: Turn[]; current: number; darts: Hit[]; winner?: number }
export const newCricket = (players: Player[]): CricketState =>
  ({ kind: 'cricket', players, marks: players.map(() => CRICKET_TARGETS.map(() => 0)), points: players.map(() => 0), turns: [], current: 0, darts: [] });

export function cricketThrow(s: CricketState, hit: Hit): CricketState {
  if (s.winner !== undefined || s.darts.length >= 3) return s;
  const marks = s.marks.map((m) => [...m]), points = [...s.points];
  const ti = CRICKET_TARGETS.indexOf(hit.segment);
  if (ti >= 0 && hit.multiplier > 0) {
    const me = marks[s.current];
    let n = hit.multiplier;
    const need = Math.max(0, 3 - me[ti]);
    const add = Math.min(n, need); me[ti] += add; n -= add;
    const othersOpen = marks.some((m, i) => i !== s.current && m[ti] < 3);
    if (n > 0 && othersOpen) points[s.current] += n * (hit.segment === 25 ? 25 : hit.segment);
  }
  const winner = marks.findIndex((m, i) => m.every((x) => x >= 3) && points[i] >= Math.max(...points.filter((_, j) => j !== i), 0));
  let next: CricketState = { ...s, marks, points, darts: [...s.darts, hit], winner: winner >= 0 ? winner : undefined };
  if (next.winner === undefined && next.darts.length === 3) next = cricketEndTurn(next);
  return next;
}
export const cricketEndTurn = (s: CricketState): CricketState =>
  ({ ...s, turns: [...s.turns, { player: s.current, darts: s.darts }], darts: [], current: (s.current + 1) % s.players.length });

// ---------- Around the clock ----------
export interface AtcState { kind: 'atc'; players: Player[]; target: number[]; turns: Turn[]; current: number; darts: Hit[]; winner?: number }
export const newAtc = (players: Player[]): AtcState => ({ kind: 'atc', players, target: players.map(() => 1), turns: [], current: 0, darts: [] });
export function atcThrow(s: AtcState, hit: Hit): AtcState {
  if (s.winner !== undefined || s.darts.length >= 3) return s;
  const target = [...s.target];
  if (hit.segment === target[s.current] && hit.multiplier > 0) target[s.current] += 1;
  if (target[s.current] === 21 && hit.segment === 20) target[s.current] = 25;
  else if (s.target[s.current] === 25 && hit.segment === 25) target[s.current] = 26;
  let next: AtcState = { ...s, target, darts: [...s.darts, hit], winner: target[s.current] > 25 ? s.current : undefined };
  if (next.winner === undefined && next.darts.length === 3) next = atcEndTurn(next);
  return next;
}
export const atcEndTurn = (s: AtcState): AtcState =>
  ({ ...s, turns: [...s.turns, { player: s.current, darts: s.darts }], darts: [], current: (s.current + 1) % s.players.length });

export type GameState = X01State | CricketState | AtcState;
export const throwDart = (g: GameState, h: Hit): GameState => g.kind === 'x01' ? x01Throw(g, h) : g.kind === 'cricket' ? cricketThrow(g, h) : atcThrow(g, h);
export const endTurn = (g: GameState): GameState => g.kind === 'x01' ? x01EndTurn(g) : g.kind === 'cricket' ? cricketEndTurn(g) : atcEndTurn(g);
