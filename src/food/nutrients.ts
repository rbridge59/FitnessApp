// Nutrient helpers for the browser (same rules as server/nutrition.mjs).
import type { Nutrients } from '../api';

export const NUTRIENT_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fibre', 'sugars', 'satFat', 'salt', 'potassium', 'calcium', 'iron', 'magnesium', 'zinc', 'vitA', 'vitC', 'vitD', 'b12', 'folate'] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];

const num = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));

/** Open Food Facts nutriments -> per 100 g (grams for macros, mg/µg for minerals and vitamins). */
export function offPer100(n: Record<string, unknown> = {}): Nutrients {
  const g = (k: string) => num(n[`${k}_100g`]);
  const mg = (k: string) => (g(k) !== undefined ? g(k)! * 1000 : undefined);
  const ug = (k: string) => (g(k) !== undefined ? g(k)! * 1e6 : undefined);
  const kcal = g('energy-kcal') ?? (g('energy') !== undefined ? g('energy')! / 4.184 : undefined);
  const salt = g('salt') ?? (g('sodium') !== undefined ? g('sodium')! * 2.5 : undefined);
  const raw: Nutrients = { kcal, protein: g('proteins'), carbs: g('carbohydrates'), fat: g('fat'), fibre: g('fiber'), sugars: g('sugars'), satFat: g('saturated-fat'), salt,
    potassium: mg('potassium'), calcium: mg('calcium'), iron: mg('iron'), magnesium: mg('magnesium'), zinc: mg('zinc'), vitA: ug('vitamin-a'), vitC: mg('vitamin-c'), vitD: ug('vitamin-d'), b12: ug('vitamin-b12'), folate: ug('folates') ?? ug('vitamin-b9') };
  return Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined && v >= 0)) as Nutrients;
}

/** Nutrients for `grams` of something given per 100 g. */
export function scale(per100: Nutrients, grams: number): Nutrients {
  const k = (Number(grams) || 0) / 100;
  return Object.fromEntries(Object.entries(per100).filter(([, v]) => v !== undefined).map(([key, v]) => [key, key === 'kcal' ? Math.round((v as number) * k) : Math.round((v as number) * k * 100) / 100])) as Nutrients;
}
