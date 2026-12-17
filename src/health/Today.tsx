// "Today": recovery, strain and sleep at a glance, today's plan, nutrition, water and caffeine, vitals,
// the journal check-in, goals and the weekly review.
import { useEffect, useState } from 'react';
import { api, postOrQueue, type Goal, type IllnessCheck, type Insights, type MoodEntry } from '../api';
import type { Sensor } from './api';
import { EnergyCard, HabitsCard, hm, NutritionCard, PILLAR, recoveryColour, recoveryWord, ScoreRing, sleepWord, strainWord, VitalsCard, WeekBars } from './Scores';

const fmt = (v: number, unit: string) => (unit === 'steps' || unit === 'kg' && v >= 1000 ? Math.round(v).toLocaleString('en-GB') : unit === 'h' || unit === 'km' ? v.toFixed(1) : String(Math.round(v * 10) / 10));

export function TodayView({ data, reload, sensors, go }: { data: Insights; reload: () => void; sensors: Sensor[]; go: (tab: 'recovery' | 'strain' | 'sleep' | 'food') => void }) {
  const [error, setError] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [ai, setAi] = useState(data.ai);
  const [goals, setGoals] = useState(data.goals);
  const [editGoals, setEditGoals] = useState(false);
  useEffect(() => { setAi(data.ai); setGoals(data.goals); }, [data]);

  const genAi = async () => {
    setAiBusy(true); setError('');
    try { const r = await api<{ ai: Insights['ai'] }>('/api/insights/ai', { method: 'POST' }); setAi(r.ai); }
    catch (e) { setError((e as Error).message); }
    finally { setAiBusy(false); }
  };

  const sc = data.scores;
  const rec = sc?.recovery.score ?? data.readiness.score;
  const sug = data.readiness.suggestion;
  const t = data.summary.thisWeek;
  const hour = new Date().getHours();

  return (
    <div className="hx-stack">
      <div className="hx-greet">
        <span className="muted">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <h2>{hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}</h2>
      </div>

      {data.illness && data.illness.level !== 'none' && <IllnessCard ill={data.illness} />}

      <div className="hx-trio">
        <button className="hx-pillar" onClick={() => go('recovery')}>
          <ScoreRing value={rec} colour={recoveryColour(rec)} size={132} stroke={11} label="Recovery" />
          <span className="hx-pillar-word" style={{ color: recoveryColour(rec) }}>{recoveryWord(rec)}</span>
        </button>
        <button className="hx-pillar" onClick={() => go('strain')}>
          <ScoreRing value={sc?.strain.score ?? 0} colour={PILLAR.strain} size={132} stroke={11} label="Strain" band={sc?.strain.target} />
          <span className="hx-pillar-word" style={{ color: PILLAR.strain }}>{sc ? `${strainWord(sc.strain.score)} · aim ${sc.strain.target.low}–${sc.strain.target.high}` : 'Strain'}</span>
        </button>
        <button className="hx-pillar" onClick={() => go('sleep')}>
          <ScoreRing value={sc?.sleep.score} colour={PILLAR.sleep} size={132} stroke={11} label="Sleep" />
          <span className="hx-pillar-word" style={{ color: PILLAR.sleep }}>{sc?.sleep.hours !== undefined ? `${hm(sc.sleep.hours)} of ${hm(sc.sleep.needH)}` : sleepWord(sc?.sleep.score)}</span>
        </button>
      </div>

      <div className="hx-card hx-suggest" style={{ '--glow': recoveryColour(rec) } as React.CSSProperties}>
        <div>
          <span className="hx-eyebrow">Today's plan</span>
          <h3>{sug.title}</h3>
          <p className="muted">{sug.text}</p>
        </div>
        <a className="hx-cta" href={sug.link}>Start</a>
      </div>

      <div className="hx-grid">
        <NutritionCard target={data.calorieTarget} />
        <HabitsCard />
        <EnergyCard sensors={sensors} />
      </div>

      {sc && <VitalsCard vitals={sc.vitals} />}

      <CheckIn onSaved={reload} />

      <div className="hx-card">
        <div className="hx-card-head"><h3>Goals</h3><button className="hx-ghost" onClick={() => setEditGoals((v) => !v)}>{editGoals ? 'Done' : 'Edit goals'}</button></div>
        {editGoals ? <GoalEditor goals={goals} onSaved={setGoals} /> : (
          goals.length ? <div className="goal-grid">{goals.map((g) => <GoalCard key={g.id} g={g} />)}</div>
            : <p className="muted">No goals yet. Click Edit goals to add some: weekly distance, workouts, steps, sleep or a target weight.</p>
        )}
        {data.calorieTarget && <p className="muted small">Suggested daily calories: <b>{data.calorieTarget.toLocaleString('en-GB')} kcal</b>{goals.some((g) => g.type === 'weight') ? ', adjusted for your weight goal' : ''}. Updates as your weight changes.</p>}
      </div>

      <div className="hx-card">
        <div className="hx-card-head"><h3>This week</h3>
          {data.aiConfigured ? <button className="hx-ghost" onClick={genAi} disabled={aiBusy}>{aiBusy ? 'Writing…' : ai ? 'Refresh AI review' : 'AI review'}</button> : <span className="muted small">Add an Anthropic API key on the server for an AI review</span>}
        </div>
        <div className="hx-stats">
          <div><span>Workouts</span><b>{t.sessions}</b></div>
          <div><span>Training</span><b>{t.minutes} <small>min</small></b></div>
          {t.steps !== undefined && <div><span>Avg steps</span><b>{t.steps.toLocaleString('en-GB')}</b></div>}
          {t.sleepH !== undefined && <div><span>Avg sleep</span><b>{t.sleepH} <small>h</small></b></div>}
          {t.rhr !== undefined && <div><span>Resting HR</span><b>{t.rhr} <small>bpm</small></b></div>}
          {t.weightKg !== undefined && <div><span>Weight</span><b>{t.weightKg} <small>kg</small></b></div>}
        </div>
        {sc && <WeekBars history={sc.history.slice(-7)} field="recovery" colour={recoveryColour} />}
        <ul className="week-lines">{data.summary.lines.map((l) => <li key={l}>{l}</li>)}</ul>
        {ai && (
          <div className="ai-review">
            <h4>{ai.headline}</h4>
            <p>{ai.summary}</p>
            {ai.wins.length > 0 && <><b>Wins</b><ul>{ai.wins.map((w) => <li key={w}>{w}</li>)}</ul></>}
            {ai.watch.length > 0 && <><b>Keep an eye on</b><ul>{ai.watch.map((w) => <li key={w}>{w}</li>)}</ul></>}
            <b>Next week</b><ul>{ai.nextWeek.map((w) => <li key={w}>{w}</li>)}</ul>
            <p className="muted small">AI-written from your numbers. Not medical advice.</p>
          </div>
        )}
        {error && <p className="warn">{error}</p>}
      </div>
    </div>
  );
}

