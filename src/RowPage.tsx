// Rower: any FTMS rowing machine or a Concept2 PM5. Row a river through the game world (or along a real
// route), follow split and stroke-rate workouts, race AI crews, and save to History / Garmin / Strava.
import { useEffect, useRef, useState } from 'react';
import { BleRower, SimulatedRower, splitFromWatts, type Rower } from './ble/rower';
import { HeartRateMonitor } from './ble/heartRate';
import { ROW_WORKOUTS, rowLength, rowStepAt, type RowWorkout } from './sim/rowWorkouts';
import type { Sample } from './fit/exportFit';
import { garminUpload, stravaUpload } from './strava';
import { reportLive, saveWorkout, summarise, withScore } from './activity';
import { scoreRow, type SessionScore } from './coach/score';
import { ScorePanel } from './ui/ScorePanel';
import { WORLD_ROUTES, loadWorldRoute } from './sim/worldRoutes';
import type { Route } from './sim/route';
import { Flyover, type CameraMode, type Other } from './ui/Flyover';
import { makeRace, results as raceResults, stepRace, type Placing, type Race } from './sim/race';
import { RaceLive, RacePicker, RaceResults, type RaceChoice } from './ui/RacePanels';
import { say } from './trainer/coach';
import { localZones, saveZones } from './coach/zonesStore';
import { fmtSplit } from './sim/zones';
import { findPlanned, WEEK_PLAN } from './plan/weekPlan';
import { markDone } from './plans';
import { CoachFeedback, CoachTips } from './ui/CoachTips';
import { hrDrift, shapeRow } from './coach/tips';

