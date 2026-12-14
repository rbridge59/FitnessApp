// Stamina 10: the 10-week bike + treadmill plan, with the next session and progress.
import { useEffect, useState } from 'react';
import type { Page } from './Home';
import { STAMINA, STAMINA_PLAN, sessionMinutes, type StaminaSession } from './sim/stamina';
import { markDone, planDone, planDoneLocal, resetPlan } from './plans';

const PHASES = ['Base', 'Base', 'Base', 'Recovery', 'Build', 'Build', 'Build', 'Recovery', 'Peak', 'Taper and test'];
const icon = (s: StaminaSession) => (s.machine === 'bike' ? '🚴' : '🏃');

export function StaminaPage({ go }: { go: (p: Page) => void }) {
  const [done, setDone] = useState<string[]>(() => planDoneLocal(STAMINA_PLAN));
  useEffect(() => { void planDone(STAMINA_PLAN).then(setDone); }, []);
  const next = STAMINA.find((s) => !done.includes(s.id));
  const start = (s: StaminaSession) => {
    if (s.machine === 'bike') { localStorage.setItem('bike.workout', s.id); localStorage.setItem('bike.erg', '1'); go('ride'); }
    else { localStorage.setItem('run.workout', s.id); go('run'); }
  };
  const weeks = Array.from({ length: 10 }, (_, i) => STAMINA.filter((s) => s.week === i + 1));
  const pct = Math.round((done.length / STAMINA.length) * 100);

  return (
    <div className="stamina">
      <h1>Stamina 10</h1>
      <p className="muted">Ten weeks, four sessions a week, alternating the KICKR and the treadmill. Easy base miles first, then tempo and threshold work, then longer hard intervals, with recovery weeks 4 and 8. Week 10 ends with an FTP test and a 30-minute run to compare with where you started.</p>
      <div className="panel">
        <div><strong>{done.length} of {STAMINA.length} sessions done</strong> · {pct}%</div>
        <div className="progress"><div style={{ width: `${pct}%` }} /></div>
        {next ? (
          <div className="st-next">
            <div className="st-icon">{icon(next)}</div>
            <div>
              <div className="muted small">Next session · Week {next.week} ({PHASES[next.week - 1]}), session {next.n} of 4 · about {Math.round(sessionMinutes(next))} min</div>
              <h2>{next.name.split(': ')[1]}</h2>
              <p>{next.description}</p>
              <button onClick={() => start(next)}>Start on the {next.machine === 'bike' ? 'bike' : 'treadmill'}</button>{' '}
              <button className="secondary" onClick={() => void markDone(STAMINA_PLAN, next.id).then(setDone)}>Mark done (did it elsewhere)</button>
            </div>
          </div>
        ) : <h2>Plan complete. 🎉 Compare your new FTP and 30-minute run with week 1.</h2>}
        <p className="muted small">Take a rest day after hard sessions. If a session felt far too hard, do it again before moving on. Progress is saved on your server, so either computer shows the same place.</p>
      </div>

      <div className="st-weeks">
        {weeks.map((w, i) => (
          <div key={i} className={`panel st-week ${PHASES[i].startsWith('Recovery') ? 'recovery' : ''}`}>
            <div className="st-week-head"><strong>Week {i + 1}</strong> <span className="muted">{PHASES[i]}</span></div>
            {w.map((s) => (
              <button key={s.id} className={`st-session ${done.includes(s.id) ? 'done' : ''} ${next?.id === s.id ? 'next' : ''}`} onClick={() => start(s)} title={s.description}>
                <span>{done.includes(s.id) ? '✓' : icon(s)}</span>
                <span>{s.name.split(': ')[1]}</span>
                <span className="muted">{Math.round(sessionMinutes(s))}′</span>
              </button>
            ))}
          </div>
        ))}
      </div>
      {done.length > 0 && <button className="link" onClick={() => { if (confirm('Restart Stamina 10 from week 1?')) { void resetPlan(STAMINA_PLAN); setDone([]); } }}>Restart plan</button>}
    </div>
  );
}
