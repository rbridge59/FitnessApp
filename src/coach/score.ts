// Workout scoring: after a structured session, line the recording up with the plan, find each interval,
// and score how closely you held each target. Original scoring: hard parts count double, falling short of a
// hard target costs more than going over, and easy parts only lose points if you go well over.
import type { Sample } from '../fit/exportFit';
import type { BikeWorkout } from '../sim/bikeWorkouts';
import type { Workout } from '../sim/workouts';
import type { RowWorkout } from '../sim/rowWorkouts';

export type ScoreUnit = 'W' | 'km/h' | '/500m';
export interface PartScore { label: string; start: number; seconds: number; unit: ScoreUnit; target: number; actual: number | null; inRangePct: number; score: number; hard: boolean }
export interface SessionScore { overall: number; completion: number; offsetS: number; verdict: string; parts: PartScore[] }

interface Seg { label: string; start: number; seconds: number; target: number; hard: boolean }
type Metric = { unit: ScoreUnit; tol: number; value: (s: Sample) => number | undefined; show: (v: number) => number };

const HARD_RE = /threshold|vo2|sweet|tempo|sprint|hard|fast|over|under|test|time trial|steady-hard|interval|effort|climb|\d+ spm/i;

function bikeSegs(w: BikeWorkout, ftp: number): Seg[] {
  let t = 0;
  return w.intervals.map((iv) => {
    const pct = iv.pctEnd !== undefined ? (iv.pct + iv.pctEnd) / 2 : iv.pct;
    const s = { label: iv.label, start: t, seconds: iv.seconds, target: Math.round((pct / 100) * ftp), hard: pct >= 76 };
    t += iv.seconds; return s;
  });
}
function runSegs(w: Workout): Seg[] {
  let t = 0;
  const easy = Math.min(...w.steps.map((s) => s.speedKmh));
  return w.steps.map((st) => {
    const s = { label: st.label, start: t, seconds: st.minutes * 60, target: st.speedKmh, hard: HARD_RE.test(st.label) || (st.speedKmh > easy * 1.25 && !/warm|cool|walk|jog|easy/i.test(st.label)) };
    t += st.minutes * 60; return s;
  });
}
function rowSegs(w: RowWorkout, split2k: number): Seg[] {
  let t = 0;
  return w.steps.map((st) => {
    // Score rowing on boat speed (higher is harder), show it as a split.
    const s = { label: st.label, start: t, seconds: st.seconds, target: 500 / ((split2k * st.splitPct) / 100), hard: st.splitPct <= 112 };
    t += st.seconds; return s;
  });
}

const METRIC: Record<'bike' | 'run' | 'row', Metric> = {
  bike: { unit: 'W', tol: 0.08, value: (s) => s.power, show: (v) => Math.round(v) },
  run: { unit: 'km/h', tol: 0.03, value: (s) => s.speed * 3.6, show: (v) => Math.round(v * 10) / 10 },
  row: { unit: '/500m', tol: 0.04, value: (s) => s.speed, show: (v) => (v > 0 ? Math.round(500 / v) : 0) },
};

/** Points for one part from its average against target (0–100). */
export function partPoints(actual: number, target: number, hard: boolean): number {
  if (!(target > 0)) return 100;
  const d = (actual - target) / target;
  const pen = hard ? (d < 0 ? -d * 3 : Math.max(0, d - 0.05) * 1.5) : d > 0.15 ? (d - 0.15) * 1.5 : 0;
  return Math.round(100 * (1 - Math.min(1, pen)));
}

const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);

/** Error of a lag between the recording and the plan (hard parts only), to find where the workout really started. */
function lagError(vals: (number | undefined)[], segs: Seg[], off: number) {
  let err = 0, n = 0;
  for (const g of segs) {
    if (!g.hard || !(g.target > 0)) continue;
    for (let t = g.start; t < g.start + g.seconds; t += 2) {
      const v = vals[t + off];
      if (v === undefined) continue;
      err += Math.min(1, Math.abs(v - g.target) / g.target); n++;
    }
  }
  return n > 20 ? err / n : Infinity;
}

