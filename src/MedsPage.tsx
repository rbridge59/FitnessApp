// Medicines and supplements (#/meds): today's doses with Taken / Skip, the list with times and stock,
// and the last 30 days' adherence. Reminders go to the phone through the same alerts as the rest of the app
// (and as local notifications from the Pulse iPhone app).
import { useEffect, useState } from 'react';
import { api } from './api';

export interface Med { id: string; name: string; dose: string; kind: 'medicine' | 'supplement'; times: string[]; days: number[]; stock?: number; perDose: number; refillAt?: number; withFood: boolean; note: string; active: boolean; remind: boolean; stockInfo?: { stock: number; daysLeft: number | null; low: boolean } | null }
export interface Dose { key: string; medId: string; name: string; dose: string; time: string; at: number; withFood?: boolean; state: 'taken' | 'skipped' | 'due' | 'missed' | 'later'; loggedAt?: string }
interface MedsView { items: Med[]; today: Dose[]; adherence: { pct: number | null; due: number; taken: number; perMed: Record<string, number> }; log: { id: string; medId: string; name: string; time: string; status: string; key?: string }[] }

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const STATE: Record<Dose['state'], string> = { taken: '✅ Taken', skipped: '⏭️ Skipped', due: '🔔 Due now', missed: '⚠️ Missed', later: 'Later' };
const blank = (): Partial<Med> => ({ name: '', dose: '', kind: 'medicine', times: ['08:00'], days: [], perDose: 1, withFood: false, note: '', active: true, remind: true });

