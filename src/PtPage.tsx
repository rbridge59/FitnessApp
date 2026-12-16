// PT sessions: follow a built-in or tailored plan, log every set (and missed ones), rest timers, notes with your coach.
import { useEffect, useRef, useState } from 'react';
import { KeyGate } from './SettingsPage';
import { currentUser } from './auth';
import { saveWorkout } from './activity';
import { addMyNote, getPt, logSession, setMyPlan, type PtDoc } from './pt/api';
import { BUILT_IN, bottomReps, nextKg, restAfter, sessionStats, type ExerciseLog, type PtPlan, type SessionLog } from './pt/programme';
import { Notes, PlanEditor, PlanSummary } from './pt/PlanEditor';
import { findExercise } from './library/exercises';
import { ExerciseDetail } from './library/ExercisesPage';

/** "How to" button that opens the library entry (demo, steps, mistakes) right inside the session. */
function HowTo({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const ex = findExercise(name);
  if (!ex) return null;
  return <><button className="link xl-how" onClick={() => setOpen((v) => !v)}>{open ? 'Hide how-to' : 'How to ▸'}</button>{open && <div style={{ flexBasis: '100%' }}><ExerciseDetail ex={ex} compact /></div>}</>;
}

export function PtPage() {
  return <><header><h1>PT sessions</h1><a href="#/exercises" className="small">📖 Exercise library</a></header><KeyGate><PtBody /></KeyGate></>;
}

function PtBody() {
  const [pt, setPt] = useState<PtDoc | null>(null);
  const [coach, setCoach] = useState<{ id: string; name: string } | null>(null);
  const [mode, setMode] = useState<'view' | 'choose' | 'build' | 'session'>('view');
  const [day, setDay] = useState(0);
  const [msg, setMsg] = useState('');
  const reload = () => getPt().then((r) => { setPt(r.pt); setCoach(r.coach); }, (e) => setMsg(e.message));
  useEffect(() => { reload(); }, []);
  if (!pt) return <p className="muted">{msg || 'Loading…'}</p>;
  const plan = pt.plan;
  const meId = currentUser()?.id ?? 'owner';

  // Next day: the one after the last day logged from this plan.
  const nextDay = () => { if (!plan) return 0; const last = [...pt.logs].reverse().find((l) => l.planId === plan.id); const i = last ? plan.days.findIndex((d) => d.name === last.day) : -1; return (i + 1) % plan.days.length; };

  if (mode === 'session' && plan) return <SessionRunner plan={plan} dayIdx={day} logs={pt.logs} onDone={(m) => { setMsg(m); setMode('view'); reload(); }} onCancel={() => setMode('view')} />;
  if (mode === 'build') return <section className="panel"><h3>{plan ? 'Change your plan' : 'Build your plan'}</h3><PlanEditor start={plan} onCancel={() => setMode('view')} onSave={async (p) => { setPt(await setMyPlan(p, 'self')); setMode('view'); setMsg('Plan saved.'); }} /></section>;
  if (mode === 'choose' || !plan) return (
    <>
      <section className="panel">
        <h3>Choose a programme</h3>
        {coach && <p className="muted">Your coach, {coach.name}, can also set a plan for you.</p>}
        <div className="pt-choices">
          {BUILT_IN.map((b) => (
            <div key={b.id} className="pt-choice">
              <b>{b.name}</b><p className="muted small">{b.text}</p>
              <PlanSummary plan={b} />
              <button className="primary" onClick={async () => { setPt(await setMyPlan(b, 'builtin')); setMode('view'); }}>Use this</button>
            </div>
          ))}
        </div>
        <div className="row wrap"><button onClick={() => setMode('build')}>Build or paste my own</button>{plan && <button className="secondary" onClick={() => setMode('view')}>Back</button>}</div>
      </section>
    </>
  );

  const recent = [...pt.logs].reverse().slice(0, 8);
  return (
    <>
      <section className="panel">
        <h3>{plan.name}</h3>
        <p className="muted small">{pt.planFrom === 'coach' ? `Set by your coach${plan.by ? `, ${plan.by}` : ''}.` : pt.planFrom === 'builtin' ? 'Built-in programme.' : 'Your own plan.'} {plan.text}</p>
        <PlanSummary plan={plan} />
        <div className="row wrap" style={{ marginTop: 10 }}>
          <label>Today <select value={day} onChange={(e) => setDay(Number(e.target.value))} onFocus={() => {}}>{plan.days.map((d, i) => <option key={i} value={i}>{d.name}{i === nextDay() ? ' (next)' : ''}</option>)}</select></label>
          <button className="primary" onClick={() => setMode('session')}>Start session</button>
          <button className="secondary" onClick={() => setMode('choose')}>Change plan</button>
          {pt.planFrom !== 'coach' && <button className="secondary" onClick={() => setMode('build')}>Edit plan</button>}
        </div>
        <DaySync setDay={setDay} next={nextDay()} planId={plan.id} />
      </section>

      <section className="panel">
        <h3>Recent sessions</h3>
        {recent.length === 0 ? <p className="muted">None yet.</p> : (
          <table className="users"><thead><tr><th>When</th><th>Session</th><th>Sets done</th><th>Missed</th><th>Volume</th></tr></thead>
            <tbody>{recent.map((l) => { const s = sessionStats(l); return <tr key={l.at}><td>{new Date(l.at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</td><td>{l.day}</td><td>{s.done}/{s.total}</td><td>{s.missed || '–'}</td><td>{s.volumeKg ? `${s.volumeKg} kg` : '–'}</td></tr>; })}</tbody>
          </table>
        )}
      </section>

      <section className="panel">
        <h3>{coach ? `Notes with ${coach.name}` : 'Notes'}</h3>
        <Notes notes={pt.notes} meId={meId} placeholder={coach ? 'Message your coach…' : 'Add a note…'} onAdd={async (t) => { setPt(await addMyNote(t)); }} />
      </section>
      {msg && <p className="toast" onClick={() => setMsg('')}>{msg}</p>}
    </>
  );
}

/** Pick the next day once, when the plan first shows. */
function DaySync({ setDay, next, planId }: { setDay: (n: number) => void; next: number; planId: string }) {
  const done = useRef('');
  useEffect(() => { if (done.current !== planId) { done.current = planId; setDay(next); } }, [planId, next, setDay]);
  return null;
}

type SetState = { reps: string; kg: string; state: 'todo' | 'done' | 'missed' };
const say = (t: string) => { try { if (localStorage.getItem('trainer.voice') === '0') return; const u = new SpeechSynthesisUtterance(t); u.lang = 'en-GB'; speechSynthesis.speak(u); } catch { /* no voice */ } };
const beep = () => { try { const a = new AudioContext(); const o = a.createOscillator(); o.frequency.value = 880; o.connect(a.destination); o.start(); o.stop(a.currentTime + 0.25); } catch { /* no audio */ } };

function SessionRunner({ plan, dayIdx, logs, onDone, onCancel }: { plan: PtPlan; dayIdx: number; logs: SessionLog[]; onDone: (msg: string) => void; onCancel: () => void }) {
  const day = plan.days[dayIdx];
  const lastFor = (name: string): ExerciseLog | undefined => { for (let i = logs.length - 1; i >= 0; i--) { const e = logs[i].exercises.find((x) => x.name === name); if (e) return e; } return undefined; };
  const [sets, setSets] = useState<SetState[][]>(() => day.exercises.map((x) => {
    const kg = nextKg(x.reps, lastFor(x.name)) ?? x.kg ?? null;
    return Array.from({ length: x.sets }, () => ({ reps: String(bottomReps(x.reps) ?? ''), kg: kg != null ? String(kg) : '', state: 'todo' as const }));
  }));
  const [rest, setRest] = useState<{ until: number; total: number; missed: boolean } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState('');
  const [finished, setFinished] = useState(false);
  const started = useRef(new Date().toISOString());

  useEffect(() => {
    if (!rest) return;
    const t = setInterval(() => {
      const n = Date.now(); setNow(n);
      if (n >= rest.until) { setRest(null); beep(); say('Rest over. Next set.'); }
    }, 250);
    return () => clearInterval(t);
  }, [rest]);

  const mark = (xi: number, si: number, state: 'done' | 'missed') => {
    setSets((all) => {
      const n = all.map((r) => r.map((s) => ({ ...s })));
      n[xi][si].state = state;
      // After a missed set, suggest about 10% less for the next set of this exercise.
      if (state === 'missed' && n[xi][si + 1] && n[xi][si + 1].state === 'todo' && Number(n[xi][si].kg) > 0) n[xi][si + 1].kg = String(Math.round(Number(n[xi][si].kg) * 0.9 * 2) / 2);
      return n;
    });
    const ex = day.exercises[xi];
    const secs = restAfter(ex.restSec, state === 'missed');
    const last = xi === day.exercises.length - 1 && si === sets[xi].length - 1;
    if (secs > 0 && !last) { setRest({ until: Date.now() + secs * 1000, total: secs, missed: state === 'missed' }); setNow(Date.now()); }
    if (state === 'missed') say(`Missed set. Take ${secs} seconds to recover.`);
  };
  const upd = (xi: number, si: number, k: 'reps' | 'kg', v: string) => setSets((all) => all.map((r, i) => (i !== xi ? r : r.map((s, j) => (j !== si ? s : { ...s, [k]: v })))));

  const buildLog = (): SessionLog => ({
    at: started.current, planId: plan.id, planName: plan.name, day: day.name, note: note.trim() || undefined,
    minutes: Math.max(1, Math.round((Date.now() - Date.parse(started.current)) / 60000)),
    exercises: day.exercises.map((x, xi) => ({ name: x.name, target: x.reps, sets: sets[xi].filter((s) => s.state !== 'todo').map((s) => ({ reps: s.reps === '' ? null : Number(s.reps), kg: s.kg === '' ? null : Number(s.kg), done: true, ...(s.state === 'missed' ? { missed: true } : {}) })) })).filter((e) => e.sets.length),
  });

  const save = async () => {
    const log = buildLog(); const st = sessionStats(log);
    if (!st.total) { onCancel(); return; }
    try {
      await logSession(log);
      saveWorkout({ kind: 'strength', name: `${plan.name}: ${day.name}`, start: log.at, durationS: log.minutes * 60, distanceM: 0, avgSpeedKmh: 0, reps: log.exercises.reduce((a, e) => a + e.sets.reduce((b, s) => b + (s.reps ?? 0), 0), 0), volumeKg: st.volumeKg || undefined });
      onDone(`Saved: ${st.done} sets done${st.missed ? `, ${st.missed} missed` : ''}${st.volumeKg ? `, ${st.volumeKg} kg lifted` : ''}.`);
    } catch (e) { onDone(`Couldn’t save: ${(e as Error).message}`); }
  };

  const left = rest ? Math.max(0, Math.ceil((rest.until - now) / 1000)) : 0;
  const total = sets.flat().length, doneN = sets.flat().filter((s) => s.state !== 'todo').length;
  return (
    <div className="pt-session">
      <section className="panel">
        <div className="row wrap"><h3 style={{ margin: 0 }}>{plan.name}: {day.name}</h3><span style={{ flex: 1 }} /><span className="muted">{doneN}/{total} sets</span></div>
        <div className="progress"><div style={{ width: `${(100 * doneN) / total}%` }} /></div>
      </section>
      {rest && (
        <div className={`rest-timer ${rest.missed ? 'recovery' : ''}`}>
          <div>{rest.missed ? 'Recovery rest' : 'Rest'}</div>
          <div className="big">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</div>
          {rest.missed && <div className="small">Breathe, shake it out. The next set’s weight has been dropped about 10%.</div>}
          <div className="row"><button className="secondary" onClick={() => setRest({ ...rest, until: rest.until + 30000, total: rest.total + 30 })}>+30 s</button><button onClick={() => setRest(null)}>Skip</button></div>
        </div>
      )}
      {day.exercises.map((x, xi) => {
        const prev = lastFor(x.name);
        return (
          <section key={xi} className="panel pt-ex">
            <div className="row wrap"><b>{x.name}</b><span className="muted small">{x.sets} × {x.reps}{x.note ? ` · ${x.note}` : ''} · rest {x.restSec}s</span><HowTo name={x.name} /></div>
            {prev && <div className="muted small">Last time: {prev.sets.map((s) => `${s.reps ?? '?'}${s.kg ? `@${s.kg}` : ''}${s.missed ? '✗' : ''}`).join(', ')}</div>}
            <table className="sets">
              <thead><tr><th>Set</th><th>Reps</th><th>kg</th><th></th></tr></thead>
              <tbody>
                {sets[xi].map((s, si) => (
                  <tr key={si} className={s.state}>
                    <td>{si + 1}</td>
                    <td><input inputMode="numeric" value={s.reps} disabled={s.state !== 'todo'} onChange={(e) => upd(xi, si, 'reps', e.target.value)} /></td>
                    <td><input inputMode="decimal" value={s.kg} disabled={s.state !== 'todo'} onChange={(e) => upd(xi, si, 'kg', e.target.value)} /></td>
                    <td className="row-actions">
                      {s.state === 'todo' ? <>
                        <button className="primary" onClick={() => mark(xi, si, 'done')}>✓ Done</button>
                        <button className="secondary" onClick={() => mark(xi, si, 'missed')}>✗ Missed</button>
                      </> : <button className="link" onClick={() => setSets((all) => all.map((r, i) => (i !== xi ? r : r.map((q, j) => (j !== si ? q : { ...q, state: 'todo' as const })))))}>{s.state === 'done' ? '✓ done' : '✗ missed'} · undo</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
      <section className="panel">
        <label className="stack">How did it go? (your coach sees this)<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="row wrap" style={{ marginTop: 8 }}>
          <button className="secondary" onClick={() => { if (doneN === 0 || confirm('Leave without saving this session?')) onCancel(); }}>Cancel</button>
          <span style={{ flex: 1 }} />
          <button className="primary" disabled={finished || doneN === 0} onClick={() => { setFinished(true); save(); }}>Finish and save</button>
        </div>
      </section>
    </div>
  );
}
