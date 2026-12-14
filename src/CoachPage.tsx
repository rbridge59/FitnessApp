// Coach dashboard: your clients at a glance, their plans, logged sessions (with missed sets) and notes.
import { useEffect, useState } from 'react';
import { KeyGate } from './SettingsPage';
import { currentUser } from './auth';
import { addClientNote, getClient, listClients, setClientPlan, type ClientRow, type PtDoc } from './pt/api';
import { BUILT_IN, sessionStats } from './pt/programme';
import { Notes, PlanEditor, PlanSummary } from './pt/PlanEditor';
import type { User } from './auth';

export function CoachPage() {
  return <><header><h1>Coach</h1></header><KeyGate><CoachBody /></KeyGate></>;
}

const ago = (iso: string | null) => { if (!iso) return 'never'; const d = Math.floor((Date.now() - Date.parse(iso)) / 86400_000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };

function CoachBody() {
  const me = currentUser();
  const [clients, setClients] = useState<ClientRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const reload = () => listClients().then(setClients, (e) => setErr(e.message));
  useEffect(() => { reload(); }, []);
  if (!me) return <p className="panel">Turn on accounts first (Settings → Accounts), then add your clients under People and set yourself as their coach.</p>;
  if (me.role === 'member') return <p className="panel">This page is for coaches. Ask an admin to make you a coach.</p>;
  if (err) return <p className="panel error">{err}</p>;
  if (!clients) return <p className="muted">Loading…</p>;
  if (open) return <ClientView id={open} onBack={() => { setOpen(null); reload(); }} />;
  return (
    <section className="panel">
      <h3>Your clients</h3>
      {clients.length === 0 ? <p className="muted">No clients yet. In Settings → People, set yourself as someone’s coach.</p> : (
        <table className="users clients">
          <thead><tr><th>Client</th><th>Plan</th><th>Last session</th><th>This week</th><th>Missed sets</th><th>Latest note</th></tr></thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.user.id} onClick={() => setOpen(c.user.id)} className="clickable">
                <td><b>{c.user.name}</b></td>
                <td>{c.plan ? c.plan.name : <span className="muted">none</span>}</td>
                <td>{ago(c.lastAt)}</td>
                <td>{c.sessions7d}</td>
                <td className={c.missedPct != null && c.missedPct >= 20 ? 'warn' : ''}>{c.missedPct == null ? '–' : `${c.missedPct}%`}</td>
                <td>{c.lastNote ? `${c.lastNote.fromClient ? '💬 ' : ''}${c.lastNote.by}, ${ago(c.lastNote.at)}` : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small">Missed sets are over their last 10 sessions; 20% or more is highlighted, a hint the weights may be too heavy.</p>
    </section>
  );
}

function ClientView({ id, onBack }: { id: string; onBack: () => void }) {
  const [data, setData] = useState<{ user: User; pt: PtDoc } | null>(null);
  const [editing, setEditing] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { getClient(id).then(setData, (e) => setMsg(e.message)); }, [id]);
  if (!data) return <p className="muted">{msg || 'Loading…'}</p>;
  const { user, pt } = data;
  const setPt = (p: PtDoc) => setData({ user, pt: p });
  return (
    <>
      <button className="secondary" onClick={onBack}>← All clients</button>
      <section className="panel">
        <h3>{user.name}’s plan</h3>
        {editing ? (
          <PlanEditor start={pt.plan} saveLabel={`Send to ${user.name}`} onCancel={() => setEditing(false)} onSave={async (p) => { setPt(await setClientPlan(id, p)); setEditing(false); setMsg('Plan sent.'); }} />
        ) : (
          <>
            {pt.plan ? <><p className="muted small">{pt.plan.name} · {pt.planFrom === 'coach' ? `set by ${pt.plan.by ?? 'coach'}` : pt.planFrom === 'builtin' ? 'built-in, chosen by them' : 'their own'}</p><PlanSummary plan={pt.plan} /></> : <p className="muted">No plan yet.</p>}
            <div className="row wrap" style={{ marginTop: 8 }}>
              <button className="primary" onClick={() => setEditing(true)}>{pt.plan ? 'Tailor this plan' : 'Build a plan'}</button>
              <select value="" onChange={async (e) => { const b = BUILT_IN.find((x) => x.id === e.target.value); if (b) { setPt(await setClientPlan(id, b)); setMsg(`${b.name} set.`); } }}>
                <option value="">Give a built-in programme…</option>
                {BUILT_IN.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          </>
        )}
      </section>

      <section className="panel">
        <h3>Sessions</h3>
        {pt.logs.length === 0 ? <p className="muted">No sessions logged yet.</p> : [...pt.logs].reverse().slice(0, 15).map((l) => {
          const s = sessionStats(l);
          return (
            <details key={l.at} className="session-log">
              <summary>{new Date(l.at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · {l.day} · {s.done}/{s.total} sets{s.missed ? ` · ${s.missed} missed` : ''}{s.volumeKg ? ` · ${s.volumeKg} kg` : ''} · {l.minutes} min</summary>
              {l.exercises.map((e) => <div key={e.name} className="small"><b>{e.name}</b> ({e.target}): {e.sets.map((x) => `${x.reps ?? '?'}${x.kg ? `@${x.kg}kg` : ''}${x.missed ? ' ✗' : ''}`).join(', ')}</div>)}
              {l.note && <p className="small">“{l.note}”</p>}
            </details>
          );
        })}
      </section>

      <section className="panel">
        <h3>Notes</h3>
        <Notes notes={pt.notes} meId={currentUser()?.id ?? ''} placeholder={`Message ${user.name}…`} onAdd={async (t) => { setPt(await addClientNote(id, t)); }} />
      </section>
      {msg && <p className="toast" onClick={() => setMsg('')}>{msg}</p>}
    </>
  );
}
