// Other languages (Settings › Language). The app is written in English; when another language is chosen,
// the words on screen are translated by the server (Claude, once per phrase) and cached there for everyone,
// so each phrase is only ever translated once. Numbers, your own entries and names are left alone.
import { getAppKey } from './strava';

const LANG_KEY = 'lang';
export const currentLang = () => localStorage.getItem(LANG_KEY) || 'en';
export function setLang(lang: string) { if (lang === 'en') localStorage.removeItem(LANG_KEY); else localStorage.setItem(LANG_KEY, lang); location.reload(); }

const dict = new Map<string, string>();
const original = new WeakMap<Node, string>();
const originalAttr = new WeakMap<Element, Record<string, string>>();
const pending = new Set<string>();
const ATTRS = ['placeholder', 'title', 'aria-label'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT']);
let timer: ReturnType<typeof setTimeout> | undefined;
let lang = 'en';

/** Worth translating: has letters, isn't a number/unit/time, and isn't huge. */
export const translatable = (s: string) => { const t = s.trim(); return t.length > 1 && t.length <= 400 && /\p{L}{2,}/u.test(t) && !/^[\d\s.,:;%/+\-–×·()]*(kcal|km|kg|g|ml|mg|bpm|ms|h|min|W|°C|%)?[\d\s.,:;%/+\-–×·()]*$/u.test(t); };

const skipped = (el: Element | null): boolean => { for (let e = el; e; e = e.parentElement) { if (SKIP.has(e.tagName) || e.getAttribute('translate') === 'no' || e.classList.contains('notranslate') || (e as HTMLElement).isContentEditable) return true; } return false; };

function translateText(node: Text) {
  const cur = node.nodeValue ?? '';
  const known = original.get(node);
  // React changed the text since we translated it: start from the new English.
  const src = known !== undefined && dict.get(known.trim()) === cur.trim() ? known : cur;
  if (!translatable(src) || skipped(node.parentElement)) return;
  original.set(node, src);
  const key = src.trim(), t = dict.get(key);
  if (t === undefined) { pending.add(key); schedule(); return; }
  const out = src.replace(key, t);
  if (out !== cur) node.nodeValue = out;
}
function translateAttrs(el: Element) {
  if (skipped(el)) return;
  const orig = originalAttr.get(el) ?? {};
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (!v) continue;
    const src = orig[a] !== undefined && dict.get(orig[a]) === v ? orig[a] : v;
    if (!translatable(src)) continue;
    orig[a] = src;
    const t = dict.get(src.trim());
    if (t === undefined) { pending.add(src.trim()); schedule(); } else if (t !== v) el.setAttribute(a, t);
  }
  originalAttr.set(el, orig);
}
function walk(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) { translateText(root as Text); return; }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  translateAttrs(root as Element);
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = it.nextNode(); n; n = it.nextNode()) { if (n.nodeType === Node.TEXT_NODE) translateText(n as Text); else translateAttrs(n as Element); }
}

async function call(path: string, body?: unknown) {
  const res = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'X-App-Key': getAppKey(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const batch = [...pending].slice(0, 200);
    batch.forEach((s) => pending.delete(s));
    if (!batch.length) return;
    try {
      const r = await call('/api/translate', { lang, strings: batch });
      for (const [k, v] of Object.entries(r.translations as Record<string, string>)) dict.set(k, v);
      // Strings the server couldn't translate (no AI key) stay English; don't ask again this visit.
      for (const s of batch) if (!dict.has(s)) dict.set(s, s);
      localStorage.setItem(`i18n.${lang}`, JSON.stringify(Object.fromEntries(dict)));
      walk(document.body);
    } catch { for (const s of batch) dict.set(s, s); }
    if (pending.size) schedule();
  }, 600);
}

/** Called once at start-up. Does nothing for English. */
export async function startTranslation() {
  lang = currentLang();
  if (lang === 'en' || typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  if (['ar', 'ur'].includes(lang)) document.documentElement.dir = 'rtl';
  try { for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(`i18n.${lang}`) ?? '{}'))) dict.set(k, v as string); } catch { /* none cached */ }
  try { const r = await call(`/api/translate/all?lang=${lang}`); for (const [k, v] of Object.entries(r.translations as Record<string, string>)) dict.set(k, v); } catch { /* offline or feature off */ }
  walk(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') translateText(m.target as Text);
      else if (m.type === 'attributes') translateAttrs(m.target as Element);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