type State = 'idle' | 'rowing' | 'paused' | 'finished';
const FREE: RowWorkout = { id: 'free', name: 'Free row', description: 'Row as you like.', steps: [{ label: 'Free row', seconds: 36000, splitPct: 115, spm: 22 }] };
const fmt = (s: number) => { const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${m}:${String(x).padStart(2, '0')}`; };

export function RowPage() {
  const [rower, setRower] = useState<Rower | null>(null);
  const [hrm, setHrm] = useState<HeartRateMonitor | null>(null);
  const [error, setError] = useState('');
  const [workoutId, setWorkoutId] = useState(() => localStorage.getItem('row.workout') ?? 'row-steady');
  useEffect(() => { localStorage.setItem('row.workout', workoutId); }, [workoutId]);
  const planned = workoutId.startsWith('wk-') ? findPlanned(workoutId) : undefined;
  const workout = workoutId === 'free' ? FREE : planned?.row ?? ROW_WORKOUTS.find((w) => w.id === workoutId) ?? ROW_WORKOUTS[0];
  const [split2k, setSplit2k] = useState(() => localZones().split2kS ?? 125);
  const [state, setState] = useState<State>('idle');
  const [routeId, setRouteId] = useState(() => localStorage.getItem('row.route') ?? WORLD_ROUTES[0]?.id ?? '');
  const [route, setRoute] = useState<Route | null>(null);
  const [camera, setCamera] = useState<CameraMode>('chase');
  const [effort, setEffort] = useState(140);
  const [upload, setUpload] = useState<{ state: 'idle' | 'busy' | 'done' | 'error'; text?: string; url?: string | null }>({ state: 'idle' });
  const [raceChoice, setRaceChoice] = useState<RaceChoice>(() => { try { return { on: false, distanceM: 2000, difficulty: 'matched', size: 5, ...JSON.parse(localStorage.getItem('row.race') ?? '{}') }; } catch { return { on: false, distanceM: 2000, difficulty: 'matched', size: 5 }; } });
  useEffect(() => { localStorage.setItem('row.race', JSON.stringify(raceChoice)); }, [raceChoice]);
  const raceRef = useRef<Race | null>(null);
  const [raceView, setRaceView] = useState<Race | null>(null);
  const [raceDone, setRaceDone] = useState<Placing[] | null>(null);
  const lastEvent = useRef('');
  useEffect(() => {
    localStorage.setItem('row.route', routeId);
    if (!routeId) { setRoute(null); return; }
    let ok = true; loadWorldRoute(routeId).then((r) => { if (ok) setRoute(r); }).catch((e) => setError((e as Error).message));
    return () => { ok = false; };
  }, [routeId]);

  const live = useRef<{ spm?: number; strokes?: number; dist?: number; split?: number; power?: number; kcal?: number; hr?: number }>({});
  const hrmRef = useRef<HeartRateMonitor | null>(null);
  const run = useRef({ elapsed: 0, distance: 0, lastDist: -1, samples: [] as Sample[], lastSample: 0, step: -1, strokes0: -1, strokes: 0, kcalEst: 0, kcal0: -1, kcalRower: 0 });
  const [view, setView] = useState({ split: 0, power: 0, spm: 0, distance: 0, elapsed: 0, hr: 0, strokes: 0, kcal: 0, step: -1, remaining: 0, targetSplit: 0, targetSpm: 0 });

  const attach = (r: Rower) => {
    r.onData = (d) => {
      const L = live.current;
      if (d.strokeRate !== undefined) L.spm = d.strokeRate;
      if (d.strokes !== undefined) L.strokes = d.strokes;
      if (d.distanceM !== undefined) L.dist = d.distanceM;
      if (d.splitS !== undefined) L.split = d.splitS;
      if (d.powerW !== undefined) L.power = d.powerW;
      if (d.kcal !== undefined) L.kcal = d.kcal;
      if (d.heartRate !== undefined && !hrmRef.current) L.hr = d.heartRate;
    };
    setRower(r);
  };
  const connect = async () => { setError(''); try { attach(await BleRower.connect(() => { setRower(null); setError('Rower disconnected'); })); } catch (e) { if ((e as Error).name !== 'NotFoundError') setError((e as Error).message); } };
  const useSim = () => { rower?.disconnect(); attach(new SimulatedRower()); };
  const connectHr = async () => { try { const m = await HeartRateMonitor.connect(() => { setHrm(null); hrmRef.current = null; }); m.onHeartRate = (b) => { live.current.hr = b; }; hrmRef.current = m; setHrm(m); } catch (e) { if ((e as Error).name !== 'NotFoundError') setError((e as Error).message); } };
  useEffect(() => { if (rower instanceof SimulatedRower) { rower.effort = state === 'rowing' ? effort : 0; const at = rowStepAt(workout, run.current.elapsed); rower.spm = at?.step.spm ?? 22; } });

  const complete = (id: string) => {
    if (id.startsWith('wk-')) void markDone(WEEK_PLAN, id);
    // A 2K test sets your row zones from the time for the first 2,000 m.
    if (/2K/i.test(workout.name) || workout.id === 'row-2k-test') {
      const s = run.current.samples, i = s.findIndex((x) => x.distance >= 2000);
      const warm = s.findIndex((_x, k) => k > 0 && rowStepAt(workout, k)?.step.label.match(/2K/i));
      if (i > 0) { const from = Math.max(0, warm), t = (s[i].time.getTime() - s[from].time.getTime()) / 1000, d = s[i].distance - s[from].distance; if (d > 1500) { const split = Math.round((t / d) * 500); setSplit2k(split); void saveZones({ split2kS: split }, `2K test: ${fmtSplit(split)} /500 m`); } }
    }
  };
  const [score, setScore] = useState<SessionScore | null>(null);
  const save = () => {
    const sc = workout !== FREE && run.current.samples.length >= 60 ? scoreRow(workout, run.current.samples, split2k) : null;
    if (sc) setScore(sc);
    saveWorkout(withScore(summarise('row', workout.name, run.current.samples, 0, kcalOf(run.current)), workout === FREE ? undefined : workout.id, sc));
  };
  useEffect(() => {
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now(), dt = Math.min(3, (now - last) / 1000); last = now;
      const r = run.current, L = live.current;
      const at = rowStepAt(workout, r.elapsed);
      const tSplit = at ? (split2k * at.step.splitPct) / 100 : 0;
      if (at && at.index !== r.step) { if (r.step >= 0 && workout !== FREE) say(`${at.step.label}. ${at.step.spm} strokes a minute${at.step.splitPct < 125 ? `, split ${fmtSplit(tSplit).replace(':', ' ')}` : ''}.`); r.step = at.index; }
      const split = L.split ?? (L.power ? splitFromWatts(L.power) : 0);
      const speed = split > 0 && (L.spm ?? 0) > 0 ? 500 / split : 0;
      if (state === 'rowing') {
        r.elapsed += dt;
        if (L.dist !== undefined && r.lastDist >= 0 && L.dist >= r.lastDist) r.distance += L.dist - r.lastDist;
        else if (L.dist === undefined) r.distance += speed * dt;
        if (L.dist !== undefined) r.lastDist = L.dist;
        if (L.strokes !== undefined) { if (r.strokes0 < 0) r.strokes0 = L.strokes; r.strokes = L.strokes - r.strokes0; } else r.strokes += ((L.spm ?? 0) * dt) / 60;
        r.kcalEst += ((4 * (L.power ?? 0) + 300) / 3600) * dt * ((L.spm ?? 0) > 0 ? 1 : 0.3);
        if (L.kcal !== undefined) { if (r.kcal0 < 0) r.kcal0 = L.kcal; r.kcalRower = Math.max(0, L.kcal - r.kcal0); }
        if (r.elapsed - r.lastSample >= 1) { r.lastSample = r.elapsed; r.samples.push({ time: new Date(), speed, distance: r.distance, altitude: 0, power: L.power, cadence: L.spm, heartRate: L.hr === undefined ? undefined : Math.round(L.hr) }); }
        const race = raceRef.current;
        if (race) {
          stepRace(race, dt, { gradeAt: () => 0, me: r.distance, run: { refSpeedKmh: (500 / (split2k * 1.04)) * 3.6 } });
          const ev = race.events[race.events.length - 1];
          if (ev && ev.text !== lastEvent.current) { lastEvent.current = ev.text.replace(/attacks/, 'pushes on'); say(lastEvent.current, { gapMs: 5000 }); }
          if (r.distance >= race.distanceM) { setState('finished'); setRaceDone(raceResults(race, r.elapsed)); saveWorkout(summarise('row', `Race ${race.distanceM} m`, r.samples, 0, kcalOf(r))); }
          setRaceView({ ...race, bots: race.bots.map((b) => ({ ...b })) });
        }
        if (!at && !race) { setState('finished'); complete(workout.id); say('Session complete. Well rowed!'); save(); }
      }
      reportLive({ kind: 'row', state: state === 'rowing' ? 'riding' : state, name: workout.name, elapsedS: r.elapsed, distanceM: r.distance, speedKmh: speed * 3.6, hr: L.hr === undefined ? undefined : Math.round(L.hr), power: L.power, cadence: L.spm });
      setView({ split, power: L.power ?? 0, spm: L.spm ?? 0, distance: r.distance, elapsed: r.elapsed, hr: Math.round(L.hr ?? 0), strokes: Math.round(r.strokes), kcal: kcalOf(r), step: at?.index ?? -1, remaining: at?.remaining ?? 0, targetSplit: tSplit, targetSpm: at?.step.spm ?? 0 });
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, workout, split2k]);

  const begin = () => { setScore(null);
    if (state === 'idle' || state === 'finished') {
      run.current = { elapsed: 0, distance: 0, lastDist: live.current.dist ?? -1, samples: [], lastSample: 0, step: -1, strokes0: -1, strokes: 0, kcalEst: 0, kcal0: -1, kcalRower: 0 };
      setUpload({ state: 'idle' }); setRaceDone(null); lastEvent.current = '';
      raceRef.current = raceChoice.on ? makeRace('run', raceChoice.distanceM, raceChoice.size, raceChoice.difficulty) : null;
      setRaceView(raceRef.current);
    }
    setState('rowing');
  };
  const finish = () => { setState('finished'); if (workout !== FREE && run.current.elapsed >= rowLength(workout) * 0.9) complete(workout.id); save(); };
  useEffect(() => () => save(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const buildFit = async () => (await import('./fit/exportFit')).encodeActivity(run.current.samples, 'rowing');
  const doUpload = async (to: 'garmin' | 'strava') => {
    setUpload({ state: 'busy', text: `Uploading to ${to === 'garmin' ? 'Garmin Connect' : 'Strava'}…` });
    try { const r = to === 'garmin' ? await garminUpload(await buildFit(), `${workout.name} (rower)`) : await stravaUpload(await buildFit(), `${workout.name} (rower)`); setUpload({ state: 'done', text: 'Uploaded.', url: r.url }); }
    catch (e) { setUpload({ state: 'error', text: (e as Error).message }); }
  };
  const saveFit = async () => { const url = URL.createObjectURL(new Blob([(await buildFit()) as BlobPart])); const a = document.createElement('a'); a.href = url; a.download = `row-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.fit`; a.click(); URL.revokeObjectURL(url); };

  const others: Other[] = (raceView?.bots ?? []).map((b) => ({ id: b.id, kind: 'row', distance: route ? b.d % route.lengthM : b.d, speedMs: b.v, label: b.name }));
  const shape = workout === FREE ? null : shapeRow(workout);
  const total = workout === FREE ? 0 : rowLength(workout);
  const next = workout.steps[view.step + 1];
  return (
    <>
      <header>
        <h1>Rower</h1>
        <div className="devices">
          <span className={`pill ${rower ? 'on' : ''}`}>{rower ? rower.name : 'No rower'}</span>
          <button onClick={connect}>Connect rower</button>
          <button className="secondary" onClick={useSim}>Use simulator</button>
          <span className={`pill ${hrm ? 'on' : ''}`}>{hrm ? hrm.name : 'No HR'}</span>
          <button onClick={connectHr}>Connect heart rate</button>
        </div>
      </header>
      {error && <p className="warn" onClick={() => setError('')}>{error}</p>}
      <div className="run-controls">
        {state === 'rowing' ? <button className="stop" onClick={() => setState('paused')}>Pause</button> : <button className="go" onClick={begin} disabled={!rower}>{state === 'paused' ? 'Resume' : 'Start'}</button>}
        {(state === 'paused' || state === 'rowing') && <button className="secondary" onClick={finish}>Finish</button>}
        {rower instanceof SimulatedRower && <label>Simulated effort <input type="range" min={0} max={400} value={effort} onChange={(e) => setEffort(+e.target.value)} /> {effort} W</label>}
      </div>
      <div className="metrics">
        <div className="metric big"><span className="label">Split</span><span className="value">{view.split ? fmtSplit(view.split) : '–'} <small>/500 m</small></span>{view.targetSplit > 0 && workout !== FREE && <small>target {fmtSplit(view.targetSplit)}</small>}</div>
        <div className="metric big"><span className="label">Stroke rate</span><span className="value">{Math.round(view.spm)} <small>spm</small></span>{view.targetSpm > 0 && workout !== FREE && <small>target {view.targetSpm}</small>}</div>
        <div className="metric"><span className="label">Power</span><span className="value">{Math.round(view.power)} <small>W</small></span></div>
        <div className="metric"><span className="label">Distance</span><span className="value">{Math.round(view.distance)} <small>m</small></span></div>
        <div className="metric"><span className="label">Time</span><span className="value">{fmt(view.elapsed)}</span>{total > 0 && <small>of {fmt(total)}</small>}</div>
        <div className="metric"><span className="label">Strokes</span><span className="value">{view.strokes}</span></div>
        <div className="metric"><span className="label">Heart rate</span><span className="value">{view.hr || '–'} <small>bpm</small></span></div>
        <div className="metric"><span className="label">Calories</span><span className="value">{Math.round(view.kcal)} <small>kcal</small></span></div>
      </div>
      {route && (
        <section className="map-wrap">
          <Flyover kind="row" route={route} distance={view.distance % route.lengthM} gradePct={0} mode={camera} cadence={state === 'rowing' ? view.spm : 0} speedMs={state === 'rowing' && view.split ? 500 / view.split : 0} others={others} />
          <div className="map-buttons">
            <button className={camera === 'chase' ? '' : 'secondary'} onClick={() => setCamera('chase')}>Chase</button>
            <button className={camera === 'overhead' ? '' : 'secondary'} onClick={() => setCamera('overhead')}>Overhead</button>
          </div>
        </section>
      )}
      {raceView && state !== 'idle' && !raceDone && <RaceLive race={raceView} me={view.distance} />}
      {raceDone && <RaceResults list={raceDone} onClose={() => setRaceDone(null)} />}
      {state === 'rowing' || state === 'paused' ? (
        <div className="panel">
          <div className="step-now">
            <div><strong>{workout.steps[view.step]?.label ?? '—'}</strong> {workout !== FREE && <span className="muted">· {fmt(view.remaining)} left</span>}</div>
            {next && workout !== FREE && <div className="muted">Next: {next.label}, {fmtSplit((split2k * next.splitPct) / 100)} at {next.spm} spm</div>}
          </div>
          {total > 0 && <div className="progress"><div style={{ width: `${Math.min(100, (view.elapsed / total) * 100)}%` }} /></div>}
        </div>
      ) : (
        <div className="panel">
          <label>Workout{' '}
            <select value={workoutId} onChange={(e) => setWorkoutId(e.target.value)}>
              {planned && <option value={planned.id}>My week: {planned.title}</option>}
              {ROW_WORKOUTS.map((w) => <option key={w.id} value={w.id}>{w.name} ({Math.round(rowLength(w) / 60)} min)</option>)}
              <option value="free">Free row</option>
            </select>
          </label>
          <p className="muted">{workout.description}</p>
          <div className="adjust">
            <label>Your 2K split <input type="text" style={{ width: 60 }} defaultValue={fmtSplit(split2k)} onBlur={(e) => { const [m, s] = e.target.value.split(':').map(Number); const v = m * 60 + (s || 0); if (v >= 75 && v <= 240) setSplit2k(v); }} /> /500 m <small className="muted">Targets are set from this; the 2K test updates it.</small></label>
            <label>Row through <select value={routeId} onChange={(e) => setRouteId(e.target.value)}><option value="">No map</option>{WORLD_ROUTES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          </div>
          <p className="muted small">Tip: choose "Game world" in the view menu to row on a river.</p>
          {workout !== FREE && <table className="steps"><tbody>{workout.steps.map((s, i) => <tr key={i}><td>{s.label}</td><td>{fmt(s.seconds)}</td><td>{fmtSplit((split2k * s.splitPct) / 100)} /500 m</td><td>{s.spm} spm</td></tr>)}</tbody></table>}
          <CoachTips shape={shape} />
          <RacePicker value={raceChoice} onChange={setRaceChoice} disabled={false} distances={[500, 1000, 2000, 5000].map((m) => ({ m, label: `${m} m` }))} extra={<small className="muted">Crews are matched to your 2K split.</small>} />
        </div>
      )}
      {state === 'finished' && view.elapsed > 0 && (
        <>
          <ScorePanel score={score} />
          <CoachFeedback shape={shape} done={{ durationS: view.elapsed, plannedS: total || undefined, avgHr: avg(run.current.samples.map((s) => s.heartRate)), hrDriftPct: hrDrift(run.current.samples.map((s) => s.heartRate)) }} />
          <div className="panel">
            <button onClick={() => void saveFit()}>Save .FIT</button>{' '}
            <button onClick={() => void doUpload('garmin')} disabled={upload.state === 'busy'}>Upload to Garmin</button>{' '}
            <button className="secondary" onClick={() => void doUpload('strava')} disabled={upload.state === 'busy'}>Upload to Strava</button>{' '}
            {upload.text && <span className={upload.state === 'error' ? 'warn-text' : 'muted'}>{upload.text} {upload.url && <a href={upload.url} target="_blank" rel="noreferrer">Open</a>}</span>}
          </div>
        </>
      )}
    </>
  );
}

function kcalOf(r: { kcalEst: number; kcalRower: number }) { return r.kcalRower > 0 ? r.kcalRower : r.kcalEst; }
function avg(v: (number | undefined)[]) { const x = v.filter((n): n is number => !!n); return x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : undefined; }
