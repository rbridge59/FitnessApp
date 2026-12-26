// "My week": a plan fitted around your available days and time, with the next sessions, coach tips,
// and sending workouts to Garmin or as .FIT / calendar files.
import { useEffect, useMemo, useState } from 'react';
import type { Page } from './Home';
import { api } from './api';
import { markDone, planDone, planDoneLocal, resetPlan } from './plans';
import { DAYS, GOALS, WEEK_PLAN, addDays, cacheOf, keepLocal, localPlan, mondayOf, sessionsOf, today, type Goal, type Level, type Machine, type Planned, type PlanSetup, type StoredPlan } from './plan/weekPlan';
import { applyEdits, cleanActions, describeEdit, parseEdit, type EditAction } from './plan/edit';
import { fetchWorkouts } from './activity';
import { getAppKey } from './strava';
import { download, fitWorkout, icsOf, sendToGarmin } from './plan/export';
import { localZones } from './coach/zonesStore';
import { ZonesPanel } from './ui/ZonesPanel';
import { PlayInGame } from './ui/PlayInGame';
import { CoachTips } from './ui/CoachTips';
import type { Shape } from './coach/tips';

const ICON: Record<Machine, string> = { bike: '🚴', run: '🏃', row: '🚣', strength: '🏋️' };
const MACHINE_LABEL: Record<Machine, string> = { bike: 'Bike (KICKR)', run: 'Treadmill', row: 'Rower', strength: 'Strength' };
const DEFAULT: PlanSetup = { goal: 'fitness', level: 'regular', weeks: 8, start: mondayOf(), minutes: [45, 0, 45, 0, 30, 75, 0], machines: { bike: true, run: true, row: false, strength: true } };
const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const shapeOf = (p: Planned): Shape => ({ machine: p.machine, minutes: p.minutes, type: p.type, hardMinutes: ['tempo', 'sweetspot', 'threshold', 'vo2', 'sprint', 'test'].includes(p.type) ? p.minutes * 0.4 : 0 });