export function MedsPage() {
  const [v, setV] = useState<MedsView | null>(null);
  const [edit, setEdit] = useState<Partial<Med> | null>(null);
  const [msg, setMsg] = useState('');
  const load = () => api<MedsView>('/api/meds').then(setV, (e) => setMsg(e.message));
  useEffect(() => { void load(); }, []);
  const act = (p: Promise<MedsView>) => p.then(setV, (e) => setMsg(e.message));
  const log = (d: { medId: string; key?: string }, status: 'taken' | 'skipped') => act(api<MedsView>('/api/meds/log', { method: 'POST', body: { ...d, status } }));
  if (!v) return <p className="muted">{msg || 'Loading…'}</p>;
  const asNeeded = v.items.filter((m) => m.active && !m.times.length);
  const low = v.items.filter((m) => m.active && m.stockInfo?.low);

  return (
    <div className="meds">
      <header><h1>Medicines and supplements</h1><button className="primary" onClick={() => setEdit(blank())}>+ Add</button></header>
      {low.map((m) => <p key={m.id} className="warn">{m.name} is running low: {m.stockInfo!.stock} left{m.stockInfo!.daysLeft !== null ? `, about ${m.stockInfo!.daysLeft} days` : ''}.</p>)}

      <section className="panel">
        <h3>Today</h3>
        {!v.today.length && !asNeeded.length && <p className="muted">Nothing scheduled today. Add what you take with “+ Add”.</p>}
        <table className="steps"><tbody>{v.today.map((d) => (
          <tr key={d.key} className={`dose ${d.state}`}>
            <td><b>{d.time}</b></td>
            <td>{d.name}{d.dose && <span className="muted"> · {d.dose}</span>}{d.withFood && <span className="muted"> · with food</span>}</td>
            <td>{STATE[d.state]}{d.loggedAt && <span className="muted small"> {new Date(d.loggedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>}</td>
            <td className="row">
              {d.state !== 'taken' && <button className="primary" onClick={() => log(d, 'taken')}>Taken</button>}
              {d.state !== 'skipped' && d.state !== 'taken' && <button className="secondary" onClick={() => log(d, 'skipped')}>Skip</button>}
              {(d.state === 'taken' || d.state === 'skipped') && <button className="link" onClick={() => { const l = v.log.find((x) => x.key === d.key); if (l) void act(api<MedsView>(`/api/meds/log/${encodeURIComponent(l.id)}`, { method: 'DELETE' })); }}>Undo</button>}
            </td>
          </tr>
        ))}</tbody></table>
        {asNeeded.length > 0 && <div className="chips">{asNeeded.map((m) => <button key={m.id} className="secondary" onClick={() => log({ medId: m.id }, 'taken')}>+ {m.name}{m.dose ? ` ${m.dose}` : ''} (as needed)</button>)}</div>}
      </section>

      <section className="panel">
        <h3>What you take</h3>
        {v.adherence.pct !== null && <p className="muted">Last 30 days: {v.adherence.taken} of {v.adherence.due} scheduled doses taken ({v.adherence.pct}%).</p>}
        <table className="steps"><tbody>{v.items.map((m) => (
          <tr key={m.id} className={m.active ? '' : 'muted'}>
            <td>{m.kind === 'supplement' ? '🌿' : '💊'} <b>{m.name}</b>{m.dose && ` · ${m.dose}`}</td>
            <td className="muted small">{m.times.length ? `${m.times.join(', ')}${m.days.length ? ` on ${m.days.map((d) => DAYS[d]).join(', ')}` : ' daily'}` : 'As needed'}</td>
            <td className="muted small">{m.stockInfo ? `${m.stockInfo.stock} left` : ''}{v.adherence.perMed[m.id] !== undefined ? ` · ${v.adherence.perMed[m.id]}% taken` : ''}</td>
            <td><button className="secondary" onClick={() => setEdit(m)}>Edit</button></td>
          </tr>
        ))}</tbody></table>
        <p className="muted small">Reminders come through your phone alerts (Settings › Alerts on your phone) and, if you use it, the Pulse iPhone app. Medicines listed here are also shared with the Doctor page. This is a log, not medical advice: don't change a prescription without your GP or pharmacist.</p>
      </section>

      {v.log.length > 0 && <details className="panel"><summary>History</summary><ul>{v.log.slice(0, 40).map((l) => <li key={l.id}><span className="muted">{new Date(l.time).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span> {l.name}: {l.status}</li>)}</ul></details>}

      {edit && <MedEditor med={edit} onClose={() => setEdit(null)} onSaved={(nv) => { setV(nv); setEdit(null); }} onMsg={setMsg} />}
      {msg && <p className="toast" onClick={() => setMsg('')}>{msg}</p>}
    </div>
  );
}

function MedEditor({ med, onClose, onSaved, onMsg }: { med: Partial<Med>; onClose: () => void; onSaved: (v: MedsView) => void; onMsg: (m: string) => void }) {
  const [m, setM] = useState<Partial<Med>>(med);
  const set = (p: Partial<Med>) => setM({ ...m, ...p });
  const times = m.times ?? [];
  const save = async () => {
    try { onSaved(await api<MedsView>(m.id ? `/api/meds/items/${m.id}` : '/api/meds/items', { method: m.id ? 'PUT' : 'POST', body: m })); } catch (e) { onMsg((e as Error).message); }
  };
  return (
    <section className="panel editor">
      <h3>{m.id ? `Edit ${med.name}` : 'Add a medicine or supplement'}</h3>
      <div className="form-grid">
        <label>Name <input value={m.name ?? ''} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Vitamin D" autoFocus /></label>
        <label>Dose <input value={m.dose ?? ''} onChange={(e) => set({ dose: e.target.value })} placeholder="e.g. 1000 IU, 1 tablet" /></label>
        <label>Type <select value={m.kind} onChange={(e) => set({ kind: e.target.value as Med['kind'] })}><option value="medicine">Medicine</option><option value="supplement">Supplement</option></select></label>
        <label>Tablets per dose <input type="number" min={0.5} step={0.5} value={m.perDose ?? 1} onChange={(e) => set({ perDose: Number(e.target.value) })} /></label>
        <label>Stock (tablets left) <input type="number" min={0} value={m.stock ?? ''} placeholder="optional" onChange={(e) => set({ stock: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
        <label>Warn when this many left <input type="number" min={0} value={m.refillAt ?? ''} placeholder="7 days' worth" onChange={(e) => set({ refillAt: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
      </div>
      <div className="row wrap"><span>Times:</span>
        {times.map((t, i) => <span key={i} className="row"><input type="time" value={t} onChange={(e) => set({ times: times.map((x, j) => (j === i ? e.target.value : x)) })} /><button className="link" onClick={() => set({ times: times.filter((_, j) => j !== i) })}>✕</button></span>)}
        <button className="secondary" onClick={() => set({ times: [...times, '20:00'] })}>+ time</button>
        {!times.length && <span className="muted small">No times = as needed</span>}
      </div>
      <div className="row wrap"><span>Days:</span>
        {DAYS.map((d, i) => { const all = !m.days?.length; const onDay = all || m.days!.includes(i); return <label key={d} className="check"><input type="checkbox" checked={onDay} onChange={(e) => { const cur = all ? [0, 1, 2, 3, 4, 5, 6] : m.days!; set({ days: e.target.checked ? [...cur, i] : cur.filter((x) => x !== i) }); }} /> {d}</label>; })}
      </div>
      <label className="check"><input type="checkbox" checked={!!m.withFood} onChange={(e) => set({ withFood: e.target.checked })} /> Take with food</label>
      <label className="check"><input type="checkbox" checked={m.remind !== false} onChange={(e) => set({ remind: e.target.checked })} /> Remind me</label>
      <label className="check"><input type="checkbox" checked={m.active !== false} onChange={(e) => set({ active: e.target.checked })} /> Currently taking</label>
      <label>Notes <input value={m.note ?? ''} onChange={(e) => set({ note: e.target.value })} placeholder="optional" /></label>
      <div className="row"><button className="primary" onClick={save} disabled={!m.name?.trim()}>Save</button><button className="secondary" onClick={onClose}>Cancel</button>
        {m.id && <button className="secondary" onClick={async () => { if (confirm(`Delete ${med.name} and stop its reminders?`)) { try { onSaved(await api<MedsView>(`/api/meds/items/${m.id}`, { method: 'DELETE' })); } catch (e) { onMsg((e as Error).message); } } }}>Delete</button>}</div>
    </section>
  );
}
