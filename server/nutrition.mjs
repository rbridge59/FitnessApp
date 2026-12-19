// Food search, nutrients, saved meals and recipes.
// Search: your own past foods first, then Open Food Facts (packaged food, UK first) and USDA FoodData
// Central (plain foods like "banana" or "chicken breast"). Every result is per 100 g with macros plus
// fibre, sugars, saturated fat, salt and the main vitamins and minerals where the database has them.

/** Nutrients we track beyond calories and macros. Limits are "keep under", the rest are "aim for". */
export const NUTRIENTS = {
  fibre: { label: 'Fibre', unit: 'g', ri: { male: 30, female: 30 } },
  sugars: { label: 'Sugars', unit: 'g', max: { male: 90, female: 90 } },
  satFat: { label: 'Saturated fat', unit: 'g', max: { male: 30, female: 20 } },
  salt: { label: 'Salt', unit: 'g', max: { male: 6, female: 6 } },
  potassium: { label: 'Potassium', unit: 'mg', ri: { male: 3500, female: 3500 } },
  calcium: { label: 'Calcium', unit: 'mg', ri: { male: 700, female: 700 } },
  iron: { label: 'Iron', unit: 'mg', ri: { male: 8.7, female: 14.8 } },
  magnesium: { label: 'Magnesium', unit: 'mg', ri: { male: 300, female: 270 } },
  zinc: { label: 'Zinc', unit: 'mg', ri: { male: 9.5, female: 7 } },
  vitA: { label: 'Vitamin A', unit: 'µg', ri: { male: 700, female: 600 } },
  vitC: { label: 'Vitamin C', unit: 'mg', ri: { male: 40, female: 40 } },
  vitD: { label: 'Vitamin D', unit: 'µg', ri: { male: 10, female: 10 } },
  b12: { label: 'Vitamin B12', unit: 'µg', ri: { male: 1.5, female: 1.5 } },
  folate: { label: 'Folate', unit: 'µg', ri: { male: 200, female: 200 } },
};
const NUTRIENT_KEYS = Object.keys(NUTRIENTS);
const MACROS = ['kcal', 'protein', 'carbs', 'fat'];
export const ALL_KEYS = [...MACROS, ...NUTRIENT_KEYS];

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));

/** Open Food Facts nutriments (grams per 100 g, energy in kcal) -> our per-100 g shape. */
export function offPer100(n = {}) {
  const g = (k) => num(n[`${k}_100g`]);
  const mg = (k) => (g(k) !== undefined ? g(k) * 1000 : undefined);
  const ug = (k) => (g(k) !== undefined ? g(k) * 1e6 : undefined);
  const kcal = g('energy-kcal') ?? (g('energy') !== undefined ? g('energy') / 4.184 : undefined);
  const salt = g('salt') ?? (g('sodium') !== undefined ? g('sodium') * 2.5 : undefined);
  return clean({ kcal, protein: g('proteins'), carbs: g('carbohydrates'), fat: g('fat'), fibre: g('fiber'), sugars: g('sugars'), satFat: g('saturated-fat'), salt,
    potassium: mg('potassium'), calcium: mg('calcium'), iron: mg('iron'), magnesium: mg('magnesium'), zinc: mg('zinc'), vitA: ug('vitamin-a'), vitC: mg('vitamin-c'), vitD: ug('vitamin-d'), b12: ug('vitamin-b12'), folate: ug('folates') ?? ug('vitamin-b9') });
}

