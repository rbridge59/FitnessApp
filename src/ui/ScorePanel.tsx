// How closely a session matched its plan: overall score, then each interval with target vs what you did.
import { useState } from 'react';
import { fmtTarget, type SessionScore } from '../coach/score';

const fmtT = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const tone = (n: number) => (n >= 85 ? 'good' : n >= 65 ? 'ok' : 'bad');

export function ScorePanel({ score, title = 'Workout score' }: { score: SessionScore | null | undefined; title?: string }) {
  const [all, setAll] = useState(false);
  if (!score) return null;
  const parts = all ? score.parts : score.parts.filter((p) => p.hard);
  return (
    <section className="panel score-panel">
      <div className="score-head">
        <div className={`score-ring ${tone(score.overall)}`}>{score.overall}<small>%</small></div>
        <div><strong>{title}</strong><p className="muted">{score.verdict}</p>{score.offsetS > 0 && <p className="muted small">Workout found {score.offsetS} s into the recording.</p>}</div>
      </div>
      {parts.length > 0 && (
        <table className="score-table">
          <thead><tr><th>At</th><th>Part</th><th>Target</th><th>You</th><th>On target</th><th>Score</th></tr></thead>
          <tbody>{parts.map((p, i) => (
            <tr key={i} className={p.hard ? 'hard' : ''}>
              <td>{fmtT(p.start)}</td><td>{p.label} <span className="muted">{fmtT(p.seconds)}</span></td>
              <td>{fmtTarget(p.target, p.unit)} {p.unit === '/500m' ? '/500 m' : p.unit}</td>
              <td>{p.actual === null ? 'not done' : `${fmtTarget(p.actual, p.unit)}`}</td>
              <td>{p.actual === null ? '–' : `${p.inRangePct}%`}</td>
              <td><span className={`score-chip ${tone(p.score)}`}>{p.score}</span></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <button className="link" onClick={() => setAll(!all)}>{all ? 'Show hard parts only' : 'Show every part'}</button>
    </section>
  );
}
