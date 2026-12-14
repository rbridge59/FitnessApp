import { describe, expect, it } from 'vitest';
import { additivesInText, assess, fromOff } from '../scan/processing';

describe('processed food scoring', () => {
  it('rates porridge oats as great', () => {
    const v = assess({ name: 'Oats', nova: 1, additives: [], ingredients: 'Wholegrain oats', per100: { kcal: 375, fat: 8, satFat: 1.5, sugars: 1, salt: 0.01, fibre: 9, protein: 11 } });
    expect(v.band).toBe('Great');
    expect(v.flags).toHaveLength(0);
    expect(v.positives).toContain('High in fibre');
  });
  it('flags additives and ultra-processing in a fizzy sweet drink', () => {
    const v = assess({ name: 'Orange fizz', additives: ['en:e330', 'en:e110', 'en:e951', 'en:e211'], ingredients: 'Carbonated water, glucose-fructose syrup, citric acid, flavourings, sweetener (aspartame), colour (E110)', per100: { kcal: 30, sugars: 7, salt: 0.02, fat: 0, satFat: 0 } });
    expect(v.nova).toBe(4);
    expect(v.novaGuessed).toBe(true);
    expect(v.flags[0].level).toBe('high');
    expect(v.flags.map((f) => f.key)).toEqual(expect.arrayContaining(['e110', 'e951']));
    expect(v.score).toBeLessThan(40);
    expect(v.band).toBe('Avoid often');
  });
  it('uses UK traffic-light thresholds', () => {
    const v = assess({ name: 'Crisps', nova: 3, additives: [], ingredients: 'Potatoes, sunflower oil, salt', per100: { fat: 30, satFat: 2.5, sugars: 0.5, salt: 1.6 } });
    expect(Object.fromEntries(v.lights.map((l) => [l.key, l.light]))).toEqual({ fat: 'red', satFat: 'amber', sugars: 'green', salt: 'red' });
  });
  it('reads E-numbers from text and Open Food Facts records', () => {
    expect(additivesInText('Emulsifier (E471, e 322), E150d')).toEqual(['e471', 'e322', 'e150d']);
    const p = fromOff('123', { product_name: 'Bread', brands: 'Bakery, Other', nova_group: 4, additives_tags: ['en:e471'], ingredients_text: 'Flour, water', nutriments: { 'energy-kcal_100g': 250, sugars_100g: 3, fiber_100g: 3 } });
    expect(p.name).toBe('Bakery Bread');
    expect(assess(p).flags[0].key).toBe('e471');
  });
});
