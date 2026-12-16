import { describe, expect, it } from 'vitest';
import { sessionsOf, cacheOf, type PlanSetup, type StoredPlan } from '../plan/weekPlan';
import { applyEdits, parseEdit } from '../plan/edit';
import { scoreBike, scoreRun, partPoints } from '../coach/score';
import { stepWbal, wbalSeries, suggestWprime, sustainable, timeToEmpty } from '../sim/wbal';
import type { Sample } from '../fit/exportFit';
import { BIKE_WORKOUTS } from '../sim/bikeWorkouts';
// @ts-expect-error plain JS module from the server
import { adaptPlan, undoAdapt, effectiveRecovery, adjustSession, weeklyReport } from '../../server/planadapt.mjs';

// Monday 14 Dec 2026; Mon 45, Wed 45, Fri 30, Sat 75.
const setup: PlanSetup = { goal: 'bike', level: 'regular', weeks: 8, start: '2026-12-14', minutes: [45, 0, 45, 0, 30, 75, 0], machines: { bike: true, run: true, row: false, strength: false } };
const plan: StoredPlan = { setup, moves: {}, created: '2026-12-14T08:00:00Z' };
const all = sessionsOf(plan);
const today = '2026-12-15'; // Tuesday

describe('plan changes', () => {
  it('rebuilds a changed session and keeps the id', () => {
    const s = all.find((x) => x.date === '2026-12-19')!; // Saturday long ride
    const p2 = { ...plan, changes: { [s.id]: { type: 'recovery' as const, minutes: 30, by: 'recovery' as const, note: 'x', at: '' } } };
    const s2 = sessionsOf(p2).find((x) => x.id === s.id)!;
    expect(s2.type).toBe('recovery');
    expect(s2.minutes).toBe(30);
    expect(s2.changed?.by).toBe('recovery');
    expect(s2.bike?.intervals[0].label).toBe('Easy spin');
  });
  it('adds sessions and marks skipped ones', () => {
    const s = all[0];
    const p2: StoredPlan = { ...plan, changes: { [s.id]: { skip: true, by: 'text', note: 'x', at: '' } }, added: [{ id: 'wk-2026-12-20-row-x1', date: '2026-12-20', machine: 'row', type: 'endurance', minutes: 30 }] };
    const list = sessionsOf(p2);
    expect(list.find((x) => x.id === s.id)?.skipped).toBe(true);
    expect(list.find((x) => x.id === 'wk-2026-12-20-row-x1')?.row).toBeTruthy();
    expect(cacheOf(p2).find((x) => x.id === s.id)?.skipped).toBe(true);
  });
});

describe('typing changes', () => {
  const parse = (t: string) => parseEdit(t, all, today, [], setup.minutes);
  it('busy Thursday-style: moves the day off to a free day', () => {
    const r = parse('busy saturday, move my long ride');
    expect(r.understood).toBe(true);
    const mv = r.actions.find((a) => a.op === 'move') as { id: string; date: string };
    expect(mv.id).toContain('2026-12-19');
    expect(mv.date).not.toBe('2026-12-19');
    expect(mv.date >= today).toBe(true);
    // Not next to Friday's or Monday's hard day if avoidable, and only one move.
    expect(r.actions.filter((a) => a.op === 'move')).toHaveLength(1);
  });
  it('moves to a named day', () => {
    const r = parse('move my long ride to sunday');
    expect(r.actions[0]).toMatchObject({ op: 'move', date: '2026-12-20' });
  });
  it('swaps two days', () => {
    const r = parse('swap wednesday and friday');
    expect(r.actions.filter((a) => a.op === 'move').map((a) => (a as { date: string }).date).sort()).toEqual(['2026-12-16', '2026-12-18']);
  });
  it('shortens with "only N minutes"', () => {
    const r = parse('only 30 minutes on saturday');
    expect(r.actions[0]).toMatchObject({ op: 'change', minutes: 30 });
  });
  it('eases a session when tired', () => {
    const r = parse('legs are dead, take it easy wednesday');
    expect(r.actions[0]).toMatchObject({ op: 'change' });
  });
  it('adds a session', () => {
    const r = parse('add an easy 40 min row on sunday');
    expect(r.actions[0]).toMatchObject({ op: 'add', machine: 'row', minutes: 40, date: '2026-12-20' });
  });
  it('changes availability for good', () => {
    const r = parse("I can't train on fridays any more");
    expect(r.actions[0]).toMatchObject({ op: 'avail', weekday: 4, minutes: 0 });
    expect(applyEdits(plan, r.actions, 'x').setup.minutes[4]).toBe(0);
  });
  it('swaps machine', () => {
    const r = parse('run instead of the ride on wednesday');
    expect(r.actions[0]).toMatchObject({ op: 'change', machine: 'run' });
  });
  it('says when it does not understand', () => {
    expect(parse('what is the meaning of life').understood).toBe(false);
  });
});

