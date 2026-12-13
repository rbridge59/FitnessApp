import { describe, expect, it } from 'vitest';
import { angle, EXERCISES, exerciseById, inView, RepCounter, type Pt } from '../trainer/pose';
import { nextKg, PLANS } from '../trainer/plans';

// A front-facing body; `sq` 0 = standing, 1 = thighs level.
function body(sq: number, arms: 'down' | 'up' = 'down'): Pt[] {
  const lm: Pt[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.99 }));
  const set = (i: number, x: number, y: number) => { lm[i] = { x, y, visibility: 0.99 }; };
  const hipY = 0.55 + 0.17 * sq, kneeY = 0.72, ankleY = 0.9;
  set(0, 0.5, 0.15 + 0.17 * sq);
  set(11, 0.44, 0.3 + 0.17 * sq); set(12, 0.56, 0.3 + 0.17 * sq);
  set(23, 0.46, hipY); set(24, 0.54, hipY);
  set(25, 0.44 - 0.03 * sq, kneeY); set(26, 0.56 + 0.03 * sq, kneeY);
  set(27, 0.45, ankleY); set(28, 0.55, ankleY);
  const sy = 0.3 + 0.17 * sq;
  if (arms === 'down') { set(13, 0.42, sy + 0.13); set(14, 0.58, sy + 0.13); set(15, 0.42, sy + 0.25); set(16, 0.58, sy + 0.25); }
  else { set(13, 0.36, sy - 0.08); set(14, 0.64, sy - 0.08); set(15, 0.36, sy - 0.2); set(16, 0.64, sy - 0.2); }
  return lm;
}

describe('trainer pose maths', () => {
  it('measures joint angles', () => {
    expect(angle({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })).toBeCloseTo(90);
    expect(angle({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 })).toBeCloseTo(180);
  });

  it('counts front-on squats and ignores half reps', () => {
    const c = new RepCounter(exerciseById('squat'));
    let t = 0; const feed = (sq: number, n = 6) => { for (let i = 0; i < n; i++) c.update(body(sq), 16 / 9, (t += 33)); };
    feed(0);
    for (let r = 0; r < 3; r++) { feed(0.5); feed(0.95); feed(0.5); feed(0); }
    expect(c.reps).toBe(3);
    // Half squat: not counted, and the counter says so.
    let shallow = '';
    for (const sq of [0.2, 0.4, 0.55, 0.55, 0.55, 0.55, 0.3, 0, 0, 0, 0, 0]) for (let i = 0; i < 3; i++) { const r = c.update(body(sq), 16 / 9, (t += 33)); if (r.cues.length) shallow = r.cues[0]; }
    expect(c.reps).toBe(3);
    expect(shallow).toMatch(/deeper/);
  });

  it('counts shoulder presses', () => {
    const c = new RepCounter(exerciseById('press')); let t = 0;
    // Arms bent at shoulders (elbows out, wrists up) → straight overhead.
    const bent = (): Pt[] => { const lm = body(0); lm[13] = { x: 0.34, y: 0.32, visibility: 1 }; lm[14] = { x: 0.66, y: 0.32, visibility: 1 }; lm[15] = { x: 0.34, y: 0.2, visibility: 1 }; lm[16] = { x: 0.66, y: 0.2, visibility: 1 }; return lm; };
    const up = (): Pt[] => { const lm = body(0); lm[13] = { x: 0.42, y: 0.18, visibility: 1 }; lm[14] = { x: 0.58, y: 0.18, visibility: 1 }; lm[15] = { x: 0.41, y: 0.05, visibility: 1 }; lm[16] = { x: 0.59, y: 0.05, visibility: 1 }; return lm; };
    for (let r = 0; r < 4; r++) { for (let i = 0; i < 8; i++) c.update(up(), 16 / 9, (t += 33)); for (let i = 0; i < 8; i++) c.update(bent(), 16 / 9, (t += 33)); }
    for (let i = 0; i < 8; i++) c.update(up(), 16 / 9, (t += 33));
    expect(c.reps).toBe(4);
  });

  it('needs the body in view', () => {
    const lm = body(0); lm[27].visibility = 0.1;
    expect(inView(exerciseById('squat'), lm)).toBe(false);
    expect(inView(exerciseById('curl'), lm)).toBe(true);
  });

  it('every plan uses real exercises', () => {
    for (const p of PLANS) for (const s of p.sets) expect(EXERCISES.some((e) => e.id === s.ex)).toBe(true);
  });

  it('suggests dumbbell weights for next time', () => {
    expect(nextKg(10, 10, 10, 90).kg).toBe(12);
    expect(nextKg(10, 9, 10, 85).kg).toBe(10);
    expect(nextKg(10, 5, 10, 85).kg).toBe(8);
  });
});
