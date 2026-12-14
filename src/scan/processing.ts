// "How processed is it?" scoring. Our own rules, built from public sources: the NOVA food
// classification, EU/UK additive E-numbers, and the UK FSA front-of-pack traffic-light thresholds.
export type Level = 'high' | 'medium' | 'info';
export interface Flag { key: string; label: string; level: Level; why: string }
export interface Nutri { kcal?: number; fat?: number; satFat?: number; sugars?: number; salt?: number; fibre?: number; protein?: number; carbs?: number }
export interface ProductInfo {
  code?: string; name: string; image?: string; nova?: number; additives: string[]; // e.g. ['e471', 'e330']
  ingredients: string; per100: Nutri; categories?: string[]; servingG?: number; source?: 'barcode' | 'label';
}
export type Light = 'green' | 'amber' | 'red';
export interface Verdict {
  score: number; band: 'Great' | 'Good' | 'Limit' | 'Avoid often'; nova: number; novaGuessed: boolean;
  novaText: string; flags: Flag[]; lights: { key: string; label: string; value: number; light: Light }[]; positives: string[];
}

const NOVA_TEXT: Record<number, string> = {
  1: 'Unprocessed or minimally processed',
  2: 'Processed culinary ingredient',
  3: 'Processed food',
  4: 'Ultra-processed food',
};

// Additives worth knowing about. Levels are deliberately cautious and explained in plain words.
const ADDITIVES: Record<string, [string, Level, string]> = {
  e102: ['Tartrazine (E102)', 'high', 'Artificial colour linked to hyperactivity in some children; UK products carry a warning.'],
  e104: ['Quinoline yellow (E104)', 'high', 'Artificial colour with a hyperactivity warning in the UK.'],
  e110: ['Sunset yellow (E110)', 'high', 'Artificial colour with a hyperactivity warning in the UK.'],
  e122: ['Carmoisine (E122)', 'high', 'Artificial colour with a hyperactivity warning in the UK.'],
  e124: ['Ponceau 4R (E124)', 'high', 'Artificial colour with a hyperactivity warning in the UK.'],
  e129: ['Allura red (E129)', 'high', 'Artificial colour with a hyperactivity warning in the UK.'],
  e150d: ['Sulphite ammonia caramel (E150d)', 'medium', 'Industrial caramel colour, common in colas.'],
  e171: ['Titanium dioxide (E171)', 'high', 'Whitening agent banned in food in the EU since 2022.'],
  e249: ['Potassium nitrite (E249)', 'high', 'Curing salt; processed meats made with nitrites are linked to bowel cancer.'],
  e250: ['Sodium nitrite (E250)', 'high', 'Curing salt; processed meats made with nitrites are linked to bowel cancer.'],
  e251: ['Sodium nitrate (E251)', 'high', 'Curing salt used in processed meats.'],
  e252: ['Potassium nitrate (E252)', 'high', 'Curing salt used in processed meats.'],
  e320: ['BHA (E320)', 'high', 'Synthetic antioxidant preservative under review for safety.'],
  e321: ['BHT (E321)', 'medium', 'Synthetic antioxidant preservative.'],
  e407: ['Carrageenan (E407)', 'medium', 'Seaweed thickener; some studies suggest gut irritation.'],
  e433: ['Polysorbate 80 (E433)', 'medium', 'Emulsifier; animal studies suggest it can disturb gut bacteria.'],
  e466: ['Carboxymethyl cellulose (E466)', 'medium', 'Emulsifier/thickener; early studies suggest gut effects.'],
  e471: ['Mono- and diglycerides (E471)', 'medium', 'Very common emulsifier and a typical sign of ultra-processing.'],
  e472e: ['DATEM (E472e)', 'medium', 'Emulsifier common in industrial bread.'],
  e481: ['Sodium stearoyl lactylate (E481)', 'medium', 'Emulsifier common in industrial bread and cakes.'],
  e621: ['MSG (E621)', 'info', 'Flavour enhancer. Safe in normal amounts, but a sign of a highly formulated food.'],
  e950: ['Acesulfame K (E950)', 'medium', 'Artificial sweetener.'],
  e951: ['Aspartame (E951)', 'medium', 'Artificial sweetener; classed as "possibly carcinogenic" by IARC in 2023 (normal intakes are within safe limits).'],
  e952: ['Cyclamate (E952)', 'medium', 'Artificial sweetener.'],
  e954: ['Saccharin (E954)', 'medium', 'Artificial sweetener.'],
  e955: ['Sucralose (E955)', 'medium', 'Artificial sweetener.'],
  e960: ['Steviol glycosides (E960)', 'info', 'Sweetener from the stevia plant, heavily refined.'],
  e1442: ['Modified starch (E1442)', 'info', 'Industrially modified starch, a marker of ultra-processing.'],
};
const PHOSPHATE = /^e(338|339|340|341|343|450|451|452)/;
const STARCH = /^e14\d\d/;
const COLOUR = /^e1\d\d/;