function score(samples: Sample[], segs: Seg[], m: Metric): SessionScore | null {
  if (!segs.length || samples.length < 60) return null;
  const vals = samples.map(m.value);
  // Recording usually starts with the workout; allow for it starting up to 2 minutes early.
  let offsetS = 0;
  const base = lagError(vals, segs, 0);
  let best = base;
  for (let off = 5; off <= 120; off += 5) { const e = lagError(vals, segs, off); if (e < best) { best = e; offsetS = off; } }
  if (offsetS) for (let off = Math.max(1, offsetS - 4); off <= offsetS + 4; off++) { const e = lagError(vals, segs, off); if (e < best) { best = e; offsetS = off; } }
  if (best > base * 0.85) offsetS = 0;
  const parts: PartScore[] = [];
  let covered = 0, total = 0, wsum = 0, psum = 0;
  for (const g of segs) {
    const skip = g.hard ? Math.min(15, Math.round(g.seconds * 0.1)) : 0; // time to get up to power
    const got: number[] = [];
    for (let t = g.start + skip; t < g.start + g.seconds; t++) { const v = vals[t + offsetS]; if (v !== undefined && t + offsetS < vals.length) got.push(v); }
    const want = g.seconds - skip;
    const frac = want > 0 ? got.length / want : 0;
    const actual = frac >= 0.5 ? mean(got) : null;
    const inRange = actual === null ? 0 : Math.round((100 * got.filter((v) => (g.hard ? Math.abs(v - g.target) <= g.target * m.tol : v <= g.target * (1 + m.tol * 2))).length) / got.length);
    let pts = actual === null ? 0 : partPoints(actual, g.target, g.hard);
    if (actual !== null && g.hard) pts = Math.round(0.75 * pts + 0.25 * inRange);
    if (actual !== null && frac < 0.95) pts = Math.round(pts * frac);
    const w = g.seconds * (g.hard ? 2 : 1);
    wsum += w; psum += w * pts; total += g.seconds; covered += Math.min(1, frac) * g.seconds;
    parts.push({ label: g.label, start: g.start, seconds: g.seconds, unit: m.unit, target: m.show(g.target), actual: actual === null ? null : m.show(actual), inRangePct: inRange, score: pts, hard: g.hard });
  }
  const overall = Math.round(psum / Math.max(1, wsum));
  const completion = Math.round((100 * covered) / Math.max(1, total));
  const hard = parts.filter((p) => p.hard && p.actual !== null);
  const worst = hard.length ? hard.reduce((a, b) => (b.score < a.score ? b : a)) : null;
  const short = hard.filter((p) => m.unit === '/500m' ? p.actual! > p.target : p.actual! < p.target * (1 - m.tol)).length;
  let verdict = overall >= 90 ? 'Nailed it: every target held.' : overall >= 75 ? 'Good session, close to plan.' : overall >= 55 ? 'Some of it on target.' : 'Well off the plan today.';
  if (completion < 90) verdict += ` You did ${completion}% of it.`;
  else if (short && worst && worst.score < 75) verdict += ` ${short} hard part${short > 1 ? 's' : ''} fell short, the toughest was ${worst.label.toLowerCase()} at ${worst.actual} vs ${worst.target} ${m.unit}.`;
  return { overall, completion, offsetS, verdict, parts: parts.slice(0, 60) };
}

export const scoreBike = (w: BikeWorkout, samples: Sample[], ftp: number) => (w.ramp ? null : score(samples, bikeSegs(w, ftp), METRIC.bike));
export const scoreRun = (w: Workout, samples: Sample[]) => score(samples, runSegs(w), METRIC.run);
export const scoreRow = (w: RowWorkout, samples: Sample[], split2k: number) => score(samples, rowSegs(w, split2k), METRIC.row);

export const fmtTarget = (v: number, unit: ScoreUnit) => (unit === '/500m' ? `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}` : `${v}`);
