// PT sessions: follow a built-in or tailored plan, log every set (and missed ones), rest timers, notes with your coach.
import { useEffect, useRef, useState } from 'react';
import { KeyGate } from './SettingsPage';
import { currentUser } from './auth';
import { saveWorkout } from './activity';
import { addMyNote, getPt, logSession, setGyms, setMyPlan, type PtDoc } from './pt/api';
import { BUILT_IN, restAfter, sessionStats, type ExerciseLog, type PtExercise, type PtPlan, type SessionLog } from './pt/programme';
import { Notes, PlanEditor, PlanSummary } from './pt/PlanEditor';
import { findExercise } from './library/exercises';
import { ExerciseDetail } from './library/ExercisesPage';
import { findDb, loadDb, swapsFor, type DbExercise } from './library/bigdb';
import { DbDetail } from './library/DbDetail';
import { gymAt, guessEquip, loadingHint, type Gym } from './pt/plates';
import { isRecord, targetFor } from './pt/progress';
import { GymsEditor } from './pt/GymsEditor';
import { ProgressView } from './pt/ProgressView';
import { ImportView } from './pt/ImportView';
import { MuscleMap } from './pt/MuscleMap';
import { VoiceSettings, loadVoicePrefs, useVoicePt, useVoicePtCommands } from './pt/VoiceCoach';
import { holdSeconds } from './coach/voicePt';