// Ingredient words that point to ultra-processing (NOVA 4 markers).
const MARKERS: [RegExp, string, Level, string][] = [
  [/glucose[- ]fructose syrup|high[- ]fructose|corn syrup|invert sugar|isoglucose/i, 'Industrial sugar syrup', 'medium', 'Refined syrups are typical of ultra-processed foods.'],
  [/maltodextrin|dextrose/i, 'Maltodextrin or dextrose', 'info', 'Refined starch sugars used as fillers and sweeteners.'],
  [/hydrogenated/i, 'Hydrogenated fat', 'high', 'Can contain trans fats, which raise heart disease risk.'],
  [/palm (oil|fat)/i, 'Palm oil', 'info', 'High in saturated fat; often used in ultra-processed foods.'],
  [/flavouring|flavoring|natural flavou?r/i, 'Flavourings', 'info', 'Added flavourings are a common sign of ultra-processing.'],
  [/protein isolate|hydroly[sz]ed|soy protein concentrate/i, 'Protein isolate or hydrolysate', 'info', 'Industrially extracted protein, a NOVA 4 marker.'],
  [/emulsifier/i, 'Emulsifiers', 'info', 'Emulsifiers are typical of ultra-processed foods.'],
  [/sweetener/i, 'Sweeteners', 'info', 'Added sweeteners are a NOVA 4 marker.'],
  [/(rapeseed|sunflower|soya?bean|corn|cottonseed) oil/i, 'Refined seed oil', 'info', 'Fine in moderation; refined oils are common in processed foods.'],
];

/** UK FSA front-of-pack thresholds per 100 g (foods). */
const FSA: { key: keyof Nutri; label: string; low: number; high: number }[] = [
  { key: 'fat', label: 'Fat', low: 3, high: 17.5 },
  { key: 'satFat', label: 'Saturates', low: 1.5, high: 5 },
  { key: 'sugars', label: 'Sugars', low: 5, high: 22.5 },
  { key: 'salt', label: 'Salt', low: 0.3, high: 1.5 },
];

export function normaliseAdditive(tag: string) { return tag.replace(/^[a-z]{2}:/, '').toLowerCase().split('-')[0]; }

/** Find E-numbers written in an ingredients list ("E471", "e 330"). */
export function additivesInText(text: string): string[] {
  return [...new Set([...text.matchAll(/\be\s?(\d{3,4}[a-f]?)\b/gi)].map((m) => `e${m[1].toLowerCase()}`))];
}