function GoalCard({ g }: { g: Goal }) {
  const p = g.progress ?? { current: 0, pct: 0 };
  const done = p.pct >= 100;
  const last = g.history?.at(-1);
  return (
    <div className="goal-card">
      <ScoreRing value={Math.min(999, p.pct)} colour={done ? PILLAR.recovery : '#5aa2ff'} size={76} stroke={8} />
      <div>
        <div className="goal-label">{g.label}</div>
        <div>{fmt(p.current, g.unit ?? '')} / {fmt(g.target, g.unit ?? '')} {g.unit}{g.period === 'week' ? ' this week' : ''}</div>
        {g.type === 'weight' && p.trendKgPerWeek !== undefined && <div className="muted small">Trend {p.trendKgPerWeek > 0 ? '+' : ''}{p.trendKgPerWeek} kg/week</div>}
        {g.adaptive && last && <div className="muted small">Adaptive: last week {last.pct}% → now {g.target}</div>}
      </div>
    </div>
  );
}

const TYPES: [string, string, number][] = [
  ['bike_km', 'Cycling distance per week (km)', 60], ['run_km', 'Running/walking distance per week (km)', 15], ['sessions', 'Workouts per week', 4],
  ['active_min', 'Training minutes per week', 180], ['strength_kg', 'Weight lifted per week (kg)', 5000], ['steps', 'Average daily steps', 8000],
  ['sleep_h', 'Average sleep (hours)', 7.5], ['weight', 'Target body weight (kg)', 85],
];
function GoalEditor({ goals, onSaved }: { goals: Goal[]; onSaved: (g: Goal[]) => void }) {
  const [list, setList] = useState<Goal[]>(goals);
  const [msg, setMsg] = useState('');
  const save = async () => {
    try { const r = await api<{ goals: Goal[] }>('/api/goals', { method: 'PUT', body: { goals: list.map(({ id, type, target, adaptive, startKg, created, history, adaptedFor }: Goal & { created?: string; adaptedFor?: number }) => ({ id, type, target, adaptive, startKg, created, history, adaptedFor })) } }); onSaved(r.goals); setMsg('Saved.'); }
    catch (e) { setMsg((e as Error).message); }
  };
  const unused = TYPES.filter(([t]) => !list.some((g) => g.type === t));
  return (
    <div className="goal-editor">
      {list.map((g, i) => (
        <div key={g.id} className="row">
          <span className="grow">{TYPES.find((t) => t[0] === g.type)?.[1]}</span>
          <input type="number" step="any" value={g.target} onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, target: Number(e.target.value) } : x)))} />
          {g.type !== 'weight' && <label className="check"><input type="checkbox" checked={!!g.adaptive} onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, adaptive: e.target.checked } : x)))} /> Adaptive</label>}
          <button className="secondary" onClick={() => setList(list.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      {unused.length > 0 && <div className="row">
        <select id="newgoal" defaultValue="">{[<option key="" value="" disabled>Add a goal…</option>, ...unused.map(([t, l]) => <option key={t} value={t}>{l}</option>)]}</select>
        <button className="secondary" onClick={() => { const sel = document.getElementById('newgoal') as HTMLSelectElement; const t = TYPES.find((x) => x[0] === sel.value); if (t) setList([...list, { id: `${t[0]}-${Date.now()}`, type: t[0], target: t[2], adaptive: t[0] !== 'weight' }]); }}>Add</button>
      </div>}
      <p className="muted small">Adaptive goals go up 5% after a week you beat them, and down 5% after a week under 60%.</p>
      <button className="primary" onClick={save}>Save goals</button> {msg && <span className="muted">{msg}</span>}
    </div>
  );
}