/** USDA nutrient numbers -> our keys (values are per 100 g in the unit USDA gives, which matches ours). */
const USDA = { 208: 'kcal', 203: 'protein', 205: 'carbs', 204: 'fat', 291: 'fibre', 269: 'sugars', 606: 'satFat', 307: 'sodium', 306: 'potassium', 301: 'calcium', 303: 'iron', 304: 'magnesium', 309: 'zinc', 320: 'vitA', 401: 'vitC', 328: 'vitD', 418: 'b12', 435: 'folate', 957: 'kcalAtwater', 958: 'kcalAtwater2' };
export function usdaPer100(foodNutrients = []) {
  const v = {};
  for (const n of foodNutrients) {
    const k = USDA[Number(n.nutrientNumber ?? n.nutrient?.number)];
    const val = num(n.value ?? n.amount);
    if (k && val !== undefined && v[k] === undefined) v[k] = val;
  }
  return clean({ ...v, kcal: v.kcal ?? v.kcalAtwater ?? v.kcalAtwater2, salt: v.sodium !== undefined ? (v.sodium / 1000) * 2.5 : undefined, sodium: undefined, kcalAtwater: undefined, kcalAtwater2: undefined });
}

function clean(o) {
  const out = {};
  for (const k of ALL_KEYS) if (o[k] !== undefined && Number.isFinite(o[k]) && o[k] >= 0) out[k] = r2(o[k]);
  return out;
}

/** Nutrition for `grams` of a food given per 100 g. */
export function scale(per100, grams) {
  const k = (Number(grams) || 0) / 100, out = {};
  for (const key of ALL_KEYS) if (per100?.[key] !== undefined) out[key] = key === 'kcal' ? Math.round(per100[key] * k) : r2(per100[key] * k);
  return out;
}

/** A food log entry's nutrients as one flat object (old entries only have kcal and macros). */
export const entryNutrients = (e) => Object.fromEntries(ALL_KEYS.filter((k) => num(e[k] ?? e.micros?.[k]) !== undefined).map((k) => [k, Number(e[k] ?? e.micros[k])]));

/** Sum of a list of entries, and how many entries carried each nutrient (so "no data" isn't shown as zero). */
export function totals(entries) {
  const sum = {}, known = {};
  for (const e of entries) for (const [k, v] of Object.entries(entryNutrients(e))) { sum[k] = (sum[k] ?? 0) + v; known[k] = (known[k] ?? 0) + 1; }
  for (const k of Object.keys(sum)) sum[k] = k === 'kcal' ? Math.round(sum[k]) : r1(sum[k]);
  return { sum, known, count: entries.length };
}

/** Today's nutrients against UK reference intakes. */
export function nutrientReport(entries, sex = 'male') {
  const { sum, known, count } = totals(entries);
  const s = sex === 'female' ? 'female' : 'male';
  return NUTRIENT_KEYS.map((k) => {
    const n = NUTRIENTS[k], target = n.ri?.[s] ?? n.max?.[s];
    const v = sum[k];
    return { key: k, label: n.label, unit: n.unit, value: v ?? null, target, kind: n.max ? 'max' : 'aim', pct: v !== undefined ? Math.round((100 * v) / target) : null, coverage: count ? Math.round((100 * (known[k] ?? 0)) / count) : 0 };
  });
}