export function assess(p: ProductInfo): Verdict {
  const adds = [...new Set([...p.additives.map(normaliseAdditive), ...additivesInText(p.ingredients)])];
  const flags: Flag[] = [];
  for (const a of adds) {
    const known = ADDITIVES[a];
    if (known) flags.push({ key: a, label: known[0], level: known[1], why: known[2] });
    else if (PHOSPHATE.test(a)) flags.push({ key: a, label: `Phosphate (${a.toUpperCase()})`, level: 'medium', why: 'Added phosphates are absorbed easily; high intakes are a concern for kidneys and heart.' });
    else if (STARCH.test(a)) flags.push({ key: a, label: `Modified starch (${a.toUpperCase()})`, level: 'info', why: 'Industrially modified starch, a marker of ultra-processing.' });
    else if (COLOUR.test(a)) flags.push({ key: a, label: `Added colour (${a.toUpperCase()})`, level: 'info', why: 'Added colouring.' });
  }
  const markerHits = MARKERS.filter(([re]) => re.test(p.ingredients));
  for (const [, label, level, why] of markerHits) if (!flags.some((f) => f.label === label)) flags.push({ key: label, label, level, why });

  // NOVA: use the database value, or estimate it.
  let nova = p.nova && p.nova >= 1 && p.nova <= 4 ? p.nova : 0;
  const novaGuessed = !nova;
  if (!nova) {
    // Rough NOVA estimate from the label: ultra-processing markers or several additives mean 4.
    const ultra = markerHits.length > 0 || flags.some((f) => f.level !== 'info');
    const count = p.ingredients ? p.ingredients.split(/,|;/).filter((x) => x.trim()).length : 0;
    nova = ultra || adds.length >= 3 ? 4 : adds.length > 0 || count > 1 ? 3 : 1;
  }

  const lights = FSA.filter((t) => p.per100[t.key] !== undefined).map((t) => {
    const v = p.per100[t.key]!;
    return { key: t.key, label: t.label, value: v, light: (v > t.high ? 'red' : v > t.low ? 'amber' : 'green') as Light };
  });

  let score = 100;
  score -= { 1: 0, 2: 5, 3: 15, 4: 35 }[nova] ?? 0;
  score -= Math.min(30, flags.reduce((s, f) => s + (f.level === 'high' ? 12 : f.level === 'medium' ? 6 : 2), 0));
  for (const l of lights) score -= l.light === 'red' ? 8 : l.light === 'amber' ? 3 : 0;
  const positives: string[] = [];
  if ((p.per100.fibre ?? 0) >= 6) { score += 5; positives.push('High in fibre'); } else if ((p.per100.fibre ?? 0) >= 3) { score += 2; positives.push('Source of fibre'); }
  if ((p.per100.protein ?? 0) >= 12) { score += 3; positives.push('Good source of protein'); }
  if (nova <= 2) positives.push('Little or no processing');
  if (!flags.some((f) => f.level !== 'info') && nova <= 3) positives.push('No additives of concern');
  score = Math.max(0, Math.min(100, Math.round(score)));
  const band = score >= 80 ? 'Great' : score >= 60 ? 'Good' : score >= 40 ? 'Limit' : 'Avoid often';
  const order = { high: 0, medium: 1, info: 2 };
  flags.sort((a, b) => order[a.level] - order[b.level]);
  return { score, band, nova, novaGuessed, novaText: NOVA_TEXT[nova], flags, lights, positives };
}

/** Product from an Open Food Facts v2 record. */
export function fromOff(code: string, prod: Record<string, unknown>): ProductInfo {
  const n = (prod.nutriments ?? {}) as Record<string, number>;
  const kcal = n['energy-kcal_100g'] ?? (n.energy_100g ? n.energy_100g / 4.184 : undefined);
  return {
    code, source: 'barcode',
    name: [String(prod.brands ?? '').split(',')[0], prod.product_name].filter(Boolean).join(' ') || `Product ${code}`,
    image: prod.image_front_small_url as string | undefined,
    nova: Number(prod.nova_group) || undefined,
    additives: (prod.additives_tags as string[] | undefined) ?? [],
    ingredients: String(prod.ingredients_text_en ?? prod.ingredients_text ?? ''),
    per100: { kcal, fat: n.fat_100g, satFat: n['saturated-fat_100g'], sugars: n.sugars_100g, salt: n.salt_100g, fibre: n.fiber_100g, protein: n.proteins_100g, carbs: n.carbohydrates_100g },
    categories: (prod.categories_tags as string[] | undefined) ?? [],
    servingG: Number(prod.serving_quantity) || undefined,
  };
}
