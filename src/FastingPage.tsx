// Fasting timer (#/fasting): start a fast (now or from when you last ate), a ring that fills to the target,
// rough stages, and a history with streaks. The phone gets an alert when the target is reached.
import { useEffect, useState } from 'react';
import { api } from './api';

interface Fast { start: string; end?: string; targetH: number; hours: number; met?: boolean; pct?: number; endsAt?: string; stage?: { label: string; text: string } }
export interface FastStatus { current: Fast | null; targetH: number; streak: number; last30: { count: number; met: number; avgH: number | null }; history: Fast[]; presets: { id: string; label: string; hours: number }[] }

const hm = (h: number) => `${Math.floor(h)}h ${String(Math.floor((h % 1) * 60)).padStart(2, '0')}m`;
const clock = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function FastingRing({ pct, size = 180, children }: { pct: number; size?: number; children?: React.ReactNode }) {
  const r = size / 2 - 10, c = 2 * Math.PI * r;
  return (
    <div className="fast-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}><circle cx={size / 2} cy={size / 2} r={r} stroke="#2a2f3a" strokeWidth="12" fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={pct >= 100 ? '#3ddc84' : '#ffb020'} strokeWidth="12" fill="none" strokeLinecap="round" strokeDasharray={`${(c * Math.min(100, pct)) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} /></svg>
      <div className="fast-ring-text">{children}</div>
    </div>
  );
}

export function FastingPage() {
  const [s, setS] = useState<FastStatus | null>(null);
  const [msg, setMsg] = useState('');
  const [from, setFrom] = useState('');
  const [, tick] = useState(0);
  const load = () => api<FastStatus>('/api/fasting').then(setS, (e) => setMsg(e.message));
  useEffect(() => { void load(); const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const call = (path: string, body: unknown = {}, method = 'POST') => api<FastStatus>(path, { method, body }).then(setS, (e) => setMsg(e.message));
  if (!s) return <p className="muted">{msg || 'Loading…'}</p>;
  const a = s.current;
  const hours = a ? (Date.now() - Date.parse(a.start)) / 3600_000 : 0;
  const pct = a ? Math.round((100 * hours) / a.targetH) : 0;

  return (
    <div className="fasting">
      <header><h1>Fasting</h1></header>
      <section className="panel fast-main">
        {a ? <>
          <FastingRing pct={pct}><b>{hm(hours)}</b><span className="muted small">of {a.targetH} h</span></FastingRing>
          <div>
            <p><b>{pct >= 100 ? 'Target reached 🎉' : `${hm(Math.max(0, a.targetH - hours))} to go`}</b></p>
            <p className="muted">Started {clock(a.start)} · target {clock(a.endsAt!)}</p>
            {a.stage && <p><span className="tag">{a.stage.label}</span> <span className="muted small">{a.stage.text}</span></p>}
            <div className="row wrap">
              <button className="primary" onClick={() => call('/api/fasting/stop')}>End fast</button>
              <button className="secondary" onClick={() => { if (confirm('Cancel this fast without saving it?')) void call('/api/fasting/cancel'); }}>Cancel</button>
              <select value={a.targetH} onChange={(e) => call('/api/fasting/target', { targetH: Number(e.target.value) }, 'PUT')}>{s.presets.map((p) => <option key={p.id} value={p.hours}>{p.label}</option>)}</select>
            </div>
          </div>
        </> : <>
          <FastingRing pct={0}><b>Not fasting</b></FastingRing>
          <div>
            <p className="muted">Pick a fast and start it now, or from when you last ate.</p>
            <div className="chips">{s.presets.map((p) => <button key={p.id} className={p.hours === s.targetH ? 'primary' : 'secondary'} onClick={() => call('/api/fasting/target', { targetH: p.hours }, 'PUT')}>{p.label}</button>)}</div>
            <div className="row wrap" style={{ marginTop: 10 }}>
              <button className="primary" onClick={() => call('/api/fasting/start', { targetH: s.targetH, at: from ? new Date(from).toISOString() : undefined })}>Start {s.targetH} h fast</button>
              <label className="small">Last ate at <input type="datetime-local" value={from} max={localInput(new Date())} onChange={(e) => setFrom(e.target.value)} /></label>
            </div>
          </div>
        </>}
      </section>
      <section className="panel">
        <h3>Your fasts</h3>
        <p className="muted">{s.streak ? `${s.streak}-day streak. ` : ''}Last 30 days: {s.last30.count} fasts, {s.last30.met} reached their target{s.last30.avgH ? `, average ${s.last30.avgH} h` : ''}.</p>
        <table className="steps"><tbody>{s.history.map((f) => (
          <tr key={f.start}><td>{clock(f.start)} → {clock(f.end!)}</td><td><b>{hm(f.hours)}</b> <span className="muted">/ {f.targetH} h</span></td><td>{f.met ? '✅' : '—'}</td>
            <td><button className="link" onClick={() => { if (confirm('Delete this fast?')) void call(`/api/fasting/history?start=${encodeURIComponent(f.start)}`, undefined, 'DELETE'); }}>✕</button></td></tr>
        ))}</tbody></table>
        <p className="muted small">Stages are rough guides from time since eating, not measurements. Fasting isn't right for everyone: skip it if you're pregnant, diabetic on medication, underweight or have had an eating disorder, and check with your GP if unsure.</p>
      </section>
      {msg && <p className="toast" onClick={() => setMsg('')}>{msg}</p>}
    </div>
  );
}
