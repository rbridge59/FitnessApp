import { describe, expect, it } from 'vitest';
import { BUILT_IN, nextKg, parseExercise, parsePlanText, restAfter, sessionStats } from '../pt/programme';

describe('PT programmes', () => {
  it('has three built-in programmes with sensible days', () => {
    expect(BUILT_IN).toHaveLength(3);
    for (const p of BUILT_IN) for (const d of p.days) expect(d.exercises.length).toBeGreaterThanOrEqual(4);
  });

  it('reads exercise lines in common formats', () => {
    expect(parseExercise('Bench press 4x8 @ 60kg rest 90')).toEqual({ name: 'Bench press', sets: 4, reps: '8', kg: 60, restSec: 90 });
    expect(parseExercise('Squat: 3 sets of 10-12, 40 kg, 2 min rest')).toMatchObject({ name: 'Squat', sets: 3, reps: '10-12', kg: 40, restSec: 120 });
    expect(parseExercise('Plank 3 x 45s')).toMatchObject({ name: 'Plank', sets: 3, reps: '45s' });
    expect(parseExercise('Lunges 3×10 each leg')).toMatchObject({ name: 'Lunges', reps: '10', note: 'Each leg' });
    expect(parseExercise('Curl 3x12 @ 25lb')).toMatchObject({ kg: 11.5 });
    expect(parseExercise('Warm up for five minutes')).toBeNull();
  });

  it('splits pasted text into days and reports lines it skipped', () => {
    const { plan, skipped } = parsePlanText(`Day 1 - Push
Bench press 4x8 @ 60kg
Shoulder press 3 x 10-12

Day 2: Pull
- Row 4x10 rest 60
Warm up well first
Legs:
1. Goblet squat 3x12`);
    expect(plan.days.map((d) => d.name)).toEqual(['Day 1 - Push', 'Day 2: Pull', 'Legs']);
    expect(plan.days[1].exercises[0]).toMatchObject({ name: 'Row', restSec: 60 });
    expect(plan.days[2].exercises[0].name).toBe('Goblet squat');
    expect(skipped).toEqual(['Warm up well first']);
  });

  it('progresses weight only when every set hit the top of the range', () => {
    const sets = (reps: number[], missed = false) => reps.map((r) => ({ reps: r, kg: 20, done: true, missed }));
    expect(nextKg('8-10', { name: 'x', target: '8-10', sets: sets([10, 10, 10]) })).toBe(22.5);
    expect(nextKg('8-10', { name: 'x', target: '8-10', sets: sets([10, 9, 8]) })).toBe(20);
    expect(nextKg('8-10', { name: 'x', target: '8-10', sets: [...sets([10, 10]), { reps: 6, kg: 20, done: true, missed: true }] })).toBe(20);
    expect(restAfter(90, true)).toBeGreaterThan(90);
  });

  it('summarises a session', () => {
    const s = sessionStats({ at: '', planId: 'a', planName: 'A', day: 'D', minutes: 30, exercises: [{ name: 'x', target: '8', sets: [{ reps: 8, kg: 50, done: true }, { reps: 5, kg: 50, done: true, missed: true }] }] });
    expect(s).toEqual({ done: 1, missed: 1, total: 2, volumeKg: 400 });
  });
});
