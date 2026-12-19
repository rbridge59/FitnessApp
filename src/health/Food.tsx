// Food log: scan a barcode with the phone camera (Open Food Facts), photograph a meal (AI estimate),
// or type it in. Totals are shown against a daily calorie target.
import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { api, postOrQueue, type FoodEntry, type Nutrients } from '../api';
import { SearchAdd, MealsPanel, NutrientsPanel } from '../food/FoodExtras';
import { offPer100, scale } from '../food/nutrients';
import { featureOn, useFeatures } from '../features';

const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'] as const;
const mealFor = (d: Date) => { const h = d.getHours(); return h < 11 ? 'Breakfast' : h < 15 ? 'Lunch' : h >= 17 && h < 22 ? 'Dinner' : 'Snacks'; };
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const r0 = (v?: number) => Math.round(v ?? 0);

interface Product { code: string; name: string; per100: { kcal: number; protein: number; carbs: number; fat: number }; full: Nutrients; servingG?: number; image?: string }

/** Look a barcode up on Open Food Facts (free, open database). */
export async function lookupBarcode(code: string): Promise<Product | null> {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,brands,nutriments,serving_quantity,image_front_small_url`);
  if (!res.ok) return null;
  const j = await res.json();
  if (j.status !== 1 || !j.product) return null;
  const n = j.product.nutriments ?? {};
  const kcal = n['energy-kcal_100g'] ?? (n.energy_100g ? n.energy_100g / 4.184 : undefined);
  if (kcal === undefined) return null;
  return {
    code, name: [j.product.brands?.split(',')[0], j.product.product_name].filter(Boolean).join(' ') || `Product ${code}`,
    per100: { kcal, protein: n.proteins_100g ?? 0, carbs: n.carbohydrates_100g ?? 0, fat: n.fat_100g ?? 0 }, full: offPer100(n),
    servingG: Number(j.product.serving_quantity) || undefined, image: j.product.image_front_small_url,
  };
}

/** Shrink a photo before upload (phones take 12 MP pictures). */
export async function shrink(file: File, max = 1280): Promise<string> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82).split(',')[1];
}

const ymdLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function FoodView({ target: given }: { target?: number }) {
  useFeatures();
  const [version, setVersion] = useState(0);
  const [saveFrom, setSaveFrom] = useState<{ name: string; items: FoodEntry[] } | null>(null);
  const [day, setDay] = useState(new Date());
  const [fetched, setFetched] = useState<number | undefined>();
  useEffect(() => { if (given === undefined) api<{ calorieTarget?: number }>('/api/insights').then((r) => setFetched(r.calorieTarget), () => {}); }, [given]);
  const target = given ?? fetched;
  const [entries, setEntries] = useState<FoodEntry[]>([]);
  const [mode, setMode] = useState<'' | 'scan' | 'photo' | 'manual' | 'search' | 'meals'>('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => api<{ entries: FoodEntry[] }>('/api/log/food?days=60').then((r) => setEntries(r.entries), (e) => setMsg(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const add = async (e: Omit<FoodEntry, 'time'> & { time?: string }) => {
    const when = new Date(day); if (sameDay(day, new Date())) when.setTime(Date.now()); else when.setHours(12, 0, 0, 0);
    const entry: FoodEntry = { time: e.time ?? when.toISOString(), meal: e.meal ?? mealFor(when), ...e } as FoodEntry;
    const r = await postOrQueue('/api/log/food', entry);
    setEntries((l) => [entry, ...l]); setVersion((v) => v + 1);
    setMsg(r === 'queued' ? `Added ${entry.name} on this device; it will sync when the server is back.` : `Added ${entry.name}.`);
  };
  const remove = async (e: FoodEntry) => { await api(`/api/log/food?time=${encodeURIComponent(e.time)}`, { method: 'DELETE' }); setEntries((l) => l.filter((x) => x.time !== e.time)); setVersion((v) => v + 1); };
  const logMeal = async (id: string, servings: number) => {
    const when = new Date(day); if (sameDay(day, new Date())) when.setTime(Date.now()); else when.setHours(12, 0, 0, 0);
    try { await api(`/api/food/meals/${id}/log`, { method: 'POST', body: { servings, time: when.toISOString(), meal: mealFor(when) } }); setMsg('Added.'); setMode(''); void load(); setVersion((v) => v + 1); } catch (x) { setMsg((x as Error).message); }
  };

  const todays = entries.filter((e) => sameDay(new Date(e.time), day));
  const tot = todays.reduce((a, e) => ({ kcal: a.kcal + e.kcal, protein: a.protein + (e.protein ?? 0), carbs: a.carbs + (e.carbs ?? 0), fat: a.fat + (e.fat ?? 0) }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  const recent = [...new Map(entries.map((e) => [e.name, e])).values()].slice(0, 12);
  const shift = (d: number) => { const n = new Date(day); n.setDate(n.getDate() + d); if (n <= new Date()) setDay(n); };

  return (
    <div className="food">
      <div className="panel">
        <div className="detail-head">
          <div className="row"><button className="secondary" onClick={() => shift(-1)}>‹</button><h3>{sameDay(day, new Date()) ? 'Today' : day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}</h3><button className="secondary" onClick={() => shift(1)} disabled={sameDay(day, new Date())}>›</button></div>
        </div>
        <div className="food-total">
          <div className="kcal-bar"><div style={{ width: `${Math.min(100, target ? (tot.kcal / target) * 100 : 0)}%`, background: target && tot.kcal > target ? '#ffb020' : '#3ddc84' }} /></div>
          <p><b>{r0(tot.kcal)}</b>{target ? ` of ${target.toLocaleString('en-GB')}` : ''} kcal{target ? ` · ${Math.max(0, target - r0(tot.kcal))} left` : ''}</p>
          <p className="muted">Protein {r0(tot.protein)} g · Carbs {r0(tot.carbs)} g · Fat {r0(tot.fat)} g</p>
        </div>
        <div className="food-actions">
          <button className="primary" onClick={() => setMode(mode === 'search' ? '' : 'search')}>🔎 Search</button>
          <button className="primary" onClick={() => setMode(mode === 'scan' ? '' : 'scan')}>📷 Scan barcode</button>
          <button className="primary" onClick={() => setMode(mode === 'photo' ? '' : 'photo')}>🍽️ Photo of meal</button>
          <button className="secondary" onClick={() => setMode(mode === 'manual' ? '' : 'manual')}>✏️ Type it in</button>
          {featureOn('recipes') && <button className="secondary" onClick={() => { setSaveFrom(null); setMode(mode === 'meals' ? '' : 'meals'); }}>🍲 Meals and recipes</button>}
        </div>
        {mode === 'search' && <SearchAdd onAdd={(e) => { void add(e); setMode(''); }} onLogMeal={logMeal} />}
        {mode === 'meals' && <MealsPanel key={saveFrom?.name ?? 'list'} saveFrom={saveFrom} onLogged={(m) => { setMsg(m); setMode(''); void load(); setVersion((v) => v + 1); }} />}
        {mode === 'scan' && <BarcodeAdd onAdd={(e) => { add(e); setMode(''); }} />}
        {mode === 'photo' && <PhotoAdd onAdd={add} onDone={() => setMode('')} />}
        {mode === 'manual' && <ManualAdd onAdd={(e) => { add(e); setMode(''); }} />}
        {msg && <p className="muted small">{msg}</p>}
      </div>

      {MEALS.map((m) => {
        const list = todays.filter((e) => (e.meal ?? mealFor(new Date(e.time))) === m);
        if (!list.length) return null;
        return (
          <div key={m} className="panel">
            <h4>{m} <span className="muted">· {r0(list.reduce((a, e) => a + e.kcal, 0))} kcal</span>
              {featureOn('recipes') && list.length > 1 && <button className="link small" onClick={() => { setSaveFrom({ name: `My usual ${m.toLowerCase()}`, items: list }); setMode('meals'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Save as a meal</button>}</h4>
            <table className="steps food-table"><tbody>{list.map((e) => (
              <tr key={e.time}><td>{e.name}{e.grams ? <span className="muted"> · {e.grams} g</span> : null}{e.source === 'photo' ? <span className="muted"> · estimate</span> : null}</td><td>{r0(e.kcal)} kcal</td><td className="muted">P {r0(e.protein)} · C {r0(e.carbs)} · F {r0(e.fat)}</td><td><button className="secondary" onClick={() => remove(e)}>✕</button></td></tr>
            ))}</tbody></table>
          </div>
        );
      })}

      <NutrientsPanel day={ymdLocal(day)} version={version} />

      {recent.length > 0 && (
        <div className="panel">
          <h4>Add again</h4>
          <div className="chips">{recent.map((e) => <button key={e.name} className="secondary" onClick={() => { const { time: _t, meal: _m, ...rest } = e; void add(rest); }}>{e.name} · {r0(e.kcal)}</button>)}</div>
        </div>
      )}
      <p className="muted small">Food data from Open Food Facts and USDA FoodData Central. Meal photos are estimates; check portions.</p>
    </div>
  );
}

function BarcodeAdd({ onAdd }: { onAdd: (e: Omit<FoodEntry, 'time'>) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState('Point the camera at the barcode.');
  const [product, setProduct] = useState<Product | null>(null);
  const [grams, setGrams] = useState(100);
  const [code, setCode] = useState('');
  const controls = useRef<IScannerControls | null>(null);

  const find = useCallback(async (c: string) => {
    setStatus(`Looking up ${c}…`);
    try {
      const p = await lookupBarcode(c);
      if (!p) { setStatus(`No nutrition data found for ${c}. Try typing it in instead.`); return; }
      setProduct(p); setGrams(p.servingG ?? 100); setStatus('');
    } catch { setStatus("Couldn't reach Open Food Facts."); }
  }, []);

  useEffect(() => {
    if (product) return;
    const reader = new BrowserMultiFormatReader();
    let stopped = false;
    reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video.current!, (result) => {
      if (result && !stopped) { stopped = true; controls.current?.stop(); navigator.vibrate?.(80); void find(result.getText()); }
    }).then((c) => { controls.current = c; if (stopped) c.stop(); }, (e) => setStatus(`Camera not available: ${(e as Error).message}. Type the barcode number below.`));
    return () => { stopped = true; controls.current?.stop(); };
  }, [product, find]);

  const k = grams / 100;
  return (
    <div className="scan">
      {!product && <video ref={video} className="scan-video" playsInline muted />}
      {status && <p className="muted">{status}</p>}
      {!product && <form className="row" onSubmit={(e) => { e.preventDefault(); if (code) void find(code.trim()); }}><input inputMode="numeric" placeholder="Or type the barcode number" value={code} onChange={(e) => setCode(e.target.value)} /><button className="secondary">Look up</button></form>}
      {product && (
        <div className="product">
          {product.image && <img src={product.image} alt="" />}
          <div>
            <b>{product.name}</b>
            <p className="muted small">{r0(product.per100.kcal)} kcal per 100 g</p>
            <div className="row">
              <input type="number" value={grams} onChange={(e) => setGrams(Number(e.target.value))} style={{ width: 80 }} /> g
              {product.servingG && <button className="secondary" onClick={() => setGrams(product.servingG!)}>1 serving ({product.servingG} g)</button>}
            </div>
            <p>{r0(product.per100.kcal * k)} kcal · P {r0(product.per100.protein * k)} · C {r0(product.per100.carbs * k)} · F {r0(product.per100.fat * k)}</p>
            <button className="primary" onClick={() => onAdd({ ...scale(product.full, grams), name: product.name, kcal: product.per100.kcal * k, protein: product.per100.protein * k, carbs: product.per100.carbs * k, fat: product.per100.fat * k, grams, source: 'barcode', barcode: product.code })}>Add</button>
            <button className="secondary" onClick={() => { setProduct(null); setStatus('Point the camera at the barcode.'); }}>Scan another</button>
          </div>
        </div>
      )}
    </div>
  );
}

interface Est { name: string; portion: string; kcal: number; protein: number; carbs: number; fat: number; keep: boolean }
function PhotoAdd({ onAdd, onDone }: { onAdd: (e: Omit<FoodEntry, 'time'>) => Promise<void>; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<Est[] | null>(null);
  const [note, setNote] = useState('');
  const [hint, setHint] = useState('');
  const [preview, setPreview] = useState('');
  const pick = async (f?: File) => {
    if (!f) return;
    setBusy(true); setNote(''); setItems(null); setPreview(URL.createObjectURL(f));
    try {
      const image = await shrink(f);
      const r = await api<{ items: Omit<Est, 'keep'>[]; confidence: string; note: string }>('/api/food/photo', { method: 'POST', body: { image, mediaType: 'image/jpeg', hint } });
      setItems(r.items.map((i) => ({ ...i, keep: true }))); setNote(`${r.note} (confidence: ${r.confidence})`);
    } catch (e) { setNote((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="photo-add">
      <input placeholder="Optional detail, e.g. 'large portion, cooked in butter'" value={hint} onChange={(e) => setHint(e.target.value)} />
      <label className="button primary file-btn">{busy ? 'Estimating…' : 'Take or choose a photo'}<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e.target.files?.[0])} disabled={busy} /></label>
      {preview && <img className="meal-preview" src={preview} alt="" />}
      {note && <p className="muted small">{note}</p>}
      {items && items.length > 0 && (
        <>
          <table className="steps"><tbody>{items.map((it, i) => (
            <tr key={i}>
              <td><input type="checkbox" checked={it.keep} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, keep: e.target.checked } : x)))} /></td>
              <td>{it.name}<div className="muted small">{it.portion}</div></td>
              <td><input type="number" value={r0(it.kcal)} style={{ width: 70 }} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, kcal: Number(e.target.value) } : x)))} /> kcal</td>
              <td className="muted small">P {r0(it.protein)} · C {r0(it.carbs)} · F {r0(it.fat)}</td>
            </tr>
          ))}</tbody></table>
          <button className="primary" onClick={async () => { for (const it of items.filter((x) => x.keep)) await onAdd({ name: `${it.name} (${it.portion})`, kcal: it.kcal, protein: it.protein, carbs: it.carbs, fat: it.fat, source: 'photo' }); onDone(); }}>Add selected</button>
        </>
      )}
    </div>
  );
}

function ManualAdd({ onAdd }: { onAdd: (e: Omit<FoodEntry, 'time'>) => void }) {
  const [v, setV] = useState({ name: '', kcal: '', protein: '', carbs: '', fat: '' });
  const num = (s: string) => (s === '' ? undefined : Number(s));
  return (
    <form className="manual-add" onSubmit={(e) => { e.preventDefault(); if (v.name && v.kcal) onAdd({ name: v.name, kcal: Number(v.kcal), protein: num(v.protein), carbs: num(v.carbs), fat: num(v.fat), source: 'manual' }); }}>
      <input placeholder="What did you eat?" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <div className="row">
        <input inputMode="decimal" placeholder="kcal" value={v.kcal} onChange={(e) => setV({ ...v, kcal: e.target.value })} />
        <input inputMode="decimal" placeholder="Protein g" value={v.protein} onChange={(e) => setV({ ...v, protein: e.target.value })} />
        <input inputMode="decimal" placeholder="Carbs g" value={v.carbs} onChange={(e) => setV({ ...v, carbs: e.target.value })} />
        <input inputMode="decimal" placeholder="Fat g" value={v.fat} onChange={(e) => setV({ ...v, fat: e.target.value })} />
      </div>
      <button className="primary">Add</button>
    </form>
  );
}
