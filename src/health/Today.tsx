// "Today": readiness, today's suggestion, goals, the weekly review and a mood check-in.
import { useCallback, useEffect, useState } from 'react';
import { api, postOrQueue, type Goal, type Insights, type MoodEntry } from '../api';

const LEVEL_COLOUR: Record<string, string> = { hard: '#3ddc84', steady: '#4f8cff', rest: '#ffb020', unknown: '#9aa4b2' };
const fmt = (v: number, unit: string) => (unit === 'steps' || unit === 'kg' && v >= 1000 ? Math.round(v).toLocaleString('en-GB') : unit === 'h' || unit === 'km' ? v.toFixed(1) : String(Math.round(v * 10) / 10));

function Ring({ pct, colour, size = 76, children }: { pct: number; colour: string; size?: number; children?: React.ReactNode }) {
  const r = size / 2 - 6, c = 2 * Math.PI * r;
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}><circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,.1)" strokeWidth={8} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={colour} strokeWidth={8} fill="none" strokeLinecap="round" strokeDasharray={`${(Math.min(100, pct) / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} /></svg>
      <div className="ring-text">{children}</div>
    </div>
  );
}

export function TodayView() {
  const [data, setData] = useState<Insights | null>(null);
  const [error, setError] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [editGoals, setEditGoals] = useState(false);
  const load = useCallback(() => api<Insights>('/api/insights').then(setData, (e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const genAi = async () => {
    setAiBusy(true); setError('');
    try { const r = await api<{ ai: Insights['ai'] }>('/api/insights/ai', { method: 'POST' }); setData((d) => d && { ...d, ai: r.ai, aiAt: new Date().toISOString() }); }
    catch (e) { setError((e as Error).message); }
    finally { setAiBusy(false); }
  };

  if (error && !data) return <p className="warn">{error}</p>;
  if (!data) return <p className="muted">Loading…</p>;
  const r = data.readiness, sug = r.suggestion;
  const t = data.summary.thisWeek;

  return (
    <div className="today">
      <div className="today-top">
        <div className="panel readiness">
          <h3>Readiness</h3>
          <div className="row">
            <Ring pct={r.score ?? 0} colour={LEVEL_COLOUR[sug.level]} size={110}><b>{r.score ?? '–'}</b></Ring>
            <ul className="parts">{r.parts.length ? r.parts.map((p) => <li key={p.key}><span className="bar"><span style={{ width: `${p.score}%`, background: p.score >= 75 ? '#3ddc84' : p.score >= 50 ? '#4f8cff' : '#ffb020' }} /></span>{p.label}: <span className="muted">{p.note}</span></li>) : <li className="muted">Readiness needs sleep or heart data from Home Assistant, or a check-in below.</li>}</ul>
          </div>
        </div>
        <div className="panel suggestion" style={{ borderColor: LEVEL_COLOUR[sug.level] }}>
          <h3>Today's suggestion</h3>
          <p className="sug-title">{sug.title}</p>
          <p>{sug.text}</p>
          <a className="button primary" href={sug.link}>Start</a>
        </div>
      </div>

      <CheckIn onSaved={load} />

      <div className="panel">
        <div className="detail-head"><h3>Goals</h3><button className="secondary" onClick={() => setEditGoals((v) => !v)}>{editGoals ? 'Done' : 'Edit goals'}</button></div>
        {editGoals ? <GoalEditor goals={data.goals} onSaved={(g) => { setData({ ...data, goals: g }); }} /> : (
          data.goals.length ? <div className="goal-grid">{data.goals.map((g) => <GoalCard key={g.id} g={g} />)}</div>
            : <p className="muted">No goals yet. Click Edit goals to add some: weekly distance, workouts, steps, sleep or a target weight.</p>
        )}
        {data.calorieTarget && <p className="muted small">Suggested daily calories: <b>{data.calorieTarget.toLocaleString('en-GB')} kcal</b>{data.goals.some((g) => g.type === 'weight') ? ', adjusted for your weight goal' : ''}. Updates as your weight changes.</p>}
      </div>

      <div className="panel">
        <div className="detail-head"><h3>This week</h3>
          {data.aiConfigured ? <button className="secondary" onClick={genAi} disabled={aiBusy}>{aiBusy ? 'Writing…' : data.ai ? 'Refresh AI review' : 'AI review'}</button> : <span className="muted small">Add an Anthropic API key on the server for an AI review</span>}
        </div>
        <div className="metrics">
          <div className="metric"><span className="label">Workouts</span><span className="value">{t.sessions}</span></div>
          <div className="metric"><span className="label">Training</span><span className="value">{t.minutes} <small>min</small></span></div>
          {t.steps !== undefined && <div className="metric"><span className="label">Avg steps</span><span className="value">{t.steps.toLocaleString('en-GB')}</span></div>}
          {t.sleepH !== undefined && <div className="metric"><span className="label">Avg sleep</span><span className="value">{t.sleepH} <small>h</small></span></div>}
          {t.rhr !== undefined && <div className="metric"><span className="label">Resting HR</span><span className="value">{t.rhr} <small>bpm</small></span></div>}
          {t.weightKg !== undefined && <div className="metric"><span className="label">Weight</span><span className="value">{t.weightKg} <small>kg</small></span></div>}
        </div>
        <ul className="week-lines">{data.summary.lines.map((l) => <li key={l}>{l}</li>)}</ul>
        {data.ai && (
          <div className="ai-review">
            <h4>{data.ai.headline}</h4>
            <p>{data.ai.summary}</p>
            {data.ai.wins.length > 0 && <><b>Wins</b><ul>{data.ai.wins.map((w) => <li key={w}>{w}</li>)}</ul></>}
            {data.ai.watch.length > 0 && <><b>Keep an eye on</b><ul>{data.ai.watch.map((w) => <li key={w}>{w}</li>)}</ul></>}
            <b>Next week</b><ul>{data.ai.nextWeek.map((w) => <li key={w}>{w}</li>)}</ul>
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
      <Ring pct={p.pct} colour={done ? '#3ddc84' : '#4f8cff'}><b>{Math.round(Math.min(999, p.pct))}%</b></Ring>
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
    <div className="panel checkin">
      <h3>{today ? 'Today’s check-in' : 'How are you today?'}</h3>
      {scale('mood', 'Mood', true)}
      {scale('stress', 'Stress (1 low, 5 high)')}
      {scale('energy', 'Energy')}
      <input placeholder="Note (optional)" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
      <button className="primary" onClick={save}>{today ? 'Update' : 'Save'}</button> {msg && <span className="muted small">{msg}</span>}
      {last14.length > 1 && <div className="mood-strip" title="Mood, last 14 check-ins">{last14.map((m) => <span key={m.time} title={`${new Date(m.time).toLocaleDateString('en-GB')}: mood ${m.mood}, stress ${m.stress}, energy ${m.energy}`}>{FACES[m.mood ?? 3]}</span>)}</div>}
    </div>
  );
}