// ---------- Search ----------
const words = (s) => String(s ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const matchScore = (name, q) => { const n = words(name), w = words(q); return w.filter((x) => n.some((y) => y.startsWith(x))).length / Math.max(1, w.length); };

/** Your own foods: distinct names from your log that match, newest first, with the portion you had. */
export function searchMine(log, q, limit = 8) {
  const seen = new Set(), out = [];
  for (const e of log) {
    const key = e.name?.toLowerCase();
    if (!key || seen.has(key) || matchScore(e.name, q) < 1) continue;
    seen.add(key);
    const per100 = e.grams > 0 ? Object.fromEntries(Object.entries(entryNutrients(e)).map(([k, v]) => [k, r2((v * 100) / e.grams)])) : undefined;
    out.push({ id: `mine:${key}`, source: 'mine', name: e.name, per100, serving: e.grams > 0 ? { g: e.grams, label: `${e.grams} g (your usual)` } : undefined, portion: entryNutrients(e), barcode: e.barcode });
    if (out.length >= limit) break;
  }
  return out;
}

export async function searchOff(fetchImpl, q, limit = 12) {
  const fields = 'code,product_name,brands,nutriments,serving_quantity,serving_size,countries_tags,image_front_small_url';
  const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=40&fields=${fields}`;
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'PulseFitness/1.0 (self-hosted)' }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`Open Food Facts ${res.status}`);
  const j = await res.json();
  return (j.products ?? [])
    .map((p) => ({ p, per100: offPer100(p.nutriments) }))
    .filter(({ p, per100 }) => p.product_name && per100.kcal !== undefined)
    // UK products first, then the best name match.
    .sort((a, b) => Number(b.p.countries_tags?.includes('en:united-kingdom') ?? false) - Number(a.p.countries_tags?.includes('en:united-kingdom') ?? false) || matchScore(b.p.product_name, q) - matchScore(a.p.product_name, q))
    .slice(0, limit)
    .map(({ p, per100 }) => ({ id: `off:${p.code}`, source: 'off', name: p.product_name, brand: p.brands?.split(',')[0]?.trim() || undefined, barcode: p.code, per100,
      serving: Number(p.serving_quantity) > 0 ? { g: Number(p.serving_quantity), label: p.serving_size || `${p.serving_quantity} g` } : undefined, image: p.image_front_small_url }));
}

export async function searchUsda(fetchImpl, q, apiKey = 'DEMO_KEY', limit = 10) {
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(q)}&dataType=${encodeURIComponent('Foundation,SR Legacy')}&pageSize=${limit * 2}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`USDA ${res.status}`);
  const j = await res.json();
  return (j.foods ?? []).map((f) => ({ id: `usda:${f.fdcId}`, source: 'usda', name: tidyUsda(f.description), per100: usdaPer100(f.foodNutrients) }))
    .filter((f) => f.per100.kcal !== undefined)
    .sort((a, b) => matchScore(b.name, q) - matchScore(a.name, q)).slice(0, limit);
}
/** "Bananas, raw" -> "Bananas, raw" (kept) but shouting and codes removed. */
const tidyUsda = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/^(.)(.*)$/, (_, a, b) => a.toUpperCase() + b.toLowerCase());

/** Everything for one query, each source failing on its own without spoiling the rest. */
export async function searchFoods({ fetchImpl, q, log = [], meals = [], usdaKey }) {
  const query = String(q ?? '').trim().slice(0, 80);
  if (query.length < 2) return { results: [], errors: [] };
  const errors = [];
  const safe = (p, name) => p.catch((e) => { errors.push(`${name}: ${e.message}`); return []; });
  const savedHits = meals.filter((m) => matchScore(m.name, query) >= 1).slice(0, 5).map((m) => ({ id: `meal:${m.id}`, source: m.kind === 'recipe' ? 'recipe' : 'meal', name: m.name, mealId: m.id, portion: mealPortion(m, 1) }));
  const [off, usda] = await Promise.all([safe(searchOff(fetchImpl, query), 'Open Food Facts'), safe(searchUsda(fetchImpl, query, usdaKey), 'USDA')]);
  return { results: [...savedHits, ...searchMine(log, query), ...usda.slice(0, 6), ...off, ...usda.slice(6)], errors };
}

// ---------- Saved meals and recipes ----------
const str = (v, n) => String(v ?? '').trim().slice(0, n);
export function cleanItem(i) {
  const n = entryNutrients(i);
  return { name: str(i.name, 80) || 'Food', ...(Number(i.grams) > 0 ? { grams: r1(Number(i.grams)) } : {}), ...n, ...(i.barcode ? { barcode: str(i.barcode, 20) } : {}) };
}
export function cleanMeal(b, id, now = new Date().toISOString()) {
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 60).map(cleanItem).filter((i) => i.kcal !== undefined);
  if (!items.length) throw Object.assign(new Error('Add at least one food with calories'), { status: 400 });
  return { id, kind: b.kind === 'recipe' ? 'recipe' : 'meal', name: str(b.name, 80) || 'My meal', servings: b.kind === 'recipe' ? Math.min(50, Math.max(1, Number(b.servings) || 1)) : 1,
    items, ...(b.note ? { note: str(b.note, 1000) } : {}), ...(b.url ? { url: str(b.url, 500) } : {}), created: b.created ?? now, updated: now, uses: Number(b.uses) || 0 };
}
/** Nutrients for `servings` of a meal or recipe. */
export function mealPortion(m, servings = 1) {
  const { sum } = totals(m.items);
  const k = servings / (m.servings || 1), out = {};
  for (const [key, v] of Object.entries(sum)) out[key] = key === 'kcal' ? Math.round(v * k) : r1(v * k);
  return out;
}
/** Food log entries for logging a meal (one per item) or a recipe (one entry for the portion). */
export function mealEntries(m, { servings = 1, time, meal }) {
  const at = Date.parse(time) || Date.now();
  if (m.kind === 'recipe') {
    const s = Math.max(0.25, Number(servings) || 1);
    return [{ time: new Date(at).toISOString(), name: `${m.name}${s !== 1 ? ` (${s} servings)` : ''}`, source: 'recipe', mealId: m.id, servings: s, meal, ...mealPortion(m, s) }];
  }
  const k = Math.max(0.25, Number(servings) || 1);
  return m.items.map((it, i) => {
    const n = {};
    for (const [key, v] of Object.entries(entryNutrients(it))) n[key] = key === 'kcal' ? Math.round(v * k) : r1(v * k);
    return { time: new Date(at + i).toISOString(), name: it.name, source: 'meal', mealId: m.id, meal, ...(it.grams ? { grams: r1(it.grams * k) } : {}), ...(it.barcode ? { barcode: it.barcode } : {}), ...n };
  });
}

// ---------- Recipe import from a web page (schema.org Recipe in JSON-LD) ----------
function* walk(node) {
  if (Array.isArray(node)) { for (const n of node) yield* walk(n); return; }
  if (!node || typeof node !== 'object') return;
  yield node;
  if (node['@graph']) yield* walk(node['@graph']);
}
const isRecipe = (n) => [].concat(n['@type'] ?? []).some((t) => String(t).toLowerCase() === 'recipe');
const firstNum = (s) => { const m = String(s ?? '').replace(',', '.').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : undefined; };

/** Find the recipe on a page: name, servings, ingredient lines and (if the page gives it) nutrition per serving. */
export function parseRecipeHtml(html) {
  const blocks = [...String(html).matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  for (const b of blocks) {
    let data; try { data = JSON.parse(b.trim()); } catch { continue; }
    for (const n of walk(data)) {
      if (!isRecipe(n)) continue;
      const nut = n.nutrition ?? {};
      const kcal = firstNum(nut.calories);
      const perServing = kcal !== undefined ? clean({ kcal, protein: firstNum(nut.proteinContent), carbs: firstNum(nut.carbohydrateContent), fat: firstNum(nut.fatContent), fibre: firstNum(nut.fiberContent), sugars: firstNum(nut.sugarContent), satFat: firstNum(nut.saturatedFatContent), salt: nut.sodiumContent ? (firstNum(nut.sodiumContent) / (/mg/i.test(nut.sodiumContent) ? 1000 : 1)) * 2.5 : undefined }) : null;
      const yieldRaw = [].concat(n.recipeYield ?? [])[0];
      return { name: String(n.name ?? 'Recipe').trim().slice(0, 80), servings: Math.min(50, Math.max(1, Math.round(firstNum(yieldRaw) ?? 1))), ingredients: [].concat(n.recipeIngredient ?? []).map((x) => String(x).trim()).filter(Boolean).slice(0, 60), perServing };
    }
  }
  return null;
}
/** Turn a parsed page into a recipe. With nutrition on the page it is exact; otherwise the caller estimates the ingredients. */
export function recipeFromPage(parsed, url) {
  if (!parsed?.perServing) return null;
  const total = Object.fromEntries(Object.entries(parsed.perServing).map(([k, v]) => [k, k === 'kcal' ? Math.round(v * parsed.servings) : r1(v * parsed.servings)]));
  return { kind: 'recipe', name: parsed.name, servings: parsed.servings, url, note: parsed.ingredients.join('\n'), items: [{ name: `${parsed.name} (whole recipe)`, ...total }] };
}