export function WeekPage({ go }: { go: (p: Page) => void }) {
  const [plan, setPlan] = useState<StoredPlan | null>(() => localPlan());
  const [editing, setEditing] = useState(false);
  const [done, setDone] = useState<string[]>(() => planDoneLocal(WEEK_PLAN));
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<{ score: number | null; parts: { key: string; score: number; note: string }[] } | null>(null);
  const [ask, setAsk] = useState('');
  const [preview, setPreview] = useState<{ actions: EditAction[]; reply?: string } | null>(null);
  const [lastEdit, setLastEdit] = useState<StoredPlan | null>(null);
  const [scores, setScores] = useState<Record<string, number>>({});
  useEffect(() => {
    void planDone(WEEK_PLAN).then(setDone);
    if (!getAppKey()) return;
    (async () => {
      const { plan: p } = await api<{ plan: StoredPlan | null }>('/api/weekplan');
      if (!p) return;
      // The server keeps a list of the sessions for the morning recovery check and the weekly report.
      const cache = cacheOf(p);
      const cur = JSON.stringify(cache) === JSON.stringify(p.cache) ? p : { ...p, cache };
      if (cur !== p) await api('/api/weekplan', { method: 'PUT', body: cur });
      setPlan(cur); keepLocal(cur);
      const r = await api<{ plan: StoredPlan | null; recovery: typeof recovery }>('/api/weekplan/adapt', { method: 'POST', body: {} });
      setRecovery(r.recovery);
      if (r.plan) { setPlan(r.plan); keepLocal(r.plan); }
    })().catch(() => {});
    fetchWorkouts(true).then((r) => setScores(Object.fromEntries(r.workouts.filter((w) => w.plannedId && w.score).map((w) => [w.plannedId!, w.score!.overall])))).catch(() => {});
  }, []);
  const save = (p: StoredPlan | null) => {
    const full = p ? { ...p, cache: cacheOf(p) } : null;
    setPlan(full); keepLocal(full); void api('/api/weekplan', { method: 'PUT', body: full ?? {} }).catch(() => {});
  };
  const undoRecovery = async () => {
    try { const r = await api<{ plan: StoredPlan }>('/api/weekplan/adapt', { method: 'POST', body: { undo: true } }); save(r.plan); }
    catch (e) { setMsg((e as Error).message); }
  };
  const putBack = (s: Planned) => {
    if (!plan) return;
    const changes = { ...(plan.changes ?? {}) }; delete changes[s.id];
    save({ ...plan, changes, added: s.added ? (plan.added ?? []).filter((a) => a.id !== s.id) : plan.added });
  };
  const read = async () => {
    if (!plan || !ask.trim()) return;
    setPreview(null); setMsg('');
    const r = parseEdit(ask, sessions, t, done, plan.setup.minutes);
    if (r.understood) { setPreview({ actions: r.actions }); return; }
    setBusy('ask');
    try {
      const list = sessions.filter((s) => s.date >= addDays(t, -7) && s.date <= addDays(t, 14)).map((s) => ({ id: s.id, date: s.date, weekday: DAYS[(new Date(`${s.date}T12:00:00`).getDay() + 6) % 7], machine: s.machine, type: s.type, title: s.title, minutes: s.minutes, done: done.includes(s.id), skipped: !!s.skipped }));
      const ai = await api<{ actions: unknown[]; reply: string }>('/api/weekplan/ai', { method: 'POST', body: { text: ask, today: t, sessions: list } });
      const actions = cleanActions(ai.actions, sessions);
      if (actions.length) setPreview({ actions, reply: ai.reply }); else setMsg(ai.reply || "I couldn't work out a change from that.");
    } catch (e) { setMsg((e as Error).message); }
    setBusy('');
  };
  const apply = () => {
    if (!plan || !preview) return;
    setLastEdit(plan); save(applyEdits(plan, preview.actions, ask.trim())); setPreview(null); setAsk('');
    setMsg('Plan updated.');
  };
  const sessions = useMemo(() => sessionsOf(plan), [plan]);
  const t = today();
  const next = sessions.find((s) => !done.includes(s.id) && !s.skipped && s.date >= t);
  const missed = sessions.filter((s) => !done.includes(s.id) && !s.skipped && s.date < t && s.date >= addDays(t, -7));
  const weekStart = mondayOf();
  const thisWeek = sessions.filter((s) => s.date >= weekStart && s.date < addDays(weekStart, 7));
  const upcoming = sessions.filter((s) => s.date >= addDays(weekStart, 7) && s.date < addDays(weekStart, 21));

  const start = (s: Planned) => {
    if (s.machine === 'bike') { localStorage.setItem('bike.workout', s.id); localStorage.setItem('bike.erg', '1'); go('ride'); }
    else if (s.machine === 'run') { localStorage.setItem('run.workout', s.id); go('run'); }
    else if (s.machine === 'row') { localStorage.setItem('row.workout', s.id); go('row'); }
    else go('pt');
  };
  const freeDay = (_s?: Planned) => { for (let i = 0; i < 7; i++) { const d = addDays(t, i); if (!sessions.some((x) => x.date === d && !done.includes(x.id))) return d; } return addDays(t, 1); };
  const move = (s: Planned, date: string) => plan && save({ ...plan, moves: { ...plan.moves, [s.id]: date } });
  const z = localZones();
  const toGarmin = async (list: Planned[]) => {
    setBusy('garmin'); setMsg('');
    let ok = 0; const errs: string[] = [];
    for (const s of list.filter((x) => x.machine !== 'strength' && !x.skipped)) { try { await sendToGarmin(s, z); ok++; } catch (e) { errs.push((e as Error).message); break; } }
    setBusy(''); setMsg(ok ? `Sent ${ok} workout${ok > 1 ? 's' : ''} to your Garmin calendar. They reach your watch or Edge at the next sync.` : errs[0] ?? 'Nothing to send.');
  };

  if (!plan || editing) return <Setup initial={plan?.setup ?? { ...DEFAULT, thrKmh: z.thresholdKmh }} onSave={(setup) => { save({ setup, moves: {}, created: new Date().toISOString() }); setEditing(false); }} onCancel={plan ? () => setEditing(false) : undefined} />;

  const row = (s: Planned) => {
    const isDone = done.includes(s.id), past = s.date < t;
    return (
      <div key={s.id} className={`wk-row ${isDone ? 'done' : ''} ${s.date === t ? 'today' : ''} ${s.skipped ? 'skipped' : ''}`}>
        <button className="link wk-main" onClick={() => setOpen(open === s.id ? null : s.id)}>
          <span className="wk-date">{s.date === t ? 'Today' : nice(s.date)}</span>
          <span>{isDone ? '✓' : ICON[s.machine]} {s.title}{s.changed && <span className={`wk-tag ${s.changed.by}`}>{s.skipped ? 'skipped' : s.added ? 'added' : s.changed.by === 'recovery' ? 'eased for recovery' : 'changed'}</span>}{scores[s.id] !== undefined && <span className="wk-tag score">{scores[s.id]}%</span>}</span>
          <span className="muted">{s.skipped ? '' : `${s.minutes}′`}</span>
        </button>
        {open === s.id && (
          <div className="wk-detail">
            {s.changed && <p className="small">{s.changed.by === 'recovery' ? '🔋 ' : '✏️ '}{s.changed.note}{s.changed.was ? ` Was: ${s.changed.was}.` : ''} <button className="link" onClick={() => putBack(s)}>{s.added ? 'Remove' : 'Put back as planned'}</button></p>}
            <p className="muted">{s.description}</p>
            <CoachTips shape={shapeOf(s)} />
            <div className="row-buttons">
              {!isDone && !s.skipped && <button onClick={() => start(s)}>Start</button>}
              {!isDone && <button className="secondary" onClick={() => void markDone(WEEK_PLAN, s.id).then(setDone)}>Mark done</button>}
              {!isDone && !s.skipped && past && <button className="secondary" onClick={() => move(s, freeDay(s))}>Move to {nice(freeDay(s))}</button>}
              {s.machine !== 'strength' && <button className="secondary" disabled={busy === 'garmin'} onClick={() => void toGarmin([s])}>Send to Garmin</button>}
              {s.machine !== 'strength' && <button className="secondary" onClick={() => download(fitWorkout(s, z) as BlobPart, `${s.date}-${s.machine}.fit`, 'application/vnd.ant.fit')}>.FIT workout</button>}
            </div>
          </div>
        )}
      </div>
    );
  };

  const doneCount = sessions.filter((s) => done.includes(s.id)).length;
  const live = sessions.filter((s) => !s.skipped);
  const la = plan.lastAdapt && plan.lastAdapt.date === t && !plan.lastAdapt.undone ? plan.lastAdapt : null;
  return (
    <div className="week">
      <h1>My week</h1>
      <p className="muted">{GOALS.find((g) => g.id === plan.setup.goal)?.label} · {plan.setup.weeks} weeks from {nice(plan.setup.start)} · {doneCount} of {live.length} sessions done</p>
      <div className="progress"><div style={{ width: `${(doneCount / Math.max(1, live.length)) * 100}%` }} /></div>
      {la ? (
        <section className="panel wk-recovery">
          <strong>🔋 Adjusted for your recovery</strong>
          <p>{la.message}</p>
          <button className="secondary" onClick={() => void undoRecovery()}>Undo, I feel fine</button>
        </section>
      ) : recovery?.score != null && plan.autoAdapt !== false ? (
        <p className="muted small">🔋 Recovery {recovery.score} today{recovery.score >= 67 ? ': plan stays as it is.' : '.'}</p>
      ) : null}
      <section className="panel">
        <h3>Change my plan</h3>
        <div className="wk-ask">
          <input value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void read(); }} placeholder={'e.g. "busy Thursday, move my long ride" or "only 30 min on Friday"'} />
          <button disabled={!ask.trim() || busy === 'ask'} onClick={() => void read()}>{busy === 'ask' ? 'Thinking…' : 'Go'}</button>
        </div>
        {preview && (
          <div>
            {preview.reply && <p>{preview.reply}</p>}
            <ul className="wk-preview">{preview.actions.map((a, i) => <li key={i}>{describeEdit(a, sessions)}</li>)}</ul>
            <div className="row-buttons"><button onClick={apply}>Apply</button><button className="secondary" onClick={() => setPreview(null)}>Cancel</button></div>
          </div>
        )}
        {lastEdit && !preview && <button className="link" onClick={() => { save(lastEdit); setLastEdit(null); setMsg('Change undone.'); }}>Undo last change</button>}
        <label className="check small"><input type="checkbox" checked={plan.autoAdapt !== false} onChange={(e) => save({ ...plan, autoAdapt: e.target.checked })} /> Ease off or swap sessions when my sleep, HRV or recovery are poor</label>
      </section>
      {msg && <p className="muted" onClick={() => setMsg('')}>{msg}</p>}
      {next && (
        <section className="panel st-next">
          <div className="st-icon">{ICON[next.machine]}</div>
          <div>
            <div className="muted small">Next · {next.date === t ? 'today' : nice(next.date)} · about {next.minutes} min</div>
            <h2>{next.title}</h2>
            <p>{next.description}</p>
            <button onClick={() => start(next)}>Start</button>{' '}
            {(next.bike || next.run || next.row) && <PlayInGame kind={next.bike ? 'bike' : next.run ? 'run' : 'row'} chosen={next} />}
          </div>
        </section>
      )}
      {missed.length > 0 && <section className="panel"><strong>Missed this week</strong> <span className="muted">Move them to a free day, or skip them; the plan carries on either way.</span>{missed.map(row)}</section>}
      <section className="panel"><h3>This week</h3>{thisWeek.length ? thisWeek.map(row) : <p className="muted">Nothing planned this week.</p>}</section>
      {upcoming.length > 0 && <section className="panel"><h3>Next two weeks</h3>{upcoming.map(row)}</section>}
      <div className="row-buttons">
        <button disabled={busy === 'garmin'} onClick={() => void toGarmin(sessions.filter((s) => s.date >= t && s.date < addDays(t, 7) && !done.includes(s.id)))}>{busy === 'garmin' ? 'Sending…' : 'Send next 7 days to Garmin'}</button>
        <button className="secondary" onClick={() => download(icsOf(sessions.filter((s) => s.date >= t)), 'training-plan.ics', 'text/calendar')}>Add to my calendar (.ics)</button>
        <button className="secondary" onClick={() => setEditing(true)}>Change my week</button>
        <button className="link" onClick={() => { if (confirm('Delete this plan?')) { save(null); void resetPlan(WEEK_PLAN); setDone([]); } }}>Delete plan</button>
      </div>
      <WeekReport />
      <ZonesPanel />
    </div>
  );
}

