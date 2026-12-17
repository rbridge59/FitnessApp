// Rower extras: workout builder, rowing level / challenges / badges / boats, and the sync panel.
import { useEffect, useMemo, useState } from 'react';
import type { RowStep, RowWorkout } from '../sim/rowWorkouts';
import { rowLength } from '../sim/rowWorkouts';
import { fmtSplit } from '../sim/zones';
import { currentChallenges, fmtTime, pbLabel, rowingProgress, saveRowState, type RowState } from '../sim/rowGame';
import { fetchWorkouts, type WorkoutSummary } from '../activity';
import { c2ConnectUrl, c2Disconnect, c2Status, c2Weight, type C2Status } from '../concept2';

const fmt = (s: number) => { const m = Math.floor(s / 60), x = Math.round(s % 60); return `${m}:${String(x).padStart(2, '0')}`; };

// ------------------------------------------------------------------ workout builder
type Block = { kind: 'step'; step: RowStep } | { kind: 'repeat'; times: number; steps: RowStep[] };
const newStep = (label = 'Row', seconds = 300, splitPct = 115, spm = 22): RowStep => ({ label, seconds, splitPct, spm });

function toBlocks(w: RowWorkout | null): Block[] {
  if (!w) return [{ kind: 'step', step: newStep('Warm up', 360, 122, 20) }, { kind: 'repeat', times: 4, steps: [newStep('Hard', 240, 103, 26), newStep('Easy', 120, 126, 18)] }, { kind: 'step', step: newStep('Cool down', 240, 128, 18) }];
  return w.steps.map((step) => ({ kind: 'step', step }));
}
const flatten = (b: Block[]) => b.flatMap((x) => (x.kind === 'step' ? [x.step] : Array.from({ length: x.times }, () => x.steps).flat()));

function StepRow({ s, split2k, onChange, onRemove }: { s: RowStep; split2k: number; onChange: (s: RowStep) => void; onRemove?: () => void }) {
  return (
    <div className="build-step">
      <input value={s.label} onChange={(e) => onChange({ ...s, label: e.target.value })} style={{ width: 110 }} aria-label="Step name" />
      <label><input type="number" min={0} max={180} value={Math.floor(s.seconds / 60)} onChange={(e) => onChange({ ...s, seconds: Math.max(5, +e.target.value * 60 + (s.seconds % 60)) })} style={{ width: 52 }} /> min</label>
      <label><input type="number" min={0} max={59} step={5} value={s.seconds % 60} onChange={(e) => onChange({ ...s, seconds: Math.max(5, Math.floor(s.seconds / 60) * 60 + +e.target.value) })} style={{ width: 48 }} /> s</label>
      <label title="Target split as a percentage of your 2K split (100 = 2K pace, higher = easier)"><input type="number" min={80} max={150} value={s.splitPct} onChange={(e) => onChange({ ...s, splitPct: +e.target.value })} style={{ width: 52 }} /> % <small className="muted">{fmtSplit((split2k * s.splitPct) / 100)}</small></label>
      <label><input type="number" min={14} max={40} value={s.spm} onChange={(e) => onChange({ ...s, spm: +e.target.value })} style={{ width: 46 }} /> spm</label>
      {onRemove && <button className="secondary small" onClick={onRemove} title="Remove">✕</button>}
    </div>
  );
}