describe('recovery', () => {
  const cache = cacheOf(plan);
  const sat = cache.find((s) => s.date === '2026-12-19')!;
  const at = Date.parse('2026-12-19T07:30:00');
  it('caps on low HRV or short sleep', () => {
    expect(effectiveRecovery({ score: 80, parts: [{ key: 'hrv', score: 30 }] })).toBe(49);
    expect(effectiveRecovery({ score: 80, parts: [{ key: 'sleep', score: 60 }] })).toBe(55);
    expect(effectiveRecovery({ score: null })).toBeNull();
  });
  it('steps sessions down by recovery', () => {
    expect(adjustSession({ type: 'vo2', minutes: 60, machine: 'bike' }, 80)).toBeNull();
    expect(adjustSession({ type: 'vo2', minutes: 60, machine: 'bike' }, 60)).toMatchObject({ type: 'threshold' });
    expect(adjustSession({ type: 'threshold', minutes: 60, machine: 'bike' }, 45)).toMatchObject({ type: 'tempo', minutes: 50 });
    expect(adjustSession({ type: 'long', minutes: 75, machine: 'bike' }, 30)).toMatchObject({ type: 'recovery', minutes: 30, moveOriginal: true });
  });
  it('changes today once and can be undone', () => {
    const { plan: p2, applied } = adaptPlan({ ...plan, cache }, { recovery: { score: 35, parts: [{ key: 'sleep', score: 50, note: '4.5 h last night' }] }, now: at });
    expect(applied.ids).toEqual([sat.id]);
    expect(applied.message).toContain('Recovery 35');
    expect(p2.changes[sat.id]).toMatchObject({ type: 'recovery', by: 'recovery' });
    expect(sessionsOf(p2).find((s) => s.id === sat.id)?.type).toBe('recovery');
    // Runs once a day.
    expect(adaptPlan(p2, { recovery: { score: 20, parts: [] }, now: at }).applied).toBeNull();
    const back = undoAdapt(p2);
    expect(back.changes[sat.id]).toBeUndefined();
    expect(back.added.length).toBe(0);
  });
  it('leaves the plan alone when recovered or switched off', () => {
    expect(adaptPlan({ ...plan, cache }, { recovery: { score: 85, parts: [] }, now: at }).applied).toBeNull();
    expect(adaptPlan({ ...plan, cache, autoAdapt: false }, { recovery: { score: 20, parts: [] }, now: at }).applied).toBeNull();
  });
});

describe('weekly report', () => {
  it('sums plan, training and scores', () => {
    const cache = cacheOf(plan);
    const doneIds = cache.filter((s) => s.date < '2026-12-21').slice(0, 3).map((s) => s.id);
    const workouts = [
      { kind: 'bike', name: 'Threshold bike', start: '2026-12-14T18:00:00Z', durationS: 2700, avgHr: 150, score: { overall: 88 } },
      { kind: 'run', name: 'Easy run', start: '2026-12-16T18:00:00Z', durationS: 1800, score: { overall: 95 } },
    ];
    const r = weeklyReport({ plan: { ...plan, cache }, done: doneIds, workouts, profile: { zoneHistory: [{ at: '2026-12-16T19:00:00Z', what: 'ftp', from: 200, to: 210, why: '' }] }, history: [{ day: '2026-12-15', recovery: 70, sleepH: 7.2 }], from: Date.parse('2026-12-14T00:00:00'), now: Date.parse('2026-12-21T09:00:00') });
    expect(r.plan.planned).toBe(4);
    expect(r.plan.done).toBe(3);
    expect(r.training.minutes).toBe(75);
    expect(r.scores.avg).toBe(92);
    expect(r.lines.join(' ')).toContain('FTP up from 200 to 210');
    expect(r.nextWeek.length).toBeGreaterThan(0);
  });
});