interface Report { week: string; headline: string; lines: string[] }
function WeekReport() {
  const [current, setCurrent] = useState(false);
  const [r, setR] = useState<Report | null>(null);
  useEffect(() => { if (getAppKey()) api<{ report: Report }>(`/api/weekplan/report${current ? '?current=1' : ''}`).then((x) => setR(x.report), () => setR(null)); }, [current]);
  if (!r) return null;
  return (
    <section className="panel wk-report">
      <h3>Weekly report <span className="muted small">week of {nice(r.week)}</span></h3>
      <div className="adjust"><button className={current ? 'secondary' : ''} onClick={() => setCurrent(false)}>Last week</button><button className={current ? '' : 'secondary'} onClick={() => setCurrent(true)}>This week so far</button></div>
      <p><strong>{r.headline}</strong></p>
      <ul>{r.lines.map((l) => <li key={l}>{l}</li>)}</ul>
      <p className="muted small">Sent to your phone on Monday mornings when alerts are on (Settings).</p>
    </section>
  );
}

function Setup({ initial, onSave, onCancel }: { initial: PlanSetup; onSave: (s: PlanSetup) => void; onCancel?: () => void }) {
  const [s, setS] = useState<PlanSetup>(initial);
  const total = s.minutes.reduce((a, b) => a + b, 0), days = s.minutes.filter((m) => m >= 20).length;
  const anyCardio = s.machines.bike || s.machines.run || s.machines.row;
  return (
    <div className="week">
      <h1>{onCancel ? 'Change my week' : 'Build my plan'}</h1>
      <p className="muted">Tell me when you can train and for how long. I'll put the long session on your longest day, keep hard days apart, and build up over the weeks with an easier week every fourth.</p>
      <section className="panel">
        <h3>Goal</h3>
        <div className="goal-pick">{GOALS.map((g) => <label key={g.id} className={`goal-opt ${s.goal === g.id ? 'on' : ''}`}><input type="radio" name="goal" checked={s.goal === g.id} onChange={() => setS({ ...s, goal: g.id as Goal })} /> <strong>{g.label}</strong><br /><small className="muted">{g.text}</small></label>)}</div>
      </section>
      <section className="panel">
        <h3>When can you train?</h3>
        <div className="avail">{DAYS.map((d, i) => (
          <label key={d}>{d}
            <select value={s.minutes[i]} onChange={(e) => { const m = [...s.minutes]; m[i] = +e.target.value; setS({ ...s, minutes: m }); }}>
              {[0, 20, 30, 45, 60, 75, 90, 120].map((m) => <option key={m} value={m}>{m ? `${m} min` : 'Rest'}</option>)}
            </select>
          </label>
        ))}</div>
        <p className="muted small">{days} days, {Math.floor(total / 60)} h {total % 60} min a week.{days < 2 ? ' Pick at least two days.' : ''}</p>
      </section>
      <section className="panel">
        <h3>What have you got?</h3>
        {(['bike', 'run', 'row', 'strength'] as Machine[]).map((m) => <label key={m} className="check"><input type="checkbox" checked={s.machines[m]} onChange={(e) => setS({ ...s, machines: { ...s.machines, [m]: e.target.checked } })} /> {ICON[m]} {MACHINE_LABEL[m]}</label>)}
        <div className="adjust">
          <label>Experience <select value={s.level} onChange={(e) => setS({ ...s, level: e.target.value as Level })}><option value="new">New to training</option><option value="regular">Train regularly</option><option value="keen">Keen, want a challenge</option></select></label>
          <label>Length <select value={s.weeks} onChange={(e) => setS({ ...s, weeks: +e.target.value })}>{[4, 6, 8, 10, 12].map((w) => <option key={w} value={w}>{w} weeks</option>)}</select></label>
          <label>Start <select value={s.start} onChange={(e) => setS({ ...s, start: e.target.value })}><option value={mondayOf()}>This week</option><option value={addDays(mondayOf(), 7)}>Next week</option></select></label>
        </div>
      </section>
      <div className="row-buttons">
        <button disabled={days < 2 || !anyCardio} onClick={() => onSave({ ...s, thrKmh: localZones().thresholdKmh ?? s.thrKmh })}>{onCancel ? 'Update plan' : 'Build my plan'}</button>
        {onCancel && <button className="secondary" onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  );
}
