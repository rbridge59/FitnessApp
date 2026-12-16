import { describe, expect, it } from 'vitest';
import { EXERCISES, findExercise, filterExercises } from '../library/exercises';
import { DEMOS } from '../library/ExerciseDemo';
import { BUILT_IN } from '../pt/programme';
import { PLANS } from '../trainer/plans';
import { EXERCISES as CAMERA } from '../trainer/pose';

describe('exercise library', () => {
  it('has an entry for every exercise in the built-in programmes', () => {
    const names = [...new Set(BUILT_IN.flatMap((p) => p.days.flatMap((d) => d.exercises.map((e) => e.name))))];
    expect(names.filter((n) => !findExercise(n))).toEqual([]);
  });
  it('has an entry for every camera trainer move', () => {
    const list = CAMERA.map((e) => e.name);
    expect(list.filter((n) => !findExercise(n))).toEqual([]);
    expect(PLANS.length).toBeGreaterThan(0);
  });
  it('matches loose names', () => {
    expect(findExercise('Romanian deadlifts')?.id).toBe('rdl');
    expect(findExercise('dumbbell goblet squat')?.id).toBe('goblet-squat');
    expect(findExercise('Press-ups')?.id).toBe('pushup');
    expect(findExercise('Turkish get-up')).toBeUndefined();
  });
  it('every exercise has a demo, steps and unique id', () => {
    for (const e of EXERCISES) { expect(DEMOS[e.pattern]).toBeTruthy(); expect(e.steps.length).toBeGreaterThanOrEqual(3); }
    expect(new Set(EXERCISES.map((e) => e.id)).size).toBe(EXERCISES.length);
  });
  it('filters by muscle and kit', () => {
    const r = filterExercises('', 'Chest', 'none');
    expect(r.map((e) => e.id)).toContain('pushup');
    expect(r.every((e) => e.muscles.includes('Chest') && e.equipment.includes('none'))).toBe(true);
    expect(filterExercises('glute', '', '').length).toBeGreaterThan(2);
  });
});
