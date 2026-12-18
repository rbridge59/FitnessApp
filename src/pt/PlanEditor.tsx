// Build or paste a plan. Used by people for themselves and by coaches for their clients.
import { useState } from 'react';
import { BUILT_IN, parsePlanText, type Progression, type PtExercise, type PtPlan } from './programme';

const blankEx = (): PtExercise => ({ name: '', sets: 3, reps: '10', restSec: 90 });
const clone = (p: PtPlan): PtPlan => JSON.parse(JSON.stringify(p));

export function PlanEditor({ start, onSave, onCancel, saveLabel = 'Save plan' }: { start?: PtPlan | null; onSave: (p: PtPlan) => void | Promise<void>; onCancel?: () => void; saveLabel?: string }) {
  const [plan, setPlan] = useState<PtPlan>(() => (start ? clone(start) : { id: `custom-${Date.now().toString(36)}`, name: 'My plan', days: [{ name: 'Day 1', exercises: [blankEx()] }] }));
  const [paste, setPaste] = useState('');
  const [skipped, setSkipped] = useState<string[] | null>(null);
  const edit = (fn: (p: PtPlan) => void) => setPlan((p) => { const n = clone(p); fn(n); return n; });

  return (
    <div className="plan-editor">
      <div className="row wrap">
        <label>Plan name <input value={plan.name} onChange={(e) => edit((p) => { p.name = e.target.value; })} /></label>
        <label>Start from
          <select value="" onChange={(e) => { const b = BUILT_IN.find((x) => x.id === e.target.value); if (b) setPlan({ ...clone(b), id: `custom-${Date.now().toString(36)}`, name: `${b.name} (tailored)` }); }}>
            <option value="">Choose a programme…</option>
            {BUILT_IN.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
      </div>
      <details className="paste">
        <summary>Paste a plan as text</summary>
        <p className="muted small">One heading per day (e.g. “Day 1 - Push” or “Legs:”), then one exercise per line like “Bench press 4x8 @ 60kg rest 90” or “Squat 3 sets of 10-12, 2 min rest”.</p>
        <textarea rows={8} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Day 1 - Push\nBench press 4x8 @ 60kg rest 90\nShoulder press 3x10-12\n\nDay 2 - Legs\nGoblet squat 4x10 @ 20kg'} />
        <button type="button" onClick={() => { const r = parsePlanText(paste, plan.name); if (!r.plan.days.length) { setSkipped(r.skipped.length ? r.skipped : ['Nothing recognised']); return; } setPlan({ ...r.plan, name: plan.name }); setSkipped(r.skipped); }}>Read it</button>
        {skipped && (skipped.length ? <p className="muted small">Couldn’t read {skipped.length} line(s): {skipped.slice(0, 5).map((s) => `“${s}”`).join(', ')}{skipped.length > 5 ? '…' : ''}. Add those by hand below.</p> : <p className="muted small">Read every line. Check it below.</p>)}
      </details>

      {plan.days.map((d, di) => (
        <div key={di} className="plan-day">
          <div className="row">
            <input className="day-name" value={d.name} onChange={(e) => edit((p) => { p.days[di].name = e.target.value; })} />
            <button type="button" className="link danger" onClick={() => edit((p) => { p.days.splice(di, 1); })}>Remove day</button>
          </div>
          <table className="plan-table">
            <thead><tr><th>Exercise</th><th>Sets</th><th>Reps</th><th>kg</th><th>Rest (s)</th><th>Note</th><th title="Planned backup if the machine is taken">Backup</th><th title="How the weight goes up">Progression</th><th></th></tr></thead>
            <tbody>
              {d.exercises.map((x, xi) => (
                <tr key={xi}>
                  <td><input value={x.name} placeholder="Exercise" onChange={(e) => edit((p) => { p.days[di].exercises[xi].name = e.target.value; })} /></td>
                  <td><input type="number" min={1} max={10} value={x.sets} onChange={(e) => edit((p) => { p.days[di].exercises[xi].sets = Number(e.target.value) || 1; })} /></td>
                  <td><input value={x.reps} onChange={(e) => edit((p) => { p.days[di].exercises[xi].reps = e.target.value; })} /></td>
                  <td><input type="number" step={0.5} min={0} value={x.kg ?? ''} onChange={(e) => edit((p) => { const v = e.target.value; if (v === '') delete p.days[di].exercises[xi].kg; else p.days[di].exercises[xi].kg = Number(v); })} /></td>
                  <td><input type="number" step={15} min={0} value={x.restSec} onChange={(e) => edit((p) => { p.days[di].exercises[xi].restSec = Number(e.target.value) || 0; })} /></td>
                  <td><input value={x.note ?? ''} onChange={(e) => edit((p) => { p.days[di].exercises[xi].note = e.target.value || undefined; })} /></td>
                  <td><input value={x.alt ?? ''} placeholder="e.g. Dumbbell press" onChange={(e) => edit((p) => { p.days[di].exercises[xi].alt = e.target.value || undefined; })} /></td>
                  <td><select value={x.prog ?? ''} onChange={(e) => edit((p) => { const v = e.target.value as Progression | ''; if (v) p.days[di].exercises[xi].prog = v; else delete p.days[di].exercises[xi].prog; })}>
                    <option value="">Auto</option><option value="double">Reps, then weight</option><option value="linear">Weight each time</option><option value="reps">Reps only</option>
                  </select></td>
                  <td className="row-actions">
                    <button type="button" className="link" title="Move up" disabled={xi === 0} onClick={() => edit((p) => { const a = p.days[di].exercises; [a[xi - 1], a[xi]] = [a[xi], a[xi - 1]]; })}>↑</button>
                    <button type="button" className="link danger" title="Remove" onClick={() => edit((p) => { p.days[di].exercises.splice(xi, 1); })}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="secondary" onClick={() => edit((p) => { p.days[di].exercises.push(blankEx()); })}>+ Exercise</button>
        </div>
      ))}
      <div className="row wrap">
        <button type="button" className="secondary" onClick={() => edit((p) => { p.days.push({ name: `Day ${p.days.length + 1}`, exercises: [blankEx()] }); })}>+ Day</button>
        <span style={{ flex: 1 }} />
        {onCancel && <button type="button" className="secondary" onClick={onCancel}>Cancel</button>}
        <button type="button" className="primary" onClick={() => onSave({ ...plan, days: plan.days.map((d) => ({ ...d, exercises: d.exercises.filter((x) => x.name.trim()) })).filter((d) => d.exercises.length) })}>{saveLabel}</button>
      </div>
    </div>
  );
}

export function PlanSummary({ plan }: { plan: PtPlan }) {
  return (
    <div className="plan-summary">
      {plan.days.map((d) => (
        <div key={d.name}><b>{d.name}</b>: {d.exercises.map((x) => `${x.name} ${x.sets}×${x.reps}${x.kg ? ` @ ${x.kg} kg` : ''}${x.alt ? ` (backup: ${x.alt})` : ''}`).join(' · ')}</div>
      ))}
    </div>
  );
}

export function Notes({ notes, meId, onAdd, placeholder }: { notes: { id: string; at: string; by: { id: string; name: string }; text: string }[]; meId: string; onAdd: (t: string) => Promise<void>; placeholder: string }) {
  const [t, setT] = useState('');
  return (
    <div className="notes">
      {notes.length === 0 && <p className="muted small">No notes yet.</p>}
      {notes.slice(-30).map((n) => (
        <div key={n.id} className={`note ${n.by.id === meId ? 'mine' : ''}`}>
          <div className="muted small">{n.by.name} · {new Date(n.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
          <div>{n.text}</div>
        </div>
      ))}
      <form className="row" onSubmit={async (e) => { e.preventDefault(); if (!t.trim()) return; await onAdd(t); setT(''); }}>
        <input style={{ flex: 1 }} value={t} onChange={(e) => setT(e.target.value)} placeholder={placeholder} />
        <button>Send</button>
      </form>
    </div>
  );
}
