// Rower: any FTMS rowing machine or a Concept2 PM5. Three ways to row: a workout (100+ built in, or your own
// from the builder), a distance piece, or a famous course with a finish line. Race AI crews or your own best
// (a ghost), earn levels, challenges and boats, and send rows to Garmin / Strava / the Concept2 Logbook.
import { useEffect, useRef, useState } from 'react';
import { BleRower, SimulatedRower, splitFromWatts, type Rower } from './ble/rower';
import { HeartRateMonitor } from './ble/heartRate';
import { ROW_CATEGORIES, ROW_WORKOUTS, findRowWorkout, rowLength, rowStepAt, type RowWorkout } from './sim/rowWorkouts';
import { ROW_COURSES, courseRoute } from './sim/rowCourses';
import { PB_DISTANCES, fmtTime, ghostAt, loadRowState, pbLabel, pullRowState, recordBests, saveRowState, type RowState } from './sim/rowGame';
import { RowBuilder, RowProgressPanel, RowSyncPanel, loadAutoSend } from './ui/RowExtras';
import { c2Upload } from './concept2';
import type { Sample } from './fit/exportFit';
import { garminUpload, stravaUpload } from './strava';
import { reportLive, saveWorkout, summarise, withScore } from './activity';
import { scoreRow, type SessionScore } from './coach/score';
import { ScorePanel } from './ui/ScorePanel';
import { ROW_ROUTES, loadWorldRoute } from './sim/worldRoutes';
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
import { PlayInGame } from './ui/PlayInGame';