const mk = (powers: number[], speedKmh?: number[]): Sample[] => powers.map((p, i) => ({ time: new Date(1_700_000_000_000 + i * 1000), power: p, speed: (speedKmh?.[i] ?? 30) / 3.6, distance: i * 8, altitude: 0 }));

describe('workout scores', () => {
  const w = BIKE_WORKOUTS.find((x) => x.id === 'sweet-spot')!;
  const target = (t: number) => { let a = 0; for (const iv of w.intervals) { if (t < a + iv.seconds) return ((iv.pctEnd !== undefined ? (iv.pct + iv.pctEnd) / 2 : iv.pct) / 100) * 200; a += iv.seconds; } return 0; };
  const len = w.intervals.reduce((a, i) => a + i.seconds, 0);
  it('scores a perfect ride near 100', () => {
    const s = scoreBike(w, mk(Array.from({ length: len }, (_, t) => target(t))), 200)!;
    expect(s.overall).toBeGreaterThanOrEqual(95);
    expect(s.completion).toBe(100);
    expect(s.parts.filter((p) => p.hard)).toHaveLength(3);
  });
  it('marks down short efforts and cut-short sessions', () => {
    const weak = scoreBike(w, mk(Array.from({ length: len }, (_, t) => target(t) * (target(t) > 150 ? 0.8 : 1))), 200)!;
    expect(weak.overall).toBeLessThan(75);
    expect(weak.verdict).toMatch(/fell short/);
    const half = scoreBike(w, mk(Array.from({ length: Math.round(len / 2) }, (_, t) => target(t))), 200)!;
    expect(half.completion).toBeLessThan(60);
  });
  it('finds the workout when recording started early', () => {
    const s = scoreBike(w, mk([...Array(60).fill(80), ...Array.from({ length: len }, (_, t) => target(t))]), 200)!;
    expect(s.offsetS).toBe(60);
    expect(s.overall).toBeGreaterThanOrEqual(90);
  });
  it('treats easy parts kindly', () => {
    expect(partPoints(120, 110, false)).toBe(100);
    expect(partPoints(180, 200, true)).toBe(70);
  });
  it('scores treadmill steps on speed', () => {
    const run = { id: 'r', name: 'r', kind: 'run' as const, description: '', steps: [{ label: 'Easy', minutes: 5, speedKmh: 8, inclinePct: 1 }, { label: 'Threshold', minutes: 5, speedKmh: 12, inclinePct: 1 }] };
    const s = scoreRun(run, mk(Array(600).fill(0), [...Array(300).fill(8), ...Array(300).fill(12)]))!;
    expect(s.overall).toBeGreaterThanOrEqual(95);
  });
});

describe('W′ balance', () => {
  it('drains above CP and refills below', () => {
    let b = 20000;
    for (let i = 0; i < 60; i++) b = stepWbal(b, 300, 1, 250, 20000);
    expect(b).toBe(17000);
    const low = b;
    for (let i = 0; i < 60; i++) b = stepWbal(b, 150, 1, 250, 20000);
    expect(b).toBeGreaterThan(low);
    expect(b).toBeLessThan(20000);
  });
  it('predicts time to empty and what you can hold', () => {
    expect(timeToEmpty(10000, 350, 250)).toBe(100);
    expect(timeToEmpty(10000, 200, 250)).toBeNull();
    expect(sustainable(6000, 60, 250)).toBe(350);
  });
  it('suggests a bigger W′ when you go past empty', () => {
    const s = wbalSeries(Array(100).fill(500), 250, 20000);
    expect(suggestWprime(s, 20000)).toBe(25000);
    expect(suggestWprime(wbalSeries(Array(30).fill(400), 250, 20000), 20000)).toBeNull();
  });
});
