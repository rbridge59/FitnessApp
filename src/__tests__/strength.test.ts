import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { defaultGym, guessEquip, homeGym, loadBar, loadingHint, nextUp, roundToGym, gymAt } from '../pt/plates';
import { e1rm, isRecord, liftSummaries, targetFor, totalLifted } from '../pt/progress';
import { importCsv, parseCsv, parseWhen } from '../pt/importCsv';
import { muscleStates } from '../pt/muscles';
import { findDb, musclesFor, swapsFor, type DbExercise } from '../library/bigdb';
import { dailyWeights, etaDate, weeklyRate } from '../health/bodyGoal';
import type { PtExercise, SessionLog } from '../pt/programme';

const db: DbExercise[] = JSON.parse(readFileSync(new URL('../../public/exdb/exercises.json', import.meta.url), 'utf8'));
const day = (d: number) => new Date(Date.UTC(2026, 11, d, 18)).toISOString();
const sess = (d: number, name: string, sets: [number, number, boolean?][]): SessionLog => ({ at: day(d), planId: 'p', planName: 'P', day: 'A', minutes: 50, exercises: [{ name, target: '8-10', sets: sets.map(([reps, kg, missed]) => ({ reps, kg, done: true, ...(missed ? { missed: true } : {}) })) }] });

describe('plate maths and gyms', () => {
  const gym = defaultGym();
  it('loads a bar from the plates you own', () => {
    expect(loadBar(100, 20, gym.plates)).toMatchObject({ totalKg: 100, exact: true });
    expect(loadBar(100, 20, gym.plates).perSide).toHaveLength(2);
    expect(loadBar(62.5, 20, gym.plates).perSide).toEqual([20, 1.25]);
    expect(loadBar(20, 20, gym.plates).perSide).toEqual([]);
    // Only one pair of 0.5s and no 1.25s: 21 kg can't be made exactly.
    const r = loadBar(22, 20, [{ kg: 0.5, pairs: 1 }]);
    expect(r).toMatchObject({ totalKg: 21, exact: false });
  });
  it('rounds to the gym and finds the next real jump', () => {
    expect(roundToGym(23, 'dumbbell', gym)).toBe(22.5);
    expect(nextUp(22.5, 'dumbbell', gym)).toBe(25);
    expect(nextUp(60, 'barbell', gym)).toBe(62.5);
    expect(nextUp(24, 'dumbbell', homeGym())).toBe(26.5); // past the biggest dumbbell: plain step
    expect(loadingHint(60, 'barbell', gym)).toBe('20 kg barbell + 20 each side');
    expect(guessEquip('Romanian deadlift (dumbbells)')).toBe('dumbbell');
    expect(guessEquip('Back squat')).toBe('barbell');
    expect(guessEquip('Lat pulldown')).toBe('machine');
  });
  it('picks the gym you are standing in', () => {
    const g = { ...gym, lat: 51.5, lon: -0.12 };
    expect(gymAt([g], { lat: 51.5005, lon: -0.1201 })?.id).toBe(g.id);
    expect(gymAt([g], { lat: 51.52, lon: -0.12 })).toBeNull();
  });
});

describe('progression', () => {
  const ex: PtExercise = { name: 'Dumbbell bench press', sets: 3, reps: '8-10', restSec: 90 };
  it('adds reps, then load, and explains why', () => {
    const t1 = targetFor(ex, [sess(1, ex.name, [[9, 20], [8, 20], [8, 20]])]);
    expect(t1).toMatchObject({ kg: 20, reps: 9 });
    expect(t1.why).toMatch(/aim for 9/);
    const t2 = targetFor(ex, [sess(1, ex.name, [[10, 20], [10, 20], [10, 20]])], defaultGym());
    expect(t2).toMatchObject({ kg: 22.5, reps: 8 });
  });
  it('never adds load after a missed set, and deloads after a stall', () => {
    expect(targetFor(ex, [sess(1, ex.name, [[10, 20], [10, 20], [6, 20, true]])])).toMatchObject({ kg: 20 });
    const stuck = [1, 3, 5].map((d) => sess(d, ex.name, [[8, 30], [8, 30], [8, 30]]));
    const t = targetFor(ex, stuck);
    expect(t.deload).toBe(true);
    expect(t.kg).toBe(27);
  });
  it('linear progression for a fixed rep count', () => {
    const sq: PtExercise = { name: 'Back squat', sets: 5, reps: '5', restSec: 180 };
    expect(targetFor(sq, [sess(1, 'Back squat', [[5, 100], [5, 100], [5, 100], [5, 100], [5, 100]])], defaultGym())).toMatchObject({ kg: 102.5, reps: 5 });
  });
  it('estimates 1RM, records and totals', () => {
    expect(e1rm(100, 5)).toBe(116.7);
    expect(e1rm(100, 15)).toBeNull();
    const logs = [sess(1, ex.name, [[10, 20]]), sess(3, ex.name, [[8, 25]])];
    expect(liftSummaries(logs)[0]).toMatchObject({ sessions: 2, best: 31.7 });
    expect(totalLifted(logs)).toBe(400);
    expect(isRecord(ex.name, { kg: 27.5, reps: 5 }, logs)).toBe('kg');
    expect(isRecord(ex.name, { kg: 20, reps: 5 }, logs)).toBeNull();
  });
});

