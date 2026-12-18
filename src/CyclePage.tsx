// Cycle tracking (#/cycle): a month calendar to log period flow and symptoms, predictions (next period,
// fertile window) from your own cycle lengths, and a training note for the current phase. Off by default
// (Settings › Features). Predictions are estimates, not contraception.
import { useEffect, useState } from 'react';
import { api } from './api';

interface Day { flow?: string; symptoms?: string[]; note?: string }
interface Prediction { cycleLen: number; periodLen: number; lens: number[]; last: string | null; day: number | null; phase: { key: string; label: string; training: string } | null; nextPeriod: string | null; daysToNext?: number; fertile: { from: string; to: string; ovulation: string } | null; irregular?: boolean }
interface CycleResp { days: Record<string, Day>; settings: { cycleLen: number; periodLen: number }; prediction: Prediction; patterns: Record<string, { symptom: string; times: number }[]>; flows: string[]; symptoms: string[]; phases: Record<string, { label: string; training: string }> }

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const FLOW_DOT: Record<string, string> = { spotting: '·', light: '●', medium: '●●', heavy: '●●●' };

export function CyclePage() {
  const [c, setC] = useState<CycleResp | null>(null);
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); return d; });
  const [sel, setSel] = useState(ymd(new Date()));
  const [msg, setMsg] = useState('');
  useEffect(() => { api<CycleResp>('/api/cycle').then(setC, (e) => setMsg(e.message)); }, []);
  if (!c) return <p className="muted">{msg || 'Loading…'}</p>;
  const p = c.prediction;
  const save = (day: string, d: Day) => api<CycleResp>('/api/cycle/day', { method: 'POST', body: { day, ...d } }).then(setC, (e) => setMsg(e.message));
  const cur = c.days[sel] ?? {};

  // Calendar cells for the month (Monday first), with predicted period and fertile days marked.
  const first = new Date(month), lead = (first.getDay() + 6) % 7;
  const daysIn = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const predicted = new Set<string>();
  if (p.nextPeriod) for (let k = 0; k < p.periodLen; k++) { const d = new Date(p.nextPeriod); d.setDate(d.getDate() + k); predicted.add(ymd(d)); }
  const fertile = (d: string) => p.fertile && d >= p.fertile.from && d <= p.fertile.to;

  return (
    <div className="cycle">
      <header><h1>Cycle</h1></header>
      <section className="panel">
        {p.day ? <>
          <h3>Day {p.day} · {p.phase?.label}</h3>
          <p>{p.phase?.training}</p>
          <p className="muted">Next period around <b>{new Date(p.nextPeriod!).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</b>{p.daysToNext !== undefined ? ` (in ${p.daysToNext} days)` : ''}. Fertile window about {new Date(p.fertile!.from).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} to {new Date(p.fertile!.to).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.</p>
          <p className="muted small">Average cycle {p.cycleLen} days{p.lens.length ? ` from your last ${p.lens.length + 1} periods` : ' (default until you’ve logged two periods)'}.{p.irregular ? ' Your cycle length varies a lot, so predictions are rough; mention it to your GP if that’s new.' : ''}</p>
        </> : <p className="muted">Log the first day of your last period below to see predictions.</p>}
      </section>

      <section className="panel">
        <div className="row"><button className="secondary" onClick={() => { const m = new Date(month); m.setMonth(m.getMonth() - 1); setMonth(m); }}>‹</button>
          <h3 style={{ margin: 0 }}>{month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h3>
          <button className="secondary" onClick={() => { const m = new Date(month); m.setMonth(m.getMonth() + 1); setMonth(m); }}>›</button></div>
        <div className="cal">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="cal-head">{d}</span>)}
          {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
          {Array.from({ length: daysIn }, (_, i) => {
            const d = ymd(new Date(first.getFullYear(), first.getMonth(), i + 1)), v = c.days[d];
            return <button key={d} className={`cal-day ${v?.flow ? 'flow' : ''} ${!v?.flow && predicted.has(d) ? 'pred' : ''} ${fertile(d) ? 'fertile' : ''} ${d === sel ? 'sel' : ''} ${d === ymd(new Date()) ? 'today' : ''}`} onClick={() => setSel(d)}>
              {i + 1}<small>{v?.flow ? FLOW_DOT[v.flow] : v?.symptoms?.length ? '•' : ''}</small></button>;
          })}
        </div>
        <p className="muted small"><span className="cal-key flow" /> period <span className="cal-key pred" /> predicted <span className="cal-key fertile" /> fertile window</p>
      </section>

      <section className="panel">
        <h3>{new Date(sel).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
        <div className="chips">
          <button className={!cur.flow ? 'primary' : 'secondary'} onClick={() => save(sel, { ...cur, flow: undefined })}>No period</button>
          {c.flows.map((f) => <button key={f} className={cur.flow === f ? 'primary' : 'secondary'} onClick={() => save(sel, { ...cur, flow: f })}>{f}</button>)}
        </div>
        <div className="chips" style={{ marginTop: 8 }}>{c.symptoms.map((s) => { const on = cur.symptoms?.includes(s); return <button key={s} className={on ? 'primary' : 'secondary'} onClick={() => save(sel, { ...cur, symptoms: on ? cur.symptoms!.filter((x) => x !== s) : [...(cur.symptoms ?? []), s] })}>{s}</button>; })}</div>
        <input style={{ marginTop: 8, width: '100%' }} placeholder="Note" defaultValue={cur.note ?? ''} key={sel} onBlur={(e) => { if (e.target.value !== (cur.note ?? '')) void save(sel, { ...cur, note: e.target.value }); }} />
      </section>

      {Object.keys(c.patterns).length > 0 && <section className="panel"><h3>Your patterns</h3><ul>{Object.entries(c.patterns).map(([ph, list]) => <li key={ph}><b>{c.phases[ph]?.label}:</b> {list.map((x) => `${x.symptom} (${x.times})`).join(', ')}</li>)}</ul></section>}

      <details className="panel"><summary>Settings</summary>
        <div className="row"><label>Usual cycle (days) <input type="number" min={15} max={60} defaultValue={c.settings.cycleLen} id="cl" style={{ width: 70 }} /></label>
          <label>Usual period (days) <input type="number" min={1} max={10} defaultValue={c.settings.periodLen} id="pl" style={{ width: 70 }} /></label>
          <button className="secondary" onClick={() => api<CycleResp>('/api/cycle/settings', { method: 'PUT', body: { cycleLen: Number((document.getElementById('cl') as HTMLInputElement).value), periodLen: Number((document.getElementById('pl') as HTMLInputElement).value) } }).then(setC, (e) => setMsg(e.message))}>Save</button></div>
        <p className="muted small">Used until you’ve logged two periods. Predictions are estimates and must not be used as contraception.</p>
      </details>
      {msg && <p className="toast" onClick={() => setMsg('')}>{msg}</p>}
    </div>
  );
}