const FACES = ['', '😞', '🙁', '😐', '🙂', '😄'];
function CheckIn({ onSaved }: { onSaved: () => void }) {
  const [today, setToday] = useState<MoodEntry | null>(null);
  const [v, setV] = useState({ mood: 3, stress: 3, energy: 3, note: '' });
  const [msg, setMsg] = useState('');
  const [history, setHistory] = useState<MoodEntry[]>([]);
  useEffect(() => {
    api<{ entries: MoodEntry[] }>('/api/log/mood?days=30').then((r) => {
      setHistory(r.entries);
      const t = r.entries.find((e) => new Date(e.time).toDateString() === new Date().toDateString());
      if (t) { setToday(t); setV({ mood: t.mood ?? 3, stress: t.stress ?? 3, energy: t.energy ?? 3, note: t.note ?? '' }); }
    }, () => {});
  }, []);
  const save = async () => {
    const e = { ...v, time: today?.time ?? new Date().toISOString() };
    const r = await postOrQueue('/api/log/mood', e);
    setToday(e); setMsg(r === 'queued' ? 'Saved on this device; it will sync when the server is back.' : 'Saved.');
    setHistory([e, ...history.filter((h) => h.time !== e.time)]);
    onSaved();
  };
  const scale = (k: 'mood' | 'stress' | 'energy', label: string, faces = false) => (
    <div className="scale"><span>{label}</span>{[1, 2, 3, 4, 5].map((n) => <button key={n} className={v[k] === n ? 'on' : 'secondary'} onClick={() => setV({ ...v, [k]: n })}>{faces ? FACES[n] : n}</button>)}</div>
  );
  const last14 = [...history].sort((a, b) => a.time.localeCompare(b.time)).slice(-14);
  return (
    <div className="hx-card checkin">
      <h3>Journal · {today ? 'today’s check-in' : 'how are you today?'}</h3>
      {scale('mood', 'Mood', true)}
      {scale('stress', 'Stress (1 low, 5 high)')}
      {scale('energy', 'Energy')}
      <input placeholder="Note (optional)" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
      <button className="primary" onClick={save}>{today ? 'Update' : 'Save'}</button> {msg && <span className="muted small">{msg}</span>}
      {last14.length > 1 && <div className="mood-strip" title="Mood, last 14 check-ins">{last14.map((m) => <span key={m.time} title={`${new Date(m.time).toLocaleDateString('en-GB')}: mood ${m.mood}, stress ${m.stress}, energy ${m.energy}`}>{FACES[m.mood ?? 3]}</span>)}</div>}
    </div>
  );
}

/** Early warning when several overnight numbers are off your usual at once. */
export function IllnessCard({ ill }: { ill: IllnessCheck }) {
  const warn = ill.level === 'warning';
  return (
    <div className={`hx-card ill-card ${warn ? 'ill-warn' : 'ill-watch'}`} role="status">
      <span className="hx-eyebrow">{warn ? '🤒 Early warning' : '👀 Worth watching'}</span>
      <h3>{warn ? 'You may be coming down with something' : 'A couple of early signs'}</h3>
      <p className="muted">{ill.headline}</p>
      <ul className="ill-list">{ill.signals.map((s) => <li key={s.key}>{s.note}</li>)}</ul>
      {ill.advice && <p><b>{ill.advice}</b></p>}
      <p className="muted small">Based on your own usual over the last month. It's a nudge to take care, not a diagnosis.</p>
    </div>
  );
}
