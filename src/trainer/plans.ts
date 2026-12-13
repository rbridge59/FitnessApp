// Guided workouts: a list of sets (reps or timed holds) with rest between them.
export interface PlanSet { ex: string; reps?: number; seconds?: number; restS: number }
export interface Plan { id: string; name: string; text: string; sets: PlanSet[]; weights?: boolean }

const rounds = (n: number, sets: PlanSet[]) => Array.from({ length: n }, () => sets).flat();

export const PLANS: Plan[] = [
  {
    id: 'starter', name: 'Starter', text: 'About 8 minutes. A gentle full-body introduction.',
    sets: [
      { ex: 'jacks', reps: 15, restS: 30 }, { ex: 'squat', reps: 10, restS: 45 }, { ex: 'pushup', reps: 6, restS: 45 },
      { ex: 'lunge', reps: 10, restS: 45 }, { ex: 'plank', seconds: 20, restS: 0 },
    ],
  },
  {
    id: 'full', name: 'Full body', text: 'About 18 minutes. Two rounds of six moves.',
    sets: rounds(2, [
      { ex: 'jacks', reps: 25, restS: 30 }, { ex: 'squat', reps: 15, restS: 40 }, { ex: 'pushup', reps: 10, restS: 40 },
      { ex: 'lunge', reps: 12, restS: 40 }, { ex: 'press', reps: 12, restS: 40 }, { ex: 'plank', seconds: 40, restS: 60 },
    ]),
  },
  {
    id: 'legs', name: 'Legs and core', text: 'About 15 minutes. Squats, lunges and planks.',
    sets: rounds(3, [{ ex: 'squat', reps: 15, restS: 40 }, { ex: 'lunge', reps: 12, restS: 40 }, { ex: 'plank', seconds: 30, restS: 60 }]),
  },
  {
    id: 'upper', name: 'Upper body', text: 'About 14 minutes. Push-ups, presses and curls (dumbbells optional).',
    sets: rounds(3, [{ ex: 'pushup', reps: 10, restS: 45 }, { ex: 'press', reps: 12, restS: 45 }, { ex: 'curl', reps: 12, restS: 60 }]),
  },
  {
    id: 'cardio', name: 'Cardio blast', text: 'About 10 minutes. Fast moves, short rests.',
    sets: rounds(3, [{ ex: 'jacks', reps: 30, restS: 20 }, { ex: 'squat', reps: 20, restS: 20 }, { ex: 'lunge', reps: 16, restS: 40 }]),
  },
  {
    id: 'db-full', name: 'Dumbbell full body', text: 'About 30 minutes. Adjustable dumbbells and a bench, 3 rounds.', weights: true,
    sets: rounds(3, [
      { ex: 'goblet', reps: 10, restS: 60 }, { ex: 'bench', reps: 10, restS: 60 }, { ex: 'row', reps: 10, restS: 60 },
      { ex: 'rdl', reps: 10, restS: 60 }, { ex: 'press', reps: 10, restS: 90 },
    ]),
  },
  {
    id: 'db-push', name: 'Push day', text: 'About 25 minutes. Bench press, shoulder press, raises, push-ups.', weights: true,
    sets: rounds(3, [{ ex: 'bench', reps: 10, restS: 75 }, { ex: 'press', reps: 10, restS: 60 }, { ex: 'raise', reps: 12, restS: 45 }, { ex: 'pushup', reps: 10, restS: 75 }]),
  },
  {
    id: 'db-pull-legs', name: 'Pull and legs', text: 'About 30 minutes. Rows, curls, deadlifts and split squats.', weights: true,
    sets: rounds(3, [{ ex: 'row', reps: 10, restS: 60 }, { ex: 'curl', reps: 12, restS: 45 }, { ex: 'rdl', reps: 10, restS: 60 }, { ex: 'split', reps: 10, restS: 90 }]),
  },
];

/** Dumbbell weight memory: the last weight used per exercise, and a suggestion for next time. */
export const STEP_KG = 2;
export const lastKg = (ex: string) => Number(localStorage.getItem(`trainer.kg.${ex}`) ?? 0);
export const rememberKg = (ex: string, kg: number) => localStorage.setItem(`trainer.kg.${ex}`, String(kg));
/** Progression: hit every rep with good form → go up a step next time; well short → come down a step. */
export function nextKg(kg: number, reps: number, target: number | undefined, formPct: number): { kg: number; why: string } {
  if (!target || !kg) return { kg, why: '' };
  if (reps >= target && formPct >= 80) return { kg: kg + STEP_KG, why: 'All reps with good form: try heavier next time' };
  if (reps < target * 0.7 || formPct < 55) return { kg: Math.max(STEP_KG, kg - STEP_KG), why: 'Go a little lighter next time to keep good form' };
  return { kg, why: 'Stay at this weight' };
}

/** Rough calories: MET × kg × hours. */
export const kcalFor = (met: number, kg: number, seconds: number) => (met * kg * seconds) / 3600;
