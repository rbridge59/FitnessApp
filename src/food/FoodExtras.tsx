// Food search, saved meals and recipes, and the day's vitamins and minerals (Food page).
import { useEffect, useState } from 'react';
import { api, type FoodEntry, type Nutrients } from '../api';
import { scale } from './nutrients';
import { featureOn } from '../features';

const r0 = (v?: number) => Math.round(v ?? 0);

interface Result { id: string; source: 'mine' | 'off' | 'usda' | 'meal' | 'recipe'; name: string; brand?: string; barcode?: string; per100?: Nutrients; serving?: { g: number; label: string }; portion?: Nutrients; mealId?: string; image?: string }
const SOURCE: Record<Result['source'], string> = { mine: 'yours', off: 'Open Food Facts', usda: 'USDA', meal: 'saved meal', recipe: 'recipe' };

/** Search by name and add with a gram amount. Saved meals and recipes show first. */
export function SearchAdd({ onAdd, onLogMeal, onPick }: { onAdd?: (e: Omit<FoodEntry, 'time'>) => void; onLogMeal?: (id: string, servings: number) => void; onPick?: (item: Nutrients & { name: string; grams?: number }) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Result[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<Result | null>(null);
  const [grams, setGrams] = useState(100);
  const [servings, setServings] = useState(1);
  const search = async () => {
    if (q.trim().length < 2) return;
    setBusy(true); setPick(null);
    try { const r = await api<{ results: Result[]; errors: string[] }>(`/api/food/search?q=${encodeURIComponent(q.trim())}`); setResults(r.results); setErrors(r.errors); }
    catch (e) { setErrors([(e as Error).message]); setResults([]); }
    setBusy(false);
  };
  const choose = (r: Result) => { setPick(r); setGrams(r.serving?.g ?? 100); setServings(1); };
  const n = pick?.per100 ? scale(pick.per100, grams) : pick?.portion ?? {};
  return (
    <div className="food-search">
      <form className="row" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <input autoFocus placeholder="Search foods, e.g. banana, Warburtons crumpet, porridge" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1 }} />
        <button className="primary" disabled={busy}>{busy ? 'Searching…' : 'Search'}</button>
      </form>
      {errors.length > 0 && <p className="muted small">Some sources didn’t answer: {errors.join('; ')}</p>}
      {results && !results.length && !busy && <p className="muted">Nothing found. Try fewer words, or type it in.</p>}
      {!pick && results && <ul className="search-results">{results.map((r) => (
        <li key={r.id}><button className="link" onClick={() => choose(r)}>
          {r.image && <img src={r.image} alt="" />}<span><b>{r.name}</b>{r.brand && <span className="muted"> · {r.brand}</span>}
            <span className="muted small"> · {r.per100 ? `${r0(r.per100.kcal)} kcal/100 g` : `${r0(r.portion?.kcal)} kcal`} · {SOURCE[r.source]}</span></span></button></li>
      ))}</ul>}
      {pick && (
        <div className="product">
          <div>
            <b>{pick.name}</b>{pick.brand && <span className="muted"> · {pick.brand}</span>}
            {pick.mealId ? <div className="row">Servings <input type="number" min={0.25} step={0.25} value={servings} onChange={(e) => setServings(Number(e.target.value))} style={{ width: 70 }} /></div>
              : pick.per100 ? <div className="row"><input type="number" value={grams} onChange={(e) => setGrams(Number(e.target.value))} style={{ width: 80 }} /> g
                {pick.serving && <button className="secondary" onClick={() => setGrams(pick.serving!.g)}>{pick.serving.label}</button>}</div> : null}
            <p>{r0((n.kcal ?? 0) * (pick.mealId ? servings : 1))} kcal · P {r0((n.protein ?? 0) * (pick.mealId ? servings : 1))} · C {r0((n.carbs ?? 0) * (pick.mealId ? servings : 1))} · F {r0((n.fat ?? 0) * (pick.mealId ? servings : 1))}
              {n.fibre !== undefined && <span className="muted"> · fibre {Math.round(n.fibre * 10) / 10} g</span>}{n.salt !== undefined && <span className="muted"> · salt {Math.round(n.salt * 100) / 100} g</span>}</p>
            {pick.mealId
              ? <button className="primary" onClick={() => onLogMeal?.(pick.mealId!, servings)}>Add</button>
              : <button className="primary" onClick={() => { const item = { name: pick.brand ? `${pick.brand} ${pick.name}` : pick.name, ...n, kcal: n.kcal ?? 0, ...(pick.per100 ? { grams } : {}) }; if (onPick) onPick(item); else onAdd?.({ ...item, source: 'search', barcode: pick.barcode }); }}>{onPick ? 'Add to recipe' : 'Add'}</button>}
            <button className="secondary" onClick={() => setPick(null)}>Back to results</button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface Meal { id: string; kind: 'meal' | 'recipe'; name: string; servings: number; items: (Nutrients & { name: string; grams?: number })[]; note?: string; url?: string; uses?: number; portion: Nutrients }

/** Saved meals ("my usual breakfast") and recipes (portion of a batch), one tap to log. */
export function MealsPanel({ onLogged, saveFrom }: { onLogged: (msg: string) => void; saveFrom?: { name: string; items: FoodEntry[] } | null }) {
  const [meals, setMeals] = useState<Meal[] | null>(null);
  const [edit, setEdit] = useState<Partial<Meal> | null>(saveFrom ? { kind: 'meal', name: saveFrom.name, servings: 1, items: saveFrom.items.map(({ time: _t, source: _s, meal: _m, mealId: _i, ...rest }) => rest) } : null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = () => api<{ meals: Meal[] }>('/api/food/meals').then((r) => setMeals(r.meals), (e) => setErr(e.message));
  useEffect(() => { void load(); }, []);
  const log = async (m: Meal, servings = 1) => { try { await api(`/api/food/meals/${m.id}/log`, { method: 'POST', body: { servings } }); onLogged(`Added ${m.name}.`); } catch (e) { setErr((e as Error).message); } };
  const importUrl = async () => {
    setBusy(true); setErr('');
    try { const r = await api<{ recipe: Partial<Meal>; from: string; message?: string }>('/api/food/recipe-import', { method: 'POST', body: { url } }); setEdit(r.recipe); if (r.message) setErr(r.message); else if (r.from === 'ai') setErr('Nutrition estimated by AI from the ingredients: check the amounts.'); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  if (edit) return <MealEditor meal={edit} onDone={() => { setEdit(null); void load(); }} />;
  return (
    <div className="meals">
      {!meals ? <p className="muted">Loading…</p> : !meals.length ? <p className="muted">No saved meals yet. Save one from a day’s log (“Save as a meal” under each meal), build one, or import a recipe from a web page.</p> : (
        <table className="steps"><tbody>{meals.map((m) => (
          <tr key={m.id}><td>{m.kind === 'recipe' ? '🍲' : '🍽️'} <b>{m.name}</b><div className="muted small">{m.kind === 'recipe' ? `per serving (makes ${m.servings})` : `${m.items.length} items`}</div></td>
            <td>{r0(m.portion.kcal)} kcal<div className="muted small">P {r0(m.portion.protein)} · C {r0(m.portion.carbs)} · F {r0(m.portion.fat)}</div></td>
            <td className="row"><button className="primary" onClick={() => log(m)}>Add</button>{m.kind === 'recipe' && <button className="secondary" onClick={() => { const s = Number(prompt('How many servings?', '1')); if (s > 0) void log(m, s); }}>…</button>}<button className="secondary" onClick={() => setEdit(m)}>Edit</button></td></tr>
        ))}</tbody></table>
      )}
      <div className="row wrap">
        <button className="secondary" onClick={() => setEdit({ kind: 'meal', name: '', servings: 1, items: [] })}>+ New meal</button>
        <button className="secondary" onClick={() => setEdit({ kind: 'recipe', name: '', servings: 4, items: [] })}>+ New recipe</button>
        <input placeholder="Recipe web address (BBC Good Food, Mealie, Tandoor…)" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
        <button className="secondary" disabled={!url || busy} onClick={importUrl}>{busy ? 'Reading…' : 'Import'}</button>
      </div>
      {err && <p className="muted small">{err}</p>}
    </div>
  );
}

function MealEditor({ meal, onDone }: { meal: Partial<Meal>; onDone: () => void }) {
  const [m, setM] = useState<Partial<Meal>>(meal);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);
  const items = m.items ?? [];
  const tot = items.reduce((a, i) => ({ kcal: a.kcal + (i.kcal ?? 0), protein: a.protein + (i.protein ?? 0), carbs: a.carbs + (i.carbs ?? 0), fat: a.fat + (i.fat ?? 0) }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  const per = m.kind === 'recipe' ? Math.max(1, m.servings ?? 1) : 1;
  const save = async () => { try { await api(m.id ? `/api/food/meals/${m.id}` : '/api/food/meals', { method: m.id ? 'PUT' : 'POST', body: m }); onDone(); } catch (e) { setErr((e as Error).message); } };
  return (
    <div className="meal-editor">
      <div className="row wrap">
        <input placeholder={m.kind === 'recipe' ? 'Recipe name' : 'Meal name, e.g. My usual breakfast'} value={m.name ?? ''} onChange={(e) => setM({ ...m, name: e.target.value })} style={{ flex: 1 }} />
        {m.kind === 'recipe' && <label>Makes <input type="number" min={1} value={m.servings ?? 1} onChange={(e) => setM({ ...m, servings: Number(e.target.value) })} style={{ width: 60 }} /> servings</label>}
      </div>
      <table className="steps"><tbody>{items.map((it, i) => (
        <tr key={i}><td>{it.name}{it.grams ? <span className="muted"> · {it.grams} g</span> : null}</td><td>{r0(it.kcal)} kcal</td><td className="muted small">P {r0(it.protein)} · C {r0(it.carbs)} · F {r0(it.fat)}</td>
          <td><button className="link" onClick={() => setM({ ...m, items: items.filter((_, j) => j !== i) })}>✕</button></td></tr>
      ))}</tbody></table>
      <p><b>{r0(tot.kcal / per)} kcal</b>{m.kind === 'recipe' ? ' per serving' : ''} · P {r0(tot.protein / per)} · C {r0(tot.carbs / per)} · F {r0(tot.fat / per)}</p>
      {adding ? <SearchAdd onPick={(item) => { setM({ ...m, items: [...items, item] }); setAdding(false); }} /> : <button className="secondary" onClick={() => setAdding(true)}>+ Add an ingredient</button>}
      {m.note && <details><summary>Recipe notes</summary><pre className="small">{m.note}</pre></details>}
      <div className="row"><button className="primary" disabled={!m.name || !items.length} onClick={save}>Save</button><button className="secondary" onClick={onDone}>Cancel</button>
        {m.id && <button className="secondary" onClick={async () => { if (confirm(`Delete ${m.name}?`)) { await api(`/api/food/meals/${m.id}`, { method: 'DELETE' }); onDone(); } }}>Delete</button>}</div>
      {err && <p className="error">{err}</p>}
    </div>
  );
}

interface NutrientRow { key: string; label: string; unit: string; value: number | null; target: number; kind: 'aim' | 'max'; pct: number | null; coverage: number }

/** Fibre, sugars, saturated fat, salt and vitamins/minerals for a day against UK guidance. */
export function NutrientsPanel({ day, version }: { day: string; version: number }) {
  const [rows, setRows] = useState<NutrientRow[] | null>(null);
  useEffect(() => { api<{ nutrients: NutrientRow[] }>(`/api/food/day?date=${day}`).then((r) => setRows(r.nutrients), () => setRows([])); }, [day, version]);
  if (!featureOn('micros') || !rows?.length || rows.every((r) => r.value === null)) return null;
  return (
    <details className="panel nutrients" open>
      <summary><b>Vitamins, minerals and limits</b></summary>
      <div className="nutrient-grid">{rows.filter((r) => r.value !== null).map((r) => (
        <div key={r.key} className={`nutrient ${r.kind} ${r.kind === 'max' && (r.pct ?? 0) > 100 ? 'over' : ''}`} title={r.coverage < 100 ? `Only ${r.coverage}% of today's foods have ${r.label.toLowerCase()} data` : ''}>
          <span>{r.label}</span>
          <div className="kcal-bar"><div style={{ width: `${Math.min(100, r.pct ?? 0)}%` }} /></div>
          <span className="muted small">{Math.round((r.value ?? 0) * 10) / 10} {r.unit} {r.kind === 'max' ? 'of max' : 'of'} {r.target}{r.coverage < 100 ? ' *' : ''}</span>
        </div>
      ))}</div>
      <p className="muted small">UK reference intakes for adults. * Some foods logged today have no data for this, so the real figure is higher. Barcode and search foods carry the most detail; photo estimates only give calories and macros.</p>
    </details>
  );
}
