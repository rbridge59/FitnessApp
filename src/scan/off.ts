// Open Food Facts lookups (free, open database; no key needed).
import { assess, fromOff, type ProductInfo, type Verdict } from './processing';

const FIELDS = 'code,product_name,brands,nova_group,additives_tags,ingredients_text,ingredients_text_en,nutriments,image_front_small_url,categories_tags,serving_quantity';

export async function lookup(code: string): Promise<ProductInfo | null> {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`);
  if (!res.ok) return null;
  const j = await res.json();
  return j.status === 1 && j.product ? fromOff(code, j.product) : null;
}

/** Less-processed products from the same (most specific) category, sold in the UK, best first. */
export async function alternatives(p: ProductInfo, mine: Verdict, n = 4): Promise<{ p: ProductInfo; v: Verdict }[]> {
  const cats = (p.categories ?? []).filter((c) => c.startsWith('en:'));
  for (const cat of cats.slice(-2).reverse()) {
    const url = `https://world.openfoodfacts.org/api/v2/search?categories_tags=${encodeURIComponent(cat)}&countries_tags=en:united-kingdom&nova_groups=1,2,3&fields=${FIELDS}&page_size=40&sort_by=unique_scans_n`;
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const j = await res.json();
      const list = ((j.products ?? []) as Record<string, unknown>[])
        .filter((x) => x.code && x.code !== p.code && x.product_name)
        .map((x) => { const q = fromOff(String(x.code), x); return { p: q, v: assess(q) }; })
        .filter((x) => x.v.score > mine.score + 5)
        .sort((a, b) => b.v.score - a.v.score);
      if (list.length) return list.slice(0, n);
    } catch { /* try the broader category */ }
  }
  return [];
}