export function RowBuilder({ editing, split2k, state, onSaved, onClose }: { editing: RowWorkout | null; split2k: number; state: RowState; onSaved: (s: RowState, id: string) => void; onClose: () => void }) {
  const [name, setName] = useState(editing?.name ?? 'My workout');
  const [desc, setDesc] = useState(editing?.description ?? '');
  const [blocks, setBlocks] = useState<Block[]>(() => toBlocks(editing));
  const steps = flatten(blocks);
  const total = rowLength({ id: '', name, description: '', steps });
  const set = (i: number, b: Block) => setBlocks(blocks.map((x, k) => (k === i ? b : x)));
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= blocks.length) return; const c = blocks.slice(); [c[i], c[j]] = [c[j], c[i]]; setBlocks(c); };
  const save = () => {
    const id = editing?.id ?? `row-my-${Date.now().toString(36)}`;
    const w: RowWorkout = { id, name: name.trim() || 'My workout', description: desc.trim() || `${steps.length} steps, ${Math.round(total / 60)} minutes.`, steps, category: 'My workouts', custom: true };
    const custom = [...state.custom.filter((x) => x.id !== id), w];
    onSaved(saveRowState({ ...state, custom }), id);
  };
  const remove = () => { if (!editing) return; onSaved(saveRowState({ ...state, custom: state.custom.filter((x) => x.id !== editing.id) }), ''); };
  return (
    <section className="panel builder">
      <div className="row"><strong>{editing ? 'Edit workout' : 'Build a workout'}</strong> <span className="muted">{steps.length} steps · {fmt(total)}</span></div>
      <label>Name <input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Notes <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What it's for (optional)" style={{ width: '60%' }} /></label>
      <p className="muted small">Split targets are a percentage of your 2K split ({fmtSplit(split2k)}): 100% is 2K pace, 115% is steady, 125% is easy.</p>
      {blocks.map((b, i) => (
        <div key={i} className={`build-block ${b.kind}`}>
          <div className="build-tools">
            <button className="secondary small" onClick={() => move(i, -1)} title="Move up">↑</button>
            <button className="secondary small" onClick={() => move(i, 1)} title="Move down">↓</button>
            <button className="secondary small" onClick={() => setBlocks(blocks.filter((_x, k) => k !== i))} title="Remove">✕</button>
          </div>
          {b.kind === 'step' ? <StepRow s={b.step} split2k={split2k} onChange={(s) => set(i, { kind: 'step', step: s })} /> : (
            <div>
              <label>Repeat <input type="number" min={1} max={40} value={b.times} onChange={(e) => set(i, { ...b, times: Math.max(1, +e.target.value) })} style={{ width: 50 }} /> times</label>
              {b.steps.map((s, k) => <StepRow key={k} s={s} split2k={split2k} onChange={(ns) => set(i, { ...b, steps: b.steps.map((x, j) => (j === k ? ns : x)) })} onRemove={b.steps.length > 1 ? () => set(i, { ...b, steps: b.steps.filter((_x, j) => j !== k) }) : undefined} />)}
              <button className="secondary small" onClick={() => set(i, { ...b, steps: [...b.steps, newStep('Easy', 60, 126, 18)] })}>+ step in repeat</button>
            </div>
          )}
        </div>
      ))}
      <div className="row">
        <button className="secondary" onClick={() => setBlocks([...blocks, { kind: 'step', step: newStep() }])}>+ Step</button>
        <button className="secondary" onClick={() => setBlocks([...blocks, { kind: 'repeat', times: 5, steps: [newStep('Hard', 60, 100, 28), newStep('Easy', 60, 128, 18)] }])}>+ Repeat block</button>
        <span style={{ flex: 1 }} />
        {editing && <button className="secondary" onClick={remove}>Delete</button>}
        <button className="secondary" onClick={onClose}>Cancel</button>
        <button onClick={save} disabled={!steps.length}>Save workout</button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ level, challenges, badges, boats, bests
export function RowProgressPanel({ state, refresh, onBoat }: { state: RowState; refresh: number; onBoat: (id: string) => void }) {
  const [ws, setWs] = useState<WorkoutSummary[] | null>(null);
  const [tab, setTab] = useState<'challenges' | 'badges' | 'boats' | 'bests'>('challenges');
  useEffect(() => { fetchWorkouts(true).then((r) => setWs(r?.workouts ?? []), () => setWs([])); }, [refresh]);
  const p = useMemo(() => rowingProgress(ws ?? [], state), [ws, state]);
  const ch = useMemo(() => currentChallenges(ws ?? []), [ws]);
  const pct = Math.max(0, Math.min(100, ((p.xp - p.levelStartXp) / Math.max(1, p.nextLevelXp - p.levelStartXp)) * 100));
  const bests = Object.values(state.bests).sort((a, b) => (a.key.startsWith('d') && b.key.startsWith('d') ? +a.key.slice(1) - +b.key.slice(1) : a.key.localeCompare(b.key)));
  return (
    <section className="panel badges row-progress">
      <div className="lvl"><strong>Rowing level {p.level}</strong><span className="muted">{p.xp.toLocaleString()} XP · {(p.nextLevelXp - p.xp).toLocaleString()} to level {p.level + 1} · {(p.totalM / 1000).toFixed(1)} km rowed</span></div>
      <div className="bar"><i style={{ width: `${pct}%` }} /></div>
      <div className="tabs">
        {(['challenges', 'badges', 'boats', 'bests'] as const).map((t) => <button key={t} className={tab === t ? '' : 'secondary'} onClick={() => setTab(t)}>{{ challenges: 'Challenges', badges: 'Badges', boats: 'Boats', bests: 'Personal bests' }[t]}</button>)}
      </div>
      {!ws && <p className="muted small">Loading your rows…</p>}
      {tab === 'challenges' && (
        <ul>
          {ch.map((c) => <li key={c.id} className={c.done ? 'earned' : ''}><span className="medal">{c.done ? '✓' : '○'}</span><b>{c.period}: {c.text}</b><small>{c.done ? `Done! +${c.xp} XP` : `${c.unit === 'm' ? `${(c.value / 1000).toFixed(1)} / ${(c.target / 1000).toFixed(c.target >= 10000 ? 0 : 1)} km` : `${c.value} / ${c.target}${c.unit ? ` ${c.unit}` : ''}`} · ${c.xp} XP`}</small></li>)}
        </ul>
      )}
      {tab === 'badges' && (
        <ul>{p.badges.map((b) => <li key={b.id} className={b.earned ? 'earned' : ''} title={b.text}><span className="medal">{b.earned ? '★' : '☆'}</span><b>{b.name}</b><small>{b.earned ? b.text : b.progress ? `${b.text} (${b.progress})` : b.text}</small></li>)}</ul>
      )}
      {tab === 'boats' && (
        <ul className="boats">
          {p.boats.map((b) => (
            <li key={b.id} className={b.unlocked ? 'earned' : ''}>
              <span className="medal hull" style={{ background: `linear-gradient(90deg, #${b.paint.hull.toString(16).padStart(6, '0')} 70%, #${b.paint.blade.toString(16).padStart(6, '0')} 70%)` }} />
              <b>{b.name} {state.boat === b.id && <em className="muted">(in use)</em>}</b>
              <small>{b.unlocked ? (state.boat === b.id ? 'Your boat' : <button className="secondary small" onClick={() => onBoat(b.id)}>Use this boat</button>) : `Locked: ${b.unlock}`}</small>
            </li>
          ))}
        </ul>
      )}
      {tab === 'bests' && (bests.length ? (
        <table className="steps"><tbody>{bests.map((b) => <tr key={b.key}><td>{pbLabel(b.key)}</td><td>{fmtTime(b.seconds)}</td><td>{b.key.startsWith('d') ? `${fmtSplit((b.seconds / +b.key.slice(1)) * 500)} /500 m` : ''}</td><td className="muted">{new Date(b.at).toLocaleDateString()}</td></tr>)}</tbody></table>
      ) : <p className="muted small">Your best times for 500 m, 1K, 2K, 5K, 6K, 10K, the half marathon and each course are saved automatically from every row. Then you can race them as a ghost.</p>)}
    </section>
  );
}

// ------------------------------------------------------------------ sync settings
export interface AutoSend { garmin: boolean; strava: boolean; concept2: boolean }
export const loadAutoSend = (): AutoSend => { try { return { garmin: false, strava: false, concept2: false, ...JSON.parse(localStorage.getItem('row.autosend') ?? '{}') }; } catch { return { garmin: false, strava: false, concept2: false }; } };

export function RowSyncPanel() {
  const [c2, setC2] = useState<C2Status | null>(null);
  const [msg, setMsg] = useState('');
  const [auto, setAuto] = useState<AutoSend>(loadAutoSend);
  const [weight, setWeight] = useState(c2Weight());
  useEffect(() => {
    const p = new URLSearchParams(location.search).get('concept2');
    if (p) { setMsg({ connected: 'Concept2 Logbook connected.', denied: 'Concept2 sign-in was cancelled.', expired: 'Sign-in took too long, try again.' }[p] ?? ''); history.replaceState(null, '', location.pathname + location.hash); }
    c2Status().then(setC2, () => setC2(null));
  }, []);
  const setA = (a: AutoSend) => { setAuto(a); localStorage.setItem('row.autosend', JSON.stringify(a)); };
  return (
    <section className="panel sync">
      <strong>Sync your rows</strong>
      <div className="row">
        <span>Concept2 Logbook: </span>
        {c2?.connected ? <span>connected{c2.user?.name ? ` as ${c2.user.name}` : ''}{c2.server.includes('log-dev') ? ' (test server)' : ''}. <button className="secondary small" onClick={async () => { await c2Disconnect(); setC2(await c2Status()); }}>Disconnect</button></span>
          : c2 && !c2.configured ? <span className="muted">add your Concept2 client ID and secret in Settings first (see docs/rowing.md).</span>
            : c2 ? <button onClick={async () => { try { location.href = (await c2ConnectUrl()).url; } catch (e) { setMsg((e as Error).message); } }}>Connect Concept2 Logbook</button>
              : <span className="muted">sign in to the app to connect.</span>}
        <label>Weight class <select value={weight} onChange={(e) => { setWeight(e.target.value as 'H' | 'L'); localStorage.setItem('c2.weight', e.target.value); }}><option value="H">Heavyweight</option><option value="L">Lightweight</option></select></label>
      </div>
      <div className="row">
        <span>Send every finished row automatically to:</span>
        <label className="check"><input type="checkbox" checked={auto.garmin} onChange={(e) => setA({ ...auto, garmin: e.target.checked })} /> Garmin Connect</label>
        <label className="check"><input type="checkbox" checked={auto.concept2} onChange={(e) => setA({ ...auto, concept2: e.target.checked })} /> Concept2 Logbook</label>
        <label className="check"><input type="checkbox" checked={auto.strava} onChange={(e) => setA({ ...auto, strava: e.target.checked })} /> Strava</label>
      </div>
      <p className="muted small"><b>Apple Health</b> and <b>TrainingPeaks</b> get your rows through Garmin Connect: in the Garmin Connect phone app turn on Apple Health sharing for activities, and in TrainingPeaks connect your Garmin account. Neither offers a way for a web app to send workouts to them directly.</p>
      {msg && <p className="muted">{msg}</p>}
    </section>
  );
}