/** "How to" button that opens the library entry (demo, steps, mistakes) right inside the session. */
function HowTo({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const [db, setDb] = useState<DbExercise | null | undefined>(undefined);
  const ex = findExercise(name);
  useEffect(() => { if (!ex) loadDb().then((d) => setDb(findDb(name, d) ?? null), () => setDb(null)); }, [ex, name]);
  if (!ex && !db) return null;
  return <><button className="link xl-how" onClick={() => setOpen((v) => !v)}>{open ? 'Hide how-to' : 'How to ▸'}</button>{open && <div style={{ flexBasis: '100%' }}>{ex ? <ExerciseDetail ex={ex} compact /> : db && <DbDetail ex={db} compact />}</div>}</>;
}

export function PtPage() {
  return <><header><h1>PT sessions</h1><a href="#/exercises" className="small">📖 Exercise library</a></header><KeyGate><PtBody /></KeyGate></>;
}

function PtBody() {
  const [pt, setPt] = useState<PtDoc | null>(null);
  const [coach, setCoach] = useState<{ id: string; name: string } | null>(null);
  const [mode, setMode] = useState<'view' | 'choose' | 'build' | 'session'>('view');
  const [tab, setTab] = useState<'plan' | 'progress' | 'muscles' | 'gyms' | 'import'>('plan');
  const [day, setDay] = useState(0);
  const [msg, setMsg] = useState('');
  const reload = () => getPt().then((r) => { setPt(r.pt); setCoach(r.coach); }, (e) => setMsg(e.message));
  useEffect(() => { reload(); }, []);
  if (!pt) return <p className="muted">{msg || 'Loading…'}</p>;
  const plan = pt.plan;
  const meId = currentUser()?.id ?? 'owner';

  // Next day: the one after the last day logged from this plan.
  const nextDay = () => { if (!plan) return 0; const last = [...pt.logs].reverse().find((l) => l.planId === plan.id); const i = last ? plan.days.findIndex((d) => d.name === last.day) : -1; return (i + 1) % plan.days.length; };

  if (mode === 'session' && plan) return <SessionRunner plan={plan} dayIdx={day} logs={pt.logs} gyms={pt.gyms ?? []} onDone={(m) => { setMsg(m); setMode('view'); reload(); }} onCancel={() => setMode('view')} />;
  if (mode === 'build') return <section className="panel"><h3>{plan ? 'Change your plan' : 'Build your plan'}</h3><PlanEditor start={plan} onCancel={() => setMode('view')} onSave={async (p) => { setPt(await setMyPlan(p, 'self')); setMode('view'); setMsg('Plan saved.'); }} /></section>;
  const tabs = (
    <div className="seg">
      {([['plan', 'Plan'], ['progress', 'Progress'], ['muscles', 'Muscle map'], ['gyms', 'My gyms'], ['import', 'Import']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setMode('view'); }}>{l}</button>)}
    </div>
  );
  if (tab === 'progress') return <>{tabs}<ProgressView logs={pt.logs} /></>;
  if (tab === 'muscles') return <>{tabs}<section className="panel"><h3>Muscle map</h3><MuscleMap logs={pt.logs} /></section></>;
  if (tab === 'gyms') return <>{tabs}<GymsEditor gyms={pt.gyms ?? []} onSave={async (g) => { setPt(await setGyms(g)); }} /></>;
  if (tab === 'import') return <>{tabs}<ImportView onDone={(p, m) => { setPt(p); setMsg(m); setTab('progress'); }} />{msg && <p className="toast" onClick={() => setMsg('')}>{msg}</p>}</>;
  if (mode === 'choose' || !plan) return (
    <>
      {tabs}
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
      {tabs}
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
            <tbody>{recent.map((l) => { const s = sessionStats(l); return <tr key={l.at}><td>{new Date(l.at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</td><td>{l.day}{l.source && l.source !== 'web' ? <span className="muted small"> · {l.source === 'watch' ? 'Watch' : l.source === 'phone' ? 'iPhone' : l.source === 'hevy' ? 'Hevy' : 'Strong'}</span> : null}</td><td>{s.done}/{s.total}</td><td>{s.missed || '–'}</td><td>{s.volumeKg ? `${s.volumeKg} kg` : '–'}</td></tr>; })}</tbody>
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


type SetState = { reps: string; kg: string; rpe: string; state: 'todo' | 'done' | 'missed' };
type Effort = 'off' | 'rpe' | 'rir';
const say = (t: string) => { try { if (localStorage.getItem('trainer.voice') === '0' || loadVoicePrefs().on) return; const u = new SpeechSynthesisUtterance(t); u.lang = 'en-GB'; speechSynthesis.speak(u); } catch { /* no voice */ } };
const beep = () => { try { const a = new AudioContext(); const o = a.createOscillator(); o.frequency.value = 880; o.connect(a.destination); o.start(); o.stop(a.currentTime + 0.25); } catch { /* no audio */ } };
const EFFORT_HELP: Record<number, string> = { 10: 'Nothing left', 9: 'One more rep in the tank', 8: 'Two more reps', 7: 'Three more reps', 6: 'Four or more left' };

/** The next set to do: the rest of this exercise first, then the exercises after it, then any left earlier. */
function nextTodo(all: SetState[][], fromXi: number): { xi: number; si: number } | null {
  const order = [...all.keys()].slice(fromXi).concat([...all.keys()].slice(0, fromXi));
  for (const xi of order) { const si = all[xi].findIndex((s) => s.state === 'todo'); if (si >= 0) return { xi, si }; }
  return null;
}

function SessionRunner({ plan, dayIdx, logs, gyms, onDone, onCancel }: { plan: PtPlan; dayIdx: number; logs: SessionLog[]; gyms: Gym[]; onDone: (msg: string) => void; onCancel: () => void }) {
  const day = plan.days[dayIdx];
  const [gymId, setGymId] = useState<string>(() => localStorage.getItem('pt.gym') ?? gyms[0]?.id ?? '');
  const gym = gyms.find((g) => g.id === gymId) ?? null;
  const [names, setNames] = useState<string[]>(() => day.exercises.map((x) => x.name));
  const exAt = (xi: number): PtExercise => ({ ...day.exercises[xi], name: names[xi], ...(names[xi] !== day.exercises[xi].name ? { equip: undefined, kg: undefined } : {}) });
  const fresh = (x: PtExercise, g: Gym | null): SetState[] => { const t = targetFor(x, logs, g); return Array.from({ length: x.sets }, () => ({ reps: t.reps != null ? String(t.reps) : '', kg: t.kg != null ? String(t.kg) : '', rpe: '', state: 'todo' as const })); };
  const [sets, setSets] = useState<SetState[][]>(() => day.exercises.map((x) => fresh(x, gym)));
  const [rest, setRest] = useState<{ until: number; total: number; missed: boolean } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [note, setNote] = useState('');
  const [finished, setFinished] = useState(false);
  const [toast, setToast] = useState('');
  const [effort, setEffort] = useState<Effort>(() => (localStorage.getItem('pt.effort') as Effort) || 'off');
  const [swapFor, setSwapFor] = useState<number | null>(null);
  const [db, setDb] = useState<DbExercise[] | null>(null);
  const started = useRef(new Date().toISOString());
  const [vprefs, setVprefs] = useState(loadVoicePrefs);
  const setsRef = useRef(sets); setsRef.current = sets;
  const lastXi = useRef(0);
  const records = useRef(0);
  const vex = day.exercises.map((_, xi) => {
    const x = exAt(xi); const t = targetFor(x, logs, gym);
    const row = sets[xi].find((q) => q.state === 'todo') ?? sets[xi][0];
    const kg = Number(row?.kg) > 0 ? Number(row.kg) : null;
    const hint = kg ? loadingHint(kg, x.equip ?? guessEquip(x.name), gym, x.name) : '';
    const prev = [...logs].reverse().map((l) => l.exercises.find((e) => e.name.toLowerCase() === x.name.toLowerCase())).find(Boolean) as ExerciseLog | undefined;
    return { name: x.name, sets: x.sets, reps: x.reps, restSec: x.restSec, kg, targetReps: Number(row?.reps) > 0 ? Number(row.reps) : null, loading: hint.startsWith('Lighter') ? '' : hint, note: x.note, why: t.why,
      lastTime: prev ? prev.sets.filter((q) => !q.warmup).map((q) => `${q.reps ?? '?'}${q.kg ? ` at ${q.kg} kg` : ''}${q.missed ? ' (missed)' : ''}`).join(', ') : '' };
  });
  const lastNote = [...logs].reverse().find((l) => l.note)?.note;
  const voice = useVoicePt({ prefs: vprefs, planName: plan.name, dayName: day.name, exercises: vex, lastNote });
  useEffect(() => { if (vprefs.on) void voice.start(); }, [vprefs.on]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { localStorage.setItem('pt.effort', effort); }, [effort]);
  useEffect(() => { if (gymId) localStorage.setItem('pt.gym', gymId); }, [gymId]);

  const changeGym = (id: string) => {
    setGymId(id);
    const g = gyms.find((x) => x.id === id) ?? null;
    setSets((all) => all.map((row, xi) => { const t = targetFor(exAt(xi), logs, g); return row.map((s) => (s.state === 'todo' && t.kg != null ? { ...s, kg: String(t.kg) } : s)); }));
  };

  // Walked into one of your gyms? Pick it.
  useEffect(() => {
    if (!gyms.some((g) => g.lat != null) || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((p) => { const g = gymAt(gyms, { lat: p.coords.latitude, lon: p.coords.longitude }); if (g && g.id !== gymId) { changeGym(g.id); setToast(`You're at ${g.name}: weights set to its kit.`); } }, () => {}, { timeout: 10000, maximumAge: 300000 });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!rest) return;
    const t = setInterval(() => {
      const n = Date.now(); setNow(n);
      const nx = nextTodo(setsRef.current, lastXi.current);
      if (n >= rest.until) { setRest(null); beep(); try { navigator.vibrate?.([200, 100, 200]); } catch { /* none */ } say('Rest over. Next set.'); voice.restOver(nx); }
      else voice.restTick(Math.ceil((rest.until - n) / 1000), rest.total, nx);
    }, 250);
    return () => clearInterval(t);
  }, [rest]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 5000); return () => clearTimeout(t); }, [toast]);
  // Keep the screen awake while training.
  useEffect(() => { let lock: { release: () => Promise<void> } | null = null; (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen').then((l) => { lock = l; }, () => {}); return () => { lock?.release().catch(() => {}); }; }, []);

  const mark = (xi: number, si: number, state: 'done' | 'missed') => {
    const all = setsRef.current;
    const cur = all[xi][si];
    if (!cur || cur.state !== 'todo') return;
    const n = all.map((r) => r.map((s) => ({ ...s })));
    n[xi][si].state = state;
    // After a missed set, suggest about 10% less for the next set of this exercise.
    let nextKg: number | null = null;
    if (state === 'missed' && n[xi][si + 1] && n[xi][si + 1].state === 'todo' && Number(n[xi][si].kg) > 0) { nextKg = Math.round(Number(n[xi][si].kg) * 0.9 * 2) / 2; n[xi][si + 1].kg = String(nextKg); }
    setSets(n); setsRef.current = n;
    let recText: string | null = null;
    if (state === 'done') {
      const rec = isRecord(names[xi], { kg: cur.kg === '' ? null : Number(cur.kg), reps: cur.reps === '' ? null : Number(cur.reps) }, logs);
      if (rec) { records.current++; recText = rec === 'kg' ? `Heaviest yet on ${names[xi]} at ${cur.kg} kilos` : `Best estimated one rep max on ${names[xi]}`; setToast(`New record on ${names[xi]}: ${rec === 'kg' ? `heaviest yet at ${cur.kg} kg` : `best estimated 1-rep max (${cur.reps} × ${cur.kg} kg)`}.`); say('New record!'); }
    }
    const ex = day.exercises[xi];
    const secs = restAfter(ex.restSec, state === 'missed');
    const next = nextTodo(n, xi);
    lastXi.current = next?.xi ?? xi;
    if (secs > 0 && next) { setRest({ until: Date.now() + secs * 1000, total: secs, missed: state === 'missed' }); setNow(Date.now()); }
    else if (!next) setRest(null);
    if (state === 'missed') say(`Missed set. Take ${secs} seconds to recover.`);
    const flat = n.flat(), doneN2 = flat.filter((q) => q.state !== 'todo').length;
    voice.afterSet({ xi, missed: state === 'missed', record: recText, restSec: secs, nextKg, next, doneN: doneN2, total: flat.length });
    if (!next) {
      const vol = flat.reduce((a, q) => a + (q.state === 'done' ? (Number(q.kg) || 0) * (Number(q.reps) || 0) : 0), 0);
      voice.finish({ sets: flat.filter((q) => q.state === 'done').length, missed: flat.filter((q) => q.state === 'missed').length, volumeKg: vol, records: records.current, minutes: Math.max(1, Math.round((Date.now() - Date.parse(started.current)) / 60000)) });
    }
  };
  // Hands-free: what each spoken command does.
  const cmdTarget = () => nextTodo(setsRef.current, lastXi.current);
  const startSetAt = (xi: number, si: number) => { const s = setsRef.current[xi][si]; voice.startSet(xi, Number(s.reps) > 0 ? Number(s.reps) : null, () => mark(xi, si, 'done')); };
  const voiceCmd = useVoicePtCommands(true, vprefs, {
    done: () => { const t = cmdTarget(); if (t) mark(t.xi, t.si, 'done'); },
    missed: () => { const t = cmdTarget(); if (t) mark(t.xi, t.si, 'missed'); },
    skip: () => { if (rest) { setRest(null); voice.restOver(cmdTarget()); } },
    more: () => { if (rest) setRest({ ...rest, until: rest.until + 30000, total: rest.total + 30 }); },
    repeat: () => voice.repeat(),
    next: () => voice.whatsNext(cmdTarget()),
    start: () => { const t = cmdTarget(); if (t && !rest) startSetAt(t.xi, t.si); },
  });
  const upd = (xi: number, si: number, k: 'reps' | 'kg' | 'rpe', v: string) => setSets((all) => all.map((r, i) => (i !== xi ? r : r.map((s, j) => (j !== si ? s : { ...s, [k]: v })))));
  const swapTo = (xi: number, name: string) => {
    const nm = name.trim(); if (!nm) return;
    setNames((n) => n.map((x, i) => (i === xi ? nm : x)));
    const x: PtExercise = { ...day.exercises[xi], name: nm, kg: undefined, equip: undefined };
    setSets((all) => all.map((r, i) => (i !== xi ? r : (() => { const f = fresh(x, gym); return r.map((s, j) => (s.state === 'todo' ? f[j] : s)); })())));
    setSwapFor(null);
  };
  const openSwap = (xi: number) => { setSwapFor(swapFor === xi ? null : xi); if (!db) loadDb().then(setDb, () => setDb([])); };

  const rpeOf = (s: SetState) => { const v = Number(s.rpe); if (!s.rpe || !Number.isFinite(v)) return undefined; return effort === 'rir' ? Math.max(1, 10 - v) : v; };
  const buildLog = (): SessionLog => ({
    at: started.current, planId: plan.id, planName: plan.name, day: day.name, note: note.trim() || undefined, source: 'web', ...(gym ? { gym: gym.name } : {}),
    minutes: Math.max(1, Math.round((Date.now() - Date.parse(started.current)) / 60000)),
    exercises: day.exercises.map((x, xi) => ({ name: names[xi], target: x.reps, ...(names[xi] !== x.name ? { swappedFrom: x.name } : {}), sets: sets[xi].filter((s) => s.state !== 'todo').map((s) => ({ reps: s.reps === '' ? null : Number(s.reps), kg: s.kg === '' ? null : Number(s.kg), done: true, ...(s.state === 'missed' ? { missed: true } : {}), ...(rpeOf(s) ? { rpe: rpeOf(s) } : {}) })) })).filter((e) => e.sets.length),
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
  const liveVol = Math.round(sets.flat().reduce((a, s) => a + (s.state === 'done' ? (Number(s.kg) || 0) * (Number(s.reps) || 0) : 0), 0));
  return (
    <div className="pt-session">
      <section className="panel">
        <div className="row wrap"><h3 style={{ margin: 0 }}>{plan.name}: {day.name}</h3><span style={{ flex: 1 }} /><span className="muted">{doneN}/{total} sets{liveVol ? ` · ${liveVol.toLocaleString('en-GB')} kg` : ''}</span></div>
        <div className="progress"><div style={{ width: `${(100 * doneN) / total}%` }} /></div>
        <div className="row wrap small inline-opts" style={{ marginTop: 8 }}>
          {gyms.length > 0 && <label>Gym <select value={gymId} onChange={(e) => changeGym(e.target.value)}>{gyms.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
          <label>Effort <select value={effort} onChange={(e) => setEffort(e.target.value as Effort)}><option value="off">Off</option><option value="rpe">RPE (1-10)</option><option value="rir">Reps in reserve</option></select></label>
        </div>
        <VoiceSettings prefs={vprefs} onChange={setVprefs} aiState={voice.aiState} />
        {voiceCmd.status === 'listening' && <p className="muted small">🎙 Listening{voiceCmd.heard ? ` · heard “${voiceCmd.heard}”` : ''}</p>}
        {voiceCmd.status === 'error' && <p className="muted small">Microphone blocked, so hands-free is off. Allow the microphone for this site to use it.</p>}
      </section>
      {voice.counting && (
        <div className="rest-timer count">
          <div>{voice.counting.kind === 'hold' ? 'Hold' : `Rep ${voice.counting.n} of ${voice.counting.total}`}</div>
          <div className="big">{voice.counting.kind === 'hold' ? `${voice.counting.n}s` : voice.counting.n}</div>
          <div className="row"><button className="secondary" onClick={() => voice.stopCount()}>Stop counting</button></div>
        </div>
      )}
      {rest && (
        <div className={`rest-timer ${rest.missed ? 'recovery' : ''}`}>
          <div>{rest.missed ? 'Recovery rest' : 'Rest'}</div>
          <div className="big">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</div>
          {rest.missed && <div className="small">Breathe, shake it out. The next set’s weight has been dropped about 10%.</div>}
          <div className="row"><button className="secondary" onClick={() => setRest({ ...rest, until: rest.until + 30000, total: rest.total + 30 })}>+30 s</button><button onClick={() => setRest(null)}>Skip</button></div>
        </div>
      )}
      {day.exercises.map((orig, xi) => {
        const x = exAt(xi);
        const prev = [...logs].reverse().map((l) => l.exercises.find((e) => e.name.toLowerCase() === x.name.toLowerCase())).find(Boolean) as ExerciseLog | undefined;
        const t = targetFor(x, logs, gym);
        const equip = x.equip ?? guessEquip(x.name);
        return (
          <section key={xi} className="panel pt-ex">
            <div className="row wrap"><b>{x.name}</b>{x.name !== orig.name && <span className="muted small">(instead of {orig.name})</span>}<span className="muted small">{x.sets} × {x.reps}{x.note ? ` · ${x.note}` : ''} · rest {x.restSec}s</span><HowTo name={x.name} />
              <button className="link" onClick={() => (orig.alt && x.name === orig.name ? swapTo(xi, orig.alt) : openSwap(xi))}>{orig.alt && x.name === orig.name ? `Machine taken? Use ${orig.alt}` : 'Swap exercise'}</button>
              {x.name !== orig.name && <button className="link" onClick={() => swapTo(xi, orig.name)}>Back to {orig.name}</button>}
            </div>
            {swapFor === xi && (
              <div className="swap-box">
                <p className="muted small">Same main muscle, different kit. Sets and reps stay the same.</p>
                <div className="row wrap">{db === null ? <span className="muted small">Loading…</span> : swapsFor(x.name, db).map((d) => <button key={d.id} className="secondary" onClick={() => swapTo(xi, d.name)}>{d.name}</button>)}</div>
                <form className="row" onSubmit={(e) => { e.preventDefault(); swapTo(xi, (e.currentTarget.elements.namedItem('n') as HTMLInputElement).value); }}><input name="n" placeholder="Or type an exercise" style={{ flex: 1 }} /><button>Use</button></form>
              </div>
            )}
            <div className={`small target ${t.deload ? 'deload' : ''}`}>{(t.kg != null || t.reps != null) && <><b>Target: {[t.kg != null ? `${t.kg} kg` : '', t.reps != null ? `${t.reps} reps` : ''].filter(Boolean).join(' × ')}.</b> </>}<span className="muted">{t.why}</span></div>
            {prev && <div className="muted small">Last time: {prev.sets.filter((s) => !s.warmup).map((s) => `${s.reps ?? '?'}${s.kg ? `@${s.kg}` : ''}${s.missed ? '✗' : ''}`).join(', ')}</div>}
            <table className="sets">
              <thead><tr><th>Set</th><th>Reps</th><th>kg</th>{effort !== 'off' && <th>{effort === 'rpe' ? 'RPE' : 'RIR'}</th>}<th></th></tr></thead>
              <tbody>
                {sets[xi].map((s, si) => {
                  const hint = s.state === 'todo' ? loadingHint(Number(s.kg), equip, gym, x.name) : '';
                  const rv = Number(s.rpe); const asRpe = effort === 'rir' ? 10 - rv : rv;
                  return (
                    <tr key={si} className={s.state}>
                      <td>{si + 1}</td>
                      <td><input inputMode="numeric" value={s.reps} disabled={s.state !== 'todo'} onChange={(e) => upd(xi, si, 'reps', e.target.value)} /></td>
                      <td><input inputMode="decimal" value={s.kg} disabled={s.state !== 'todo'} onChange={(e) => upd(xi, si, 'kg', e.target.value)} />{hint && <div className="plate-hint">{hint}</div>}</td>
                      {effort !== 'off' && <td><select className={`effort e${s.rpe ? Math.round(asRpe) : ''}`} value={s.rpe} onChange={(e) => upd(xi, si, 'rpe', e.target.value)} title={s.rpe ? EFFORT_HELP[Math.round(asRpe)] ?? '' : ''}><option value="">–</option>{(effort === 'rpe' ? [6, 7, 7.5, 8, 8.5, 9, 9.5, 10] : [4, 3, 2, 1, 0]).map((v) => <option key={v} value={v}>{v}</option>)}</select></td>}
                      <td className="row-actions">
                        {s.state === 'todo' ? <>
                          {voice.on && (holdSeconds(x.reps) != null || vprefs.countReps) && si === sets[xi].findIndex((q) => q.state === 'todo') && !voice.counting && <button className="secondary" title={holdSeconds(x.reps) != null ? 'Counts the hold down and ticks it off' : 'Counts your reps out loud'} onClick={() => startSetAt(xi, si)}>▶ {holdSeconds(x.reps) != null ? 'Start hold' : 'Count'}</button>}
                          <button className="primary" onClick={() => mark(xi, si, 'done')}>✓ Done</button>
                          <button className="secondary" onClick={() => mark(xi, si, 'missed')}>✗ Missed</button>
                        </> : <button className="link" onClick={() => setSets((all) => all.map((r, i) => (i !== xi ? r : r.map((q, j) => (j !== si ? q : { ...q, state: 'todo' as const })))))}>{s.state === 'done' ? '✓ done' : '✗ missed'} · undo</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {effort !== 'off' && <p className="muted small">{effort === 'rpe' ? 'RPE 10 = nothing left, 9 = one more rep, 8 = two more.' : 'Reps in reserve: how many more you could have done.'}</p>}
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
      {toast && <p className="toast" onClick={() => setToast('')}>{toast}</p>}
    </div>
  );
}
