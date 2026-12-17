// Challenges (#/challenges): set a distance, time or workouts challenge with other people on this app,
// join theirs, see the leaderboard and cheer each other on. Totals come from saved workouts automatically.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { KeyGate } from '../SettingsPage';

export interface BoardRow { id: string; name: string; total: number; place: number; pct: number | null; done: boolean; cheers: number }
export interface Challenge {
  id: string; name: string; metric: string; label: string; unit: string; target: number | null; start: string; end: string; note?: string;
  createdBy: { id: string; name: string }; members: string[]; status: 'upcoming' | 'live' | 'finished'; joined: boolean; mine: boolean; cheeredToday: string[]; board: BoardRow[];
}
type Metrics = Record<string, { label: string; unit: string }>;

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtDay = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const daysLeft = (end: string) => Math.max(0, Math.ceil((new Date(`${end}T23:59:59`).getTime() - Date.now()) / 86400_000));
const medal = (p: number) => (p === 1 ? '🥇' : p === 2 ? '🥈' : p === 3 ? '🥉' : `${p}.`);

/** Ready-made ideas to fill the form in one tap. */
const IDEAS = [
  { name: '100 km in December', metric: 'bike_km', target: 100, days: 14 },
  { name: 'Most training minutes this week', metric: 'active_min', target: 0, days: 7 },
  { name: 'Run 50 km this month', metric: 'run_km', target: 50, days: 30 },
  { name: '12 workouts in 4 weeks', metric: 'sessions', target: 12, days: 28 },
];

export function ChallengesPage() {
  return <><header><h1>Challenges</h1></header><KeyGate><Body /></KeyGate></>;
}

function Body() {
  const [list, setList] = useState<Challenge[] | null>(null);
  const [metrics, setMetrics] = useState<Metrics>({});
  const [me, setMe] = useState('');
  const [msg, setMsg] = useState('');
  const [creating, setCreating] = useState(false);
  const load = () => api<{ challenges: Challenge[]; metrics: Metrics; me: string }>('/api/challenges').then((r) => { setList(r.challenges); setMetrics(r.metrics); setMe(r.me); setMsg(''); }, (e) => setMsg(e.message));
  useEffect(() => { load(); }, []);
  const act = async (path: string, method = 'POST', body?: unknown) => {
    try { const r = await api<{ challenge?: Challenge }>(path, { method, body }); if (r.challenge) setList((l) => l?.map((c) => (c.id === r.challenge!.id ? r.challenge! : c)) ?? l); else load(); }
    catch (e) { setMsg((e as Error).message); }
  };
  if (!list) return <p className="muted">{msg || 'Loading…'}</p>;
  const mine = list.filter((c) => c.joined && c.status !== 'finished');
  const open = list.filter((c) => !c.joined && c.status !== 'finished');
  const done = list.filter((c) => c.status === 'finished');
  return (
    <>
      {msg && <p className="error">{msg}</p>}
      <section className="panel">
        <div className="row wrap" style={{ justifyContent: 'space-between' }}>
          <p className="muted" style={{ margin: 0 }}>Everyone with an account on this app can see and join challenges. Only your total for the challenge is shown, nothing else.</p>
          {!creating && <button className="primary" onClick={() => setCreating(true)}>New challenge</button>}
        </div>
        {creating && <NewChallenge metrics={metrics} onCancel={() => setCreating(false)} onSaved={(c) => { setList((l) => [c, ...(l ?? [])]); setCreating(false); }} />}
      </section>
      {mine.length > 0 && <h3>Your challenges</h3>}
      {mine.map((c) => <Card key={c.id} c={c} me={me} act={act} />)}
      {open.length > 0 && <h3>Open to join</h3>}
      {open.map((c) => <Card key={c.id} c={c} me={me} act={act} />)}
      {!mine.length && !open.length && !creating && <p className="muted">No challenges yet. Start one and invite the others on the app to join.</p>}
      {done.length > 0 && <details><summary>Finished ({done.length})</summary>{done.map((c) => <Card key={c.id} c={c} me={me} act={act} />)}</details>}
    </>
  );
}