type State = 'idle' | 'rowing' | 'paused' | 'finished';
type Mode = 'workout' | 'distance' | 'course';
const FREE: RowWorkout = { id: 'free', name: 'Free row', description: 'Row as you like.', steps: [{ label: 'Free row', seconds: 36000, splitPct: 115, spm: 22 }] };
const fmt = (s: number) => { const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${m}:${String(x).padStart(2, '0')}`; };

export function RowPage() {
  const [rower, setRower] = useState<Rower | null>(null);
  const [hrm, setHrm] = useState<HeartRateMonitor | null>(null);
  const [error, setError] = useState('');
  const [workoutId, setWorkoutId] = useState(() => localStorage.getItem('row.workout') ?? 'row-steady');
  useEffect(() => { localStorage.setItem('row.workout', workoutId); }, [workoutId]);
  const [rs, setRs] = useState<RowState>(loadRowState);
  useEffect(() => { void pullRowState().then(setRs); }, []);
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('row.mode') as Mode) || 'workout');
  useEffect(() => { localStorage.setItem('row.mode', mode); }, [mode]);
  const [pieceM, setPieceM] = useState(() => +(localStorage.getItem('row.piece') ?? 2000));
  useEffect(() => { localStorage.setItem('row.piece', String(pieceM)); }, [pieceM]);
  const [courseId, setCourseId] = useState(() => localStorage.getItem('row.course') ?? ROW_COURSES[0].id);
  useEffect(() => { localStorage.setItem('row.course', courseId); }, [courseId]);
  const [ghostOn, setGhostOn] = useState(() => localStorage.getItem('row.ghost') !== '0');
  useEffect(() => { localStorage.setItem('row.ghost', ghostOn ? '1' : '0'); }, [ghostOn]);
  const [builder, setBuilder] = useState<{ editing: RowWorkout | null } | null>(null);
  const [category, setCategory] = useState(() => localStorage.getItem('row.category') ?? 'All');
  useEffect(() => { localStorage.setItem('row.category', category); }, [category]);
  const [news, setNews] = useState<string[]>([]);
  const [progressTick, setProgressTick] = useState(0);
  const planned = workoutId.startsWith('wk-') ? findPlanned(workoutId) : undefined;
  const picked = workoutId === 'free' ? FREE : planned?.row ?? findRowWorkout(workoutId, rs.custom) ?? ROW_WORKOUTS[0];
  /** Distance and course rows have a finish line instead of a workout. */
  const course = mode === 'course' ? ROW_COURSES.find((c) => c.id === courseId) ?? ROW_COURSES[0] : null;
  const targetM = mode === 'course' && course ? course.lengthM : mode === 'distance' ? pieceM : 0;
  const workout: RowWorkout = targetM ? { ...FREE, id: course ? `course-${course.id}` : `dist-${pieceM}`, name: course ? course.name : `${pbLabel(`d${pieceM}`)} piece`, description: '' } : picked;
  const freeish = workout === FREE || targetM > 0;
  const bestKey = course ? `course-${course.id}` : mode === 'distance' ? `d${pieceM}` : '';
  const best = bestKey ? rs.bests[bestKey] : undefined;
  const ghost = targetM && ghostOn && best ? best : undefined;
  const [split2k, setSplit2k] = useState(() => localZones().split2kS ?? 125);
  const [state, setState] = useState<State>('idle');
  const [routeId, setRouteId] = useState(() => localStorage.getItem('row.route') ?? ROW_ROUTES[0]?.id ?? '');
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
    if (mode === 'course') { setRoute(courseRoute(courseId)); setError(''); return; }
    if (!routeId) { setRoute(null); return; }
    let ok = true; loadWorldRoute(routeId).then((r) => { if (ok) setRoute(r); }).catch((e) => setError((e as Error).message));
    return () => { ok = false; };
  }, [routeId, mode, courseId]);

  const live = useRef<{ spm?: number; strokes?: number; dist?: number; split?: number; power?: number; kcal?: number; hr?: number }>({});
  const hrmRef = useRef<HeartRateMonitor | null>(null);
  const run = useRef({ elapsed: 0, distance: 0, lastDist: -1, samples: [] as Sample[], trace: [] as { elapsed: number; distance: number }[], lastSample: 0, step: -1, strokes0: -1, strokes: 0, kcalEst: 0, kcal0: -1, kcalRower: 0 });
  const [view, setView] = useState({ split: 0, power: 0, spm: 0, distance: 0, elapsed: 0, hr: 0, strokes: 0, kcal: 0, step: -1, remaining: 0, targetSplit: 0, targetSpm: 0, ghostM: -1 });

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
    const sc = !freeish && run.current.samples.length >= 60 ? scoreRow(workout, run.current.samples, split2k) : null;
    if (sc) setScore(sc);
    const sum = summarise('row', workout.name, run.current.samples, 0, kcalOf(run.current));
    if (sum) sum.strokes = Math.round(run.current.strokes);
    saveWorkout(withScore(sum, workout.id === 'free' ? undefined : workout.id, targetM ? null : sc));
    afterRow();
  };
  /** Personal bests, courses finished, ghost wins, then send the row wherever you chose. Runs once per row. */
  const doneRef = useRef(false);
  const afterRow = () => {
    const r = run.current;
    if (doneRef.current || r.samples.length < 20) return;
    doneRef.current = true;
    const finishedCourse = course && r.distance >= course.lengthM - 1 ? course : null;
    let { state: next, improved } = recordBests(rs, r.trace, finishedCourse?.id);
    const lines = improved.map((x) => `New best ${pbLabel(x.key)}: ${fmtTime(x.seconds)}${x.was ? ` (was ${fmtTime(x.was)})` : ''}`);
    if (finishedCourse) next = { ...next, courses: { ...next.courses, [finishedCourse.id]: (next.courses[finishedCourse.id] ?? 0) + 1 } };
    if (ghost && targetM && r.distance >= targetM - 1 && r.elapsed < ghost.seconds) { next = { ...next, ghostWins: next.ghostWins + 1 }; lines.unshift(`You beat your ghost by ${(ghost.seconds - r.elapsed).toFixed(1)} s!`); }
    setRs(saveRowState(next)); setNews(lines); setProgressTick((x) => x + 1);
    if (lines.length) say(lines[0]);
    const a = loadAutoSend();
    void (async () => {
      const done: string[] = [];
      try { if (a.garmin) { await garminUpload(await buildFit(), `${workout.name} (rower)`); done.push('Garmin'); } } catch (e) { done.push(`Garmin failed: ${(e as Error).message}`); }
      try { if (a.concept2) { await c2Upload(r.samples, { name: workout.name, strokes: Math.round(r.strokes), kcal: Math.round(kcalOf(r)) }); done.push('Concept2'); } } catch (e) { done.push(`Concept2 failed: ${(e as Error).message}`); }
      try { if (a.strava) { await stravaUpload(await buildFit(), `${workout.name} (rower)`); done.push('Strava'); } } catch (e) { done.push(`Strava failed: ${(e as Error).message}`); }
      if (done.length) setUpload({ state: done.some((x) => x.includes('failed')) ? 'error' : 'done', text: `Sent automatically: ${done.join(', ')}.` });
    })();
  };
  useEffect(() => {
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now(), dt = Math.min(3, (now - last) / 1000); last = now;
      const r = run.current, L = live.current;
      const at = rowStepAt(workout, r.elapsed);
      const tSplit = at ? (split2k * at.step.splitPct) / 100 : 0;
      if (at && at.index !== r.step) { if (r.step >= 0 && !freeish) say(`${at.step.label}. ${at.step.spm} strokes a minute${at.step.splitPct < 125 ? `, split ${fmtSplit(tSplit).replace(':', ' ')}` : ''}.`); r.step = at.index; }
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
        if (r.elapsed - r.lastSample >= 1) { r.lastSample = r.elapsed; r.trace.push({ elapsed: r.elapsed, distance: r.distance }); r.samples.push({ time: new Date(), speed, distance: r.distance, altitude: 0, power: L.power, cadence: L.spm, heartRate: L.hr === undefined ? undefined : Math.round(L.hr) }); }
        const race = raceRef.current;
        if (race) {
          stepRace(race, dt, { gradeAt: () => 0, me: r.distance, run: { refSpeedKmh: (500 / (split2k * 1.04)) * 3.6 } });
          const ev = race.events[race.events.length - 1];
          if (ev && ev.text !== lastEvent.current) { lastEvent.current = ev.text.replace(/attacks/, 'pushes on'); say(lastEvent.current, { gapMs: 5000 }); }
          if (r.distance >= race.distanceM) { if (speed > 0) r.elapsed -= (r.distance - race.distanceM) / speed; r.distance = race.distanceM; r.trace.push({ elapsed: r.elapsed, distance: r.distance }); setState('finished'); setRaceDone(raceResults(race, r.elapsed)); if (targetM) save(); else { saveWorkout(summarise('row', `Race ${race.distanceM} m`, r.samples, 0, kcalOf(r))); afterRow(); } }
          setRaceView({ ...race, bots: race.bots.map((b) => ({ ...b })) });
        }
        if (targetM && r.distance >= targetM && !race) { if (speed > 0) r.elapsed -= (r.distance - targetM) / speed; r.distance = targetM; r.trace.push({ elapsed: r.elapsed, distance: targetM }); setState('finished'); say(`Finished in ${fmtTime(r.elapsed).replace(':', ' ')}. Well rowed!`); save(); }
        else if (!targetM && !at && !race) { setState('finished'); complete(workout.id); say('Session complete. Well rowed!'); save(); }
        if (ghost && targetM) {
          const gm = ghostAt(ghost, r.elapsed), k = Math.round(r.elapsed);
          if (k > 0 && k % 60 === 0 && k !== lastGhostCall.current) { lastGhostCall.current = k; const gap = r.distance - gm; say(gap >= 0 ? `${Math.round(gap)} metres up on your best.` : `${Math.round(-gap)} metres down on your best.`, { gapMs: 5000 }); }
        }
      }
      reportLive({ kind: 'row', state: state === 'rowing' ? 'riding' : state, name: workout.name, elapsedS: r.elapsed, distanceM: r.distance, speedKmh: speed * 3.6, hr: L.hr === undefined ? undefined : Math.round(L.hr), power: L.power, cadence: L.spm });
      setView({ ghostM: ghost && targetM ? Math.min(targetM, ghostAt(ghost, r.elapsed)) : -1, split, power: L.power ?? 0, spm: L.spm ?? 0, distance: r.distance, elapsed: r.elapsed, hr: Math.round(L.hr ?? 0), strokes: Math.round(r.strokes), kcal: kcalOf(r), step: at?.index ?? -1, remaining: at?.remaining ?? 0, targetSplit: tSplit, targetSpm: at?.step.spm ?? 0 });
    }, 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, workout.id, split2k, ghost, targetM]);
  const lastGhostCall = useRef(0);

  const begin = () => { setScore(null);
    if (state === 'idle' || state === 'finished') {
      run.current = { elapsed: 0, distance: 0, lastDist: live.current.dist ?? -1, samples: [], trace: [], lastSample: 0, step: -1, strokes0: -1, strokes: 0, kcalEst: 0, kcal0: -1, kcalRower: 0 };
      setUpload({ state: 'idle' }); setRaceDone(null); setNews([]); lastEvent.current = ''; doneRef.current = false; lastGhostCall.current = 0;
      raceRef.current = raceChoice.on ? makeRace('run', targetM || raceChoice.distanceM, raceChoice.size, raceChoice.difficulty) : null;
      setRaceView(raceRef.current);
    }
    setState('rowing');
  };
  const finish = () => { setState('finished'); if (!targetM && !freeish && run.current.elapsed >= rowLength(workout) * 0.9) complete(workout.id); save(); };
  useEffect(() => () => save(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const buildFit = async () => (await import('./fit/exportFit')).encodeActivity(run.current.samples, 'rowing');
  const doUpload = async (to: 'garmin' | 'strava' | 'concept2') => {
    setUpload({ state: 'busy', text: `Uploading to ${{ garmin: 'Garmin Connect', strava: 'Strava', concept2: 'the Concept2 Logbook' }[to]}…` });
    try {
      const r = to === 'garmin' ? await garminUpload(await buildFit(), `${workout.name} (rower)`) : to === 'strava' ? await stravaUpload(await buildFit(), `${workout.name} (rower)`)
        : await c2Upload(run.current.samples, { name: workout.name, strokes: Math.round(run.current.strokes), kcal: Math.round(kcalOf(run.current)) });
      setUpload({ state: 'done', text: 'Uploaded.', url: r.url });
    }
    catch (e) { setUpload({ state: 'error', text: (e as Error).message }); }
  };
  const saveFit = async () => { const url = URL.createObjectURL(new Blob([(await buildFit()) as BlobPart])); const a = document.createElement('a'); a.href = url; a.download = `row-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.fit`; a.click(); URL.revokeObjectURL(url); };

  const wrap = (d: number) => (route ? (targetM && mode === 'course' ? Math.min(d, route.lengthM) : d % route.lengthM) : d);
  const others: Other[] = (raceView?.bots ?? []).map((b) => ({ id: b.id, kind: 'row' as const, distance: wrap(b.d), speedMs: b.v, label: b.name }));
  if (view.ghostM >= 0 && state !== 'idle') others.push({ id: 'ghost', kind: 'row', distance: wrap(view.ghostM), speedMs: view.ghostM < targetM ? targetM / Math.max(1, ghost?.seconds ?? 1) : 0, label: 'Your best' });
  const gapS = ghost && view.ghostM >= 0 && state !== 'idle' ? ghostGapS(ghost.trace, view.elapsed, view.distance) : null;
  const shape = freeish ? null : shapeRow(workout);
  const total = freeish ? 0 : rowLength(workout);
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
          <PlayInGame kind="row" chosen={mode === 'workout' ? { row: picked } : undefined} />
        </div>
      </header>
      {error && <p className="warn" onClick={() => setError('')}>{error}</p>}
      <div className="run-controls">
        {state === 'rowing' ? <button className="stop" onClick={() => setState('paused')}>Pause</button> : <button className="go" onClick={begin} disabled={!rower}>{state === 'paused' ? 'Resume' : 'Start'}</button>}
        {(state === 'paused' || state === 'rowing') && <button className="secondary" onClick={finish}>Finish</button>}
        {rower instanceof SimulatedRower && <label>Simulated effort <input type="range" min={0} max={400} value={effort} onChange={(e) => setEffort(+e.target.value)} /> {effort} W</label>}
      </div>
      <div className="metrics">
        <div className="metric big"><span className="label">Split</span><span className="value">{view.split ? fmtSplit(view.split) : '–'} <small>/500 m</small></span>{view.targetSplit > 0 && !freeish && <small>target {fmtSplit(view.targetSplit)}</small>}</div>
        <div className="metric big"><span className="label">Stroke rate</span><span className="value">{Math.round(view.spm)} <small>spm</small></span>{view.targetSpm > 0 && !freeish && <small>target {view.targetSpm}</small>}</div>
        <div className="metric"><span className="label">Power</span><span className="value">{Math.round(view.power)} <small>W</small></span></div>
        <div className="metric"><span className="label">Distance</span><span className="value">{Math.round(view.distance)} <small>m</small></span>{targetM > 0 && <small>{Math.max(0, Math.round(targetM - view.distance))} m to go</small>}</div>
        {gapS !== null && <div className={`metric big ${gapS >= 0 ? 'ahead' : 'behind'}`}><span className="label">vs your best</span><span className="value">{gapS >= 0 ? '−' : '+'}{Math.abs(gapS).toFixed(1)} <small>s</small></span><small>{Math.round(Math.abs(view.distance - view.ghostM))} m {view.distance >= view.ghostM ? 'ahead' : 'behind'}</small></div>}
        <div className="metric"><span className="label">Time</span><span className="value">{fmt(view.elapsed)}</span>{total > 0 && !targetM && <small>of {fmt(total)}</small>}{best && targetM > 0 && <small>best {fmtTime(best.seconds)}</small>}</div>
        <div className="metric"><span className="label">Strokes</span><span className="value">{view.strokes}</span></div>
        <div className="metric"><span className="label">Heart rate</span><span className="value">{view.hr || '–'} <small>bpm</small></span></div>
        <div className="metric"><span className="label">Calories</span><span className="value">{Math.round(view.kcal)} <small>kcal</small></span></div>
      </div>
      {route && (
        <section className="map-wrap">
          <Flyover kind="row" route={route} distance={wrap(view.distance)} gradePct={0} mode={camera} cadence={state === 'rowing' ? view.spm : 0} speedMs={state === 'rowing' && view.split ? 500 / view.split : 0} others={others} />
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
            {targetM ? <div><strong>{workout.name}</strong> <span className="muted">· {Math.max(0, Math.round(targetM - view.distance))} m to the finish</span></div> : <>
              <div><strong>{workout.steps[view.step]?.label ?? '—'}</strong> {!freeish && <span className="muted">· {fmt(view.remaining)} left</span>}</div>
              {next && !freeish && <div className="muted">Next: {next.label}, {fmtSplit((split2k * next.splitPct) / 100)} at {next.spm} spm</div>}
            </>}
          </div>
          {targetM > 0 ? <div className="progress"><div style={{ width: `${Math.min(100, (view.distance / targetM) * 100)}%` }} /></div> : total > 0 && <div className="progress"><div style={{ width: `${Math.min(100, (view.elapsed / total) * 100)}%` }} /></div>}
        </div>
      ) : (
        <>
        {builder ? <RowBuilder editing={builder.editing} split2k={split2k} state={rs} onClose={() => setBuilder(null)} onSaved={(n, id) => { setRs(n); setBuilder(null); if (id) { setWorkoutId(id); setCategory('My workouts'); } else setWorkoutId(ROW_WORKOUTS[0].id); }} /> : (
        <div className="panel">
          <div className="tabs">
            {([['workout', 'Workout'], ['distance', 'Distance piece'], ['course', 'Famous course']] as const).map(([k, l]) => <button key={k} className={mode === k ? '' : 'secondary'} onClick={() => setMode(k)}>{l}</button>)}
          </div>
          {mode === 'workout' && <>
            <div className="adjust">
              <label>Type <select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="All">All ({ROW_WORKOUTS.length + rs.custom.length})</option>
                {rs.custom.length > 0 && <option value="My workouts">My workouts ({rs.custom.length})</option>}
                {ROW_CATEGORIES.map((c) => <option key={c} value={c}>{c} ({ROW_WORKOUTS.filter((w) => w.category === c).length})</option>)}
              </select></label>
              <label>Workout{' '}
                <select value={workoutId} onChange={(e) => setWorkoutId(e.target.value)}>
                  {planned && <option value={planned.id}>My week: {planned.title}</option>}
                  {(category === 'All' || category === 'My workouts') && rs.custom.length > 0 && <optgroup label="My workouts">{rs.custom.map((w) => <option key={w.id} value={w.id}>{w.name} ({Math.round(rowLength(w) / 60)} min)</option>)}</optgroup>}
                  {ROW_CATEGORIES.filter((c) => category === 'All' || category === c).map((c) => <optgroup key={c} label={c}>{ROW_WORKOUTS.filter((w) => w.category === c).map((w) => <option key={w.id} value={w.id}>{w.name} ({Math.round(rowLength(w) / 60)} min)</option>)}</optgroup>)}
                  {!ROW_WORKOUTS.concat(rs.custom).some((w) => w.id === workoutId && (category === 'All' || w.category === category)) && workoutId !== 'free' && !planned && <option value={workout.id}>{workout.name}</option>}
                  <option value="free">Free row</option>
                </select>
              </label>
              <button className="secondary" onClick={() => setBuilder({ editing: null })}>Build your own</button>
              {workout.custom && <button className="secondary" onClick={() => setBuilder({ editing: workout })}>Edit</button>}
            </div>
            <p className="muted">{workout.description}</p>
          </>}
          {mode === 'distance' && <div className="adjust">
            <label>Distance <select value={pieceM} onChange={(e) => setPieceM(+e.target.value)}>{PB_DISTANCES.map((m) => <option key={m} value={m}>{pbLabel(`d${m}`)}{rs.bests[`d${m}`] ? ` (best ${fmtTime(rs.bests[`d${m}`].seconds)})` : ''}</option>)}</select></label>
            <small className="muted">Row it as fast as you like. Your best times are saved from every row, so any row that passes {pbLabel(`d${pieceM}`)} counts.</small>
          </div>}
          {mode === 'course' && course && <>
            <div className="adjust">
              <label>Course <select value={courseId} onChange={(e) => setCourseId(e.target.value)}>{ROW_COURSES.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.lengthM.toLocaleString()} m){rs.courses[c.id] ? ' ✓' : ''}</option>)}</select></label>
            </div>
            <p className="muted">{course.region}. {course.blurb}{rs.bests[`course-${course.id}`] ? ` Your best: ${fmtTime(rs.bests[`course-${course.id}`].seconds)}.` : ''}</p>
          </>}
          {targetM > 0 && <label className="check"><input type="checkbox" checked={ghostOn && !!best} disabled={!best} onChange={(e) => setGhostOn(e.target.checked)} /> Race your best as a ghost boat {best ? `(${fmtTime(best.seconds)}, ${new Date(best.at).toLocaleDateString()})` : '(row this once to set a time to race)'}</label>}
          <div className="adjust">
            <label>Your 2K split <input type="text" style={{ width: 60 }} defaultValue={fmtSplit(split2k)} onBlur={(e) => { const [m, s] = e.target.value.split(':').map(Number); const v = m * 60 + (s || 0); if (v >= 75 && v <= 240) setSplit2k(v); }} /> /500 m <small className="muted">Targets and AI crews are set from this; the 2K test updates it.</small></label>
            {mode !== 'course' && <label>Row through <select value={routeId} onChange={(e) => setRouteId(e.target.value)}><option value="">No map</option>{ROW_ROUTES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
          </div>
          <p className="muted small">{mode !== 'course' && route?.world ? ROW_ROUTES.find((r) => r.id === routeId)?.blurb : 'Tip: choose "Satellite" in the view menu to see the real river, or "Game world" for a stylised one.'}</p>
          {!freeish && <table className="steps"><tbody>{workout.steps.map((s, i) => <tr key={i}><td>{s.label}</td><td>{fmt(s.seconds)}</td><td>{fmtSplit((split2k * s.splitPct) / 100)} /500 m</td><td>{s.spm} spm</td></tr>)}</tbody></table>}
          <CoachTips shape={shape} />
          <RacePicker value={raceChoice} onChange={setRaceChoice} disabled={false} distances={targetM ? [{ m: targetM, label: `${targetM.toLocaleString()} m (this ${mode === 'course' ? 'course' : 'piece'})` }] : [500, 1000, 2000, 5000].map((m) => ({ m, label: `${m} m` }))} extra={<small className="muted">Crews are matched to your 2K split.</small>} />
        </div>
        )}
        <RowProgressPanel state={rs} refresh={progressTick} onBoat={(id) => setRs(saveRowState({ ...rs, boat: id }))} />
        <RowSyncPanel />
        </>
      )}
      {state === 'finished' && view.elapsed > 0 && (
        <>
          <ScorePanel score={score} />
          <CoachFeedback shape={shape} done={{ durationS: view.elapsed, plannedS: total || undefined, avgHr: avg(run.current.samples.map((s) => s.heartRate)), hrDriftPct: hrDrift(run.current.samples.map((s) => s.heartRate)) }} />
          {news.length > 0 && <div className="panel news">{news.map((n) => <div key={n}>🏅 {n}</div>)}</div>}
          <div className="panel">
            <button onClick={() => void saveFit()}>Save .FIT</button>{' '}
            <button onClick={() => void doUpload('garmin')} disabled={upload.state === 'busy'}>Upload to Garmin</button>{' '}
            <button className="secondary" onClick={() => void doUpload('strava')} disabled={upload.state === 'busy'}>Upload to Strava</button>{' '}
            <button className="secondary" onClick={() => void doUpload('concept2')} disabled={upload.state === 'busy'}>Send to Concept2 Logbook</button>{' '}
            {upload.text && <span className={upload.state === 'error' ? 'warn-text' : 'muted'}>{upload.text} {upload.url && <a href={upload.url} target="_blank" rel="noreferrer">Open</a>}</span>}
          </div>
        </>
      )}
    </>
  );
}

/** Seconds you are ahead (+) or behind (−) your ghost at the same distance. */
function ghostGapS(tr: [number, number][], t: number, d: number) {
  for (let i = 1; i < tr.length; i++) if (tr[i][1] >= d) { const [t0, d0] = tr[i - 1], [t1, d1] = tr[i]; return t0 + ((t1 - t0) * (d - d0)) / Math.max(1e-6, d1 - d0) - t; }
  return tr.length ? tr[tr.length - 1][0] - t : 0;
}

function kcalOf(r: { kcalEst: number; kcalRower: number }) { return r.kcalRower > 0 ? r.kcalRower : r.kcalEst; }
function avg(v: (number | undefined)[]) { const x = v.filter((n): n is number => !!n); return x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : undefined; }