describe('Strong and Hevy imports', () => {
  it('reads quoted CSV and dates', () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
    expect(parseWhen('5 Mar 2024, 18:30')).toBe(new Date(2024, 2, 5, 18, 30).toISOString());
    expect(parseWhen('2024-03-05 18:30:00')).toBe(new Date(2024, 2, 5, 18, 30).toISOString());
  });
  it('imports a Strong export', () => {
    const csv = `Date;Workout Name;Duration;Exercise Name;Set Order;Weight;Reps;Distance;Seconds;Notes;Workout Notes;RPE
2024-03-05 18:30:00;"Push";"1h 5m";"Bench Press (Barbell)";W;40;10;0;0;"";"";
2024-03-05 18:30:00;"Push";"1h 5m";"Bench Press (Barbell)";1;60;8;0;0;"";"";8
2024-03-05 18:30:00;"Push";"1h 5m";"Bench Press (Barbell)";2;60;8;0;0;"";"";
2024-03-07 18:00:00;"Legs";"50m";"Squat (Barbell)";1;225;5;0;0;"";"";`;
    const r = importCsv(csv, 'lb');
    expect(r.app).toBe('strong');
    expect(r.sessions).toHaveLength(2);
    expect(r.sessions[0]).toMatchObject({ day: 'Push', minutes: 65, source: 'strong' });
    expect(r.sessions[0].exercises[0].sets[0]).toMatchObject({ warmup: true });
    expect(r.sessions[0].exercises[0].sets[1]).toMatchObject({ kg: 27.25, reps: 8, rpe: 8 });
    expect(r.sessions[1].exercises[0].sets[0].kg).toBe(102);
  });
  it('imports a Hevy export', () => {
    const csv = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"
"Upper","15 Dec 2024, 18:30","15 Dec 2024, 19:35","","Lat Pulldown (Cable)",,"",0,"normal",55,10,,,
"Upper","15 Dec 2024, 18:30","15 Dec 2024, 19:35","","Plank",,"",0,"normal",,,,60,`;
    const r = importCsv(csv);
    expect(r.app).toBe('hevy');
    expect(r.sessions[0]).toMatchObject({ minutes: 65, day: 'Upper' });
    expect(r.sessions[0].exercises.map((e) => e.name)).toEqual(['Lat Pulldown (Cable)', 'Plank']);
    expect(r.sessions[0].exercises[1].sets[0]).toMatchObject({ reps: 60, kg: null });
  });
  it('rejects other files', () => { expect(() => importCsv('a,b\n1,2')).toThrow(/Strong or Hevy/); });
});

describe('library and muscle map', () => {
  it('has the full library with photos', () => {
    expect(db.length).toBeGreaterThan(800);
    expect(db.every((x) => x.im.length && x.st.length)).toBe(true);
  });
  it('matches names from other apps and suggests swaps', () => {
    expect(findDb('Bench Press (Barbell)', db)?.name).toMatch(/Bench Press/i);
    expect(musclesFor('Lat Pulldown (Cable)', db).primary).toContain('Back');
    expect(musclesFor('Goblet squat', null).primary).toEqual(['Quads']);
    const s = swapsFor('Leg press', db);
    expect(s.length).toBeGreaterThan(0);
    expect(s.every((x) => x.p.includes('quadriceps'))).toBe(true);
  });
  it('counts sets per muscle and recovery', () => {
    const now = Date.parse(day(5));
    const st = muscleStates([sess(4, 'Goblet squat', [[10, 20], [10, 20], [10, 20]])], db, now);
    const q = st.find((s) => s.muscle === 'Quads')!;
    expect(q.sets7d).toBe(3);
    expect(q.recovery).toBeLessThan(1);
    expect(st.find((s) => s.muscle === 'Chest')!.hoursSince).toBeNull();
  });
});

describe('body goal', () => {
  it('works out the weekly rate and when you get there', () => {
    const now = Date.parse('2026-12-28T08:00:00Z');
    const pts = Array.from({ length: 28 }, (_, i) => ({ t: now - (27 - i) * 86400_000, kg: 90 - i * (0.5 / 7), src: 'x' }));
    const d = dailyWeights([...pts, { t: pts[3].t + 3600_000, kg: 99, src: 'x' }]);
    expect(d).toHaveLength(28);
    expect(weeklyRate(d, now)).toBeCloseTo(-0.5, 2);
    const eta = etaDate(88, 85, -0.5, now)!;
    expect(Math.round((eta.getTime() - now) / 86400_000)).toBe(42);
    expect(etaDate(88, 85, 0.3, now)).toBeNull();
  });
});