function Card({ c, me, act }: { c: Challenge; me: string; act: (path: string, method?: string, body?: unknown) => Promise<void> }) {
  const when = c.status === 'upcoming' ? `Starts ${fmtDay(c.start)}` : c.status === 'live' ? `${daysLeft(c.end)} day${daysLeft(c.end) === 1 ? '' : 's'} left` : `Finished ${fmtDay(c.end)}`;
  return (
    <section className={`panel ch-card ch-${c.status}`}>
      <div className="row wrap" style={{ justifyContent: 'space-between' }}>
        <div>
          <b className="ch-name">{c.name}</b>
          <div className="muted small">{c.label}{c.target ? `, target ${c.target} ${c.unit}` : ', most wins'} · {fmtDay(c.start)} to {fmtDay(c.end)} · {when} · set up by {c.createdBy.name}</div>
          {c.note && <div className="small">{c.note}</div>}
        </div>
        <div className="row">
          {!c.joined && c.status !== 'finished' && <button className="primary" onClick={() => act(`/api/challenges/${c.id}/join`)}>Join</button>}
          {c.joined && c.status !== 'finished' && <button className="secondary" onClick={() => act(`/api/challenges/${c.id}/leave`)}>Leave</button>}
          {c.mine && <button className="link danger" onClick={() => { if (confirm(`Delete "${c.name}" for everyone?`)) void act(`/api/challenges/${c.id}`, 'DELETE'); }}>Delete</button>}
        </div>
      </div>
      {c.board.length > 0 ? (
        <table className="ch-board">
          <tbody>
            {c.board.map((r) => (
              <tr key={r.id} className={r.id === me ? 'me' : ''}>
                <td className="ch-place">{medal(r.place)}</td>
                <td>{r.name}{r.id === me ? ' (you)' : ''}{r.done ? ' ✅' : ''}</td>
                <td className="ch-bar">{r.pct !== null ? <div className="ch-track"><div style={{ width: `${r.pct}%` }} /></div> : null}</td>
                <td className="ch-total"><b>{r.total.toLocaleString('en-GB')}</b> {c.unit}</td>
                <td>{c.joined && r.id !== me && c.status !== 'finished'
                  ? <button className="link" disabled={c.cheeredToday.includes(r.id)} title="Send a cheer" onClick={() => act(`/api/challenges/${c.id}/cheer`, 'POST', { to: r.id })}>👏 {r.cheers || ''}</button>
                  : r.cheers ? <span className="muted">👏 {r.cheers}</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted small">Nobody in this one yet.</p>}
    </section>
  );
}

function NewChallenge({ metrics, onSaved, onCancel }: { metrics: Metrics; onSaved: (c: Challenge) => void; onCancel: () => void }) {
  const today = new Date();
  const [f, setF] = useState({ name: '', metric: 'bike_km', target: '', start: iso(today), end: iso(new Date(today.getTime() + 13 * 86400_000)), note: '' });
  const [err, setErr] = useState('');
  const save = async () => {
    try { const r = await api<{ challenge: Challenge }>('/api/challenges', { method: 'POST', body: { ...f, target: f.target ? Number(f.target) : null } }); onSaved(r.challenge); }
    catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="ch-new">
      <div className="row wrap small">Ideas: {IDEAS.map((i) => <button key={i.name} className="link" onClick={() => setF({ ...f, name: i.name, metric: i.metric, target: i.target ? String(i.target) : '', end: iso(new Date(new Date(`${f.start}T12:00:00`).getTime() + (i.days - 1) * 86400_000)) })}>{i.name}</button>)}</div>
      <div className="row wrap">
        <label>Name <input value={f.name} maxLength={60} placeholder="e.g. Family December ride" onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label>Measure <select value={f.metric} onChange={(e) => setF({ ...f, metric: e.target.value })}>{Object.entries(metrics).map(([k, m]) => <option key={k} value={k}>{m.label} ({m.unit})</option>)}</select></label>
        <label>Target <input type="number" min={0} value={f.target} placeholder="optional" style={{ width: 90 }} onChange={(e) => setF({ ...f, target: e.target.value })} /> {metrics[f.metric]?.unit}</label>
      </div>
      <div className="row wrap">
        <label>From <input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
        <label>To <input type="date" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
        <label style={{ flex: 1 }}>Message <input value={f.note} maxLength={200} placeholder="optional" onChange={(e) => setF({ ...f, note: e.target.value })} style={{ width: '100%' }} /></label>
      </div>
      <p className="muted small">With a target, everyone races to reach it. Without one, the highest total at the end wins. Workouts saved in the app (bike, treadmill, rower, PT and camera trainer) count automatically.</p>
      {err && <p className="error">{err}</p>}
      <div className="row"><button className="primary" onClick={save}>Create and join</button><button className="secondary" onClick={onCancel}>Cancel</button></div>
    </div>
  );
}
