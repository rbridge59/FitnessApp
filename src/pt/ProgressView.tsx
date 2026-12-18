// Lifting progress: estimated 1RM curve per exercise, records, lifts as a share of body weight,
// and everything you've ever lifted.
import { useEffect, useMemo, useState } from 'react';
import { LineChart, Sparkline } from '../health/Chart';
import { api } from '../api';
import type { SessionLog } from './programme';
import { historyFor, liftSummaries, totalLifted } from './progress';

export function ProgressView({ logs }: { logs: SessionLog[] }) {
  const lifts = useMemo(() => liftSummaries(logs), [logs]);
  const [sel, setSel] = useState<string | null>(null);
  const [bw, setBw] = useState<number | null>(null);
  useEffect(() => { api<{ weighIns: { time: string; weightKg: number }[] }>('/api/body').then((r) => { const w = [...r.weighIns].sort((a, b) => b.time.localeCompare(a.time))[0]; if (w) setBw(w.weightKg); }, () => {}); }, []);
  const total = totalLifted(logs);
  const cur = lifts.find((l) => l.name === sel);
  const fmtT = (kg: number) => (kg >= 10000 ? `${(kg / 1000).toLocaleString('en-GB', { maximumFractionDigits: 1 })} tonnes` : `${kg.toLocaleString('en-GB')} kg`);
  return (
    <>
      <section className="panel">
        <div className="metrics">
          <div className="metric"><span className="label">Lifted in total</span><span className="value">{fmtT(total)}</span></div>
          <div className="metric"><span className="label">Sessions</span><span className="value">{logs.length}</span></div>
          <div className="metric"><span className="label">Exercises</span><span className="value">{lifts.length}</span></div>
          {bw && <div className="metric"><span className="label">Body weight</span><span className="value">{bw} <small>kg</small></span></div>}
        </div>
      </section>
      {cur && (
        <section className="panel">
          <div className="detail-head"><h2>{cur.name}</h2><button className="secondary" onClick={() => setSel(null)}>Close</button></div>
          <p className="muted small">Estimated 1-rep max from your best set each session (Epley: weight × (1 + reps ÷ 30); sets over 12 reps are left out).</p>
          <LineChart points={cur.curve} unit="kg" />
          <table className="users"><thead><tr><th>When</th><th>Sets</th></tr></thead>
            <tbody>{historyFor(cur.name, logs).slice(-12).reverse().map((h) => <tr key={h.at}><td>{new Date(h.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' })}</td><td>{h.log.sets.filter((s) => !s.warmup).map((s) => `${s.reps ?? '?'}${s.kg ? `×${s.kg}` : ''}${s.missed ? '✗' : ''}${s.rpe ? ` @${s.rpe}` : ''}`).join(', ')}</td></tr>)}</tbody>
          </table>
        </section>
      )}
      <section className="panel">
        <h3>Your lifts</h3>
        {!lifts.length ? <p className="muted">Log a session (or import from Strong or Hevy) to see your lifts here.</p> : (
          <table className="users lifts">
            <thead><tr><th>Exercise</th><th>Best e1RM</th><th>Latest</th>{bw && <th>× body weight</th>}<th>Trend</th></tr></thead>
            <tbody>{lifts.map((l) => (
              <tr key={l.name} onClick={() => setSel(l.name)} className="clickable">
                <td>{l.name} <span className="muted small">({l.sessions})</span></td>
                <td>{l.best != null ? `${l.best} kg` : '–'}</td>
                <td>{l.last != null ? `${l.last} kg` : '–'}</td>
                {bw && <td>{l.best != null ? `${Math.round((l.best / bw) * 100)}%` : '–'}</td>}
                <td><Sparkline points={l.curve.slice(-20)} /></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}
