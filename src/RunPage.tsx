import { useVoiceCommands } from './voice/commands';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FtmsTreadmill, SimulatedTreadmill, type Treadmill } from './ble/treadmill';
import { HeartRateMonitor } from './ble/heartRate';
import { PLAN_5K } from './sim/plan5k';
import { STAMINA_PLAN, STAMINA_RUN } from './sim/stamina';
import { markDone, planDone as fetchPlan, planDoneLocal, resetPlan } from './plans';
import { WORKOUTS, stepAt, targetSpeed, totalSeconds, type Workout } from './sim/workouts';
import type { Sample } from './fit/exportFit';
import { garminUpload, stravaUpload } from './strava';
import { reportLive, saveWorkout, summarise, withScore } from './activity';
import { scoreRun, type SessionScore } from './coach/score';
import { ScorePanel } from './ui/ScorePanel';
import { WORLD_ROUTES, loadWorldRoute } from './sim/worldRoutes';
import { gradeAt, type Route } from './sim/route';
import { Flyover, type CameraMode } from './ui/Flyover';
import { makeRace, results as raceResults, stepRace, type Placing, type Race } from './sim/race';
import { RaceLive, RacePicker, RaceResults, type RaceChoice } from './ui/RacePanels';
import { say } from './trainer/coach';
import { localWeightKg, runKcalPerMin, stepsPerMin } from './sim/calories';
import { getAppKey } from './strava';
import { healthStates } from './health/api';
import { findPlanned, WEEK_PLAN } from './plan/weekPlan';
import { CoachFeedback, CoachTips } from './ui/CoachTips';
import { hrDrift, shapeRun } from './coach/tips';
import { localZones, saveZones } from './coach/zonesStore';
import { kmhToPace } from './sim/zones';
import { PlayInGame } from './ui/PlayInGame';

type RunState = 'idle' | 'countdown' | 'running' | 'paused' | 'finished';
const FREE: Workout = { id: 'free', name: 'Free run (manual)', kind: 'run', description: 'You set speed and incline with the buttons or keys.', steps: [{ label: 'Free', minutes: 600, speedKmh: 0, inclinePct: 0 }] };

const fmt = (s: number) => { const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${m}:${String(x).padStart(2, '0')}`; };
/** Gait cycles per minute (two steps each) for the runner animation. */
const strideRate = (kmh: number) => (kmh < 0.5 ? 0 : kmh < 7 ? 50 + kmh * 2 : 78 + (kmh - 7) * 1.5);
const pace = (kmh: number) => (kmh < 1 ? '–' : fmt(3600 / kmh));

function loadNum(k: string, d: number) { const v = Number(localStorage.getItem(k)); return Number.isFinite(v) && v > 0 ? v : d; }

export function RunPage() {
  const [tm, setTm] = useState<Treadmill | null>(null);
  const [hrm, setHrm] = useState<HeartRateMonitor | null>(null);
  const [score, setScore] = useState<SessionScore | null>(null);
  const [error, setError] = useState('');
  const [workoutId, setWorkoutId] = useState(() => localStorage.getItem('run.workout') ?? 'walk-easy');
  useEffect(() => { localStorage.setItem('run.workout', workoutId); }, [workoutId]);
  const [intensity, setIntensity] = useState(() => loadNum('runIntensity', 100));
  const [maxSpeed, setMaxSpeed] = useState(() => loadNum('runMaxSpeed', 14));
  const [state, setState] = useState<RunState>('idle');
  const [countdown, setCountdown] = useState(0);
  const [upload, setUpload] = useState<{ state: 'idle' | 'busy' | 'done' | 'error'; text?: string; url?: string | null }>({ state: 'idle' });
  const [routeId, setRouteId] = useState(() => localStorage.getItem('runRoute') ?? '');
  const [route, setRoute] = useState<Route | null>(null);
  const [followHills, setFollowHills] = useState(() => localStorage.getItem('runFollowHills') !== '0');
  const [camera, setCamera] = useState<CameraMode>('chase');
  const [raceChoice, setRaceChoice] = useState<RaceChoice>(() => { try { return { on: false, distanceM: 5000, difficulty: 'matched', size: 5, ...JSON.parse(localStorage.getItem('run.race') ?? '{}') }; } catch { return { on: false, distanceM: 5000, difficulty: 'matched', size: 5 }; } });
  const [racePace, setRacePace] = useState(() => loadNum('run.racePace', 360)); // seconds per km
  useEffect(() => { localStorage.setItem('run.race', JSON.stringify(raceChoice)); localStorage.setItem('run.racePace', String(racePace)); }, [raceChoice, racePace]);
  const raceRef = useRef<Race | null>(null);
  const [raceView, setRaceView] = useState<Race | null>(null);
  const [raceDone, setRaceDone] = useState<Placing[] | null>(null);
  const lastEvent = useRef('');
  useEffect(() => {
    localStorage.setItem('runRoute', routeId);
    if (!routeId) { setRoute(null); return; }
    let live = true;
    loadWorldRoute(routeId).then((r) => { if (live) setRoute(r); }).catch((e) => setError((e as Error).message));
    return () => { live = false; };
  }, [routeId]);
  useEffect(() => { localStorage.setItem('runFollowHills', followHills ? '1' : '0'); }, [followHills]);
  const planned = workoutId.startsWith('wk-') ? findPlanned(workoutId) : undefined;
  const workout = workoutId === 'free' ? FREE : planned?.run ?? WORKOUTS.find((w) => w.id === workoutId) ?? PLAN_5K.find((w) => w.id === workoutId) ?? STAMINA_RUN.find((w) => w.id === workoutId) ?? WORKOUTS[0];
  const [planDone, setPlanDone] = useState(() => planDoneLocal('walk5k'));
  useEffect(() => { void fetchPlan('walk5k').then(setPlanDone); }, []);
  const completePlan = (id: string) => {
    if (id.startsWith('p5k-')) void markDone('walk5k', id).then(setPlanDone);
    if (id.startsWith('st-')) void markDone(STAMINA_PLAN, id);
    if (id.startsWith('wk-')) void markDone(WEEK_PLAN, id);
    // A 30-minute run test sets your threshold pace (about 98% of the 30-minute average).
    const tt = run.current.samples.filter((x) => x.speed > 1.5);
    if (/time trial|run test/i.test(workout.name) && tt.length >= 1500) {
      const kmh = Math.round(((tt.reduce((a, x) => a + x.speed, 0) / tt.length) * 3.6 * 0.98) * 10) / 10;
      void saveZones({ thresholdKmh: kmh }, `30-minute run test: ${kmhToPace(kmh)} /km threshold`);
    }
  };
  const planNext = PLAN_5K.find((w) => !planDone.includes(w.id));
  useEffect(() => { if (workoutId === 'p5k-next') setWorkoutId(planNext?.id ?? 'p5k-1-1'); }, [workoutId, planNext]);

  const live = useRef<{ speed?: number; incline?: number; dist?: number; hr?: number; kcal?: number }>({});
  const weightKg = useRef(localWeightKg());
  useEffect(() => {
    // Use the latest weigh-in if there is one.
    fetch('/api/body', { headers: { 'X-App-Key': getAppKey() } }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      const list = Array.isArray(j) ? j : j?.list ?? j?.weighIns;
      const w = Array.isArray(list) ? list.find((x: { weightKg?: number }) => x?.weightKg) : null;
      if (w?.weightKg) weightKg.current = w.weightKg;
    }).catch(() => {});
  }, []);

  // Steps from the Garmin watch, through Home Assistant (refreshes every few minutes).
  // Garmin count since the start, plus our estimate for the time since Garmin last updated.
  const garmin = useRef({ base: -1, delta: 0, estAt: 0, seen: false });
  const readGarmin = useCallback(async (start: boolean) => {
    try {
      const { sensors } = await healthStates();
      const s = sensors.find((x) => x.id === 'sensor.garmin_connect_steps');
      const n = s ? Number(s.state) : NaN;
      if (!Number.isFinite(n)) return;
      const g = garmin.current;
      if (start || g.base < 0) { garmin.current = { base: n, delta: 0, estAt: run.current.steps, seen: false }; return; }
      if (n < g.base) { g.base = n - g.delta; } // midnight reset
      const d = n - g.base;
      if (d !== g.delta) { g.delta = d; g.estAt = run.current.steps; g.seen = true; }
    } catch { /* Home Assistant not set up: keep the estimate */ }
  }, []);
  useEffect(() => {
    if (state !== 'running') return;
    const id = setInterval(() => void readGarmin(false), 60_000);
    return () => clearInterval(id);
  }, [state, readGarmin]);
  const run = useRef({ elapsed: 0, distance: 0, lastTmDist: -1, samples: [] as Sample[], lastSample: 0, step: -1, adjSpeed: 0, adjIncline: 0, sentSpeed: -1, sentIncline: NaN, climb: 0, kcalEst: 0, tmKcal0: -1, tmKcal: 0, steps: 0 });
  const [view, setView] = useState({ speed: 0, incline: 0, distance: 0, elapsed: 0, hr: 0, targetSpeed: 0, targetIncline: 0, step: -1, remaining: 0, kcal: 0, kcalSource: 'est' as 'est' | 'tm', steps: 0, stepsSource: 'est' as 'est' | 'garmin' });

  useEffect(() => { localStorage.setItem('runIntensity', String(intensity)); localStorage.setItem('runMaxSpeed', String(maxSpeed)); }, [intensity, maxSpeed]);

  const attach = (t: Treadmill) => {
    t.onData = (d) => {
      if (d.speedKmh !== undefined) live.current.speed = d.speedKmh;
      if (d.inclinePct !== undefined) live.current.incline = d.inclinePct;
      if (d.distanceM !== undefined) live.current.dist = d.distanceM;
      if (d.kcal !== undefined) live.current.kcal = d.kcal;
      if (d.heartRate !== undefined && !hrmRef.current) live.current.hr = d.heartRate;
    };
    setTm(t);
  };
  const hrmRef = useRef<HeartRateMonitor | null>(null);
  const connectTreadmill = async () => {
    setError('');
    try { attach(await FtmsTreadmill.connect(() => { setTm(null); setError('Treadmill disconnected'); })); }
    catch (e) { if ((e as Error).name !== 'NotFoundError') setError((e as Error).message); }
  };
  const useSim = () => { tm?.disconnect(); attach(new SimulatedTreadmill()); };
  const connectHr = async () => {
    setError('');
    try {
      const m = await HeartRateMonitor.connect(() => { setHrm(null); hrmRef.current = null; });
      m.onHeartRate = (bpm) => { live.current.hr = bpm; };
      hrmRef.current = m; setHrm(m);
    } catch (e) { if ((e as Error).name !== 'NotFoundError') setError((e as Error).message); }
  };

  const stopBelt = useCallback(() => { tm?.setSpeed(0); tm?.stop(); run.current.sentSpeed = -1; }, [tm]);

  // Emergency stop: Space or Escape stops the belt at any time.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
      if (e.key === ' ' || e.key === 'Escape') { e.preventDefault(); stopBelt(); setState((s) => (s === 'running' || s === 'countdown' ? 'paused' : s)); }
      if (state !== 'running') return;
      const r = run.current;
      if (e.key === 'ArrowUp') r.adjSpeed += 0.5;
      if (e.key === 'ArrowDown') r.adjSpeed -= 0.5;
      if (e.key === 'ArrowRight') r.adjIncline += 1;
      if (e.key === 'ArrowLeft') r.adjIncline -= 1;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stopBelt, state]);

  // Countdown before the belt starts, so you can get into position.
  useEffect(() => {
    if (state !== 'countdown') return;
    if (countdown <= 0) { tm?.start(); setState('running'); return; }
    const id = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [state, countdown, tm]);

  // Workout loop, once a second: work out the targets, send changes, record a sample.
  useEffect(() => {
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now(), dt = Math.min(3, (now - last) / 1000); last = now;
      const r = run.current, L = live.current;
      const at = stepAt(workout, r.elapsed);
      let tSpeed = 0, tIncline = 0;
      if (at) {
        if (at.index !== r.step) { r.step = at.index; if (workout !== FREE) { r.adjSpeed = 0; r.adjIncline = 0; } }
        tSpeed = Math.max(0, Math.min(maxSpeed, targetSpeed(at.step, intensity, maxSpeed) + r.adjSpeed));
        tIncline = (route && followHills ? Math.max(0, Math.round(gradeAt(route, r.distance % route.lengthM) * 2) / 2) : at.step.inclinePct) + r.adjIncline;
        if (tm) { tSpeed = Math.min(tm.speedRange.max, tSpeed); tIncline = Math.min(tm.inclineRange.max, Math.max(tm.inclineRange.min, tIncline)); }
      }
      if (state === 'running') {
        if (tSpeed !== r.sentSpeed) { tm?.setSpeed(tSpeed); r.sentSpeed = tSpeed; }
        if (tIncline !== r.sentIncline) { tm?.setIncline(tIncline); r.sentIncline = tIncline; }
        const speed = L.speed ?? 0;
        r.elapsed += dt;
        // Prefer the treadmill's own distance count; fall back to speed x time.
        if (L.dist !== undefined && r.lastTmDist >= 0 && L.dist >= r.lastTmDist) r.distance += L.dist - r.lastTmDist;
        else if (L.dist === undefined) r.distance += (speed / 3.6) * dt;
        if (L.dist !== undefined) r.lastTmDist = L.dist;
        r.climb += (speed / 3.6) * dt * ((L.incline ?? 0) / 100);
        r.steps += (stepsPerMin(speed) * dt) / 60;
        r.kcalEst += (runKcalPerMin(speed, L.incline ?? 0, weightKg.current) * dt) / 60;
        if (L.kcal !== undefined) { if (r.tmKcal0 < 0) r.tmKcal0 = L.kcal; r.tmKcal = Math.max(0, L.kcal - r.tmKcal0); }
        if (r.elapsed - r.lastSample >= 1) {
          r.lastSample = r.elapsed;
          r.samples.push({ time: new Date(), speed: speed / 3.6, distance: r.distance, altitude: r.climb, heartRate: L.hr === undefined ? undefined : Math.round(L.hr) });
        }
        const race = raceRef.current;
        if (race) {
          stepRace(race, dt, { gradeAt: (d) => (route && followHills ? gradeAt(route, d % route.lengthM) : L.incline ?? 0), me: r.distance, run: { refSpeedKmh: 3600 / racePace } });
          const ev = race.events[race.events.length - 1];
          if (ev && ev.text !== lastEvent.current) { lastEvent.current = ev.text; say(ev.text, { gapMs: 5000 }); }
          if (r.distance >= race.distanceM) {
            stopBelt(); tm?.setIncline(0); setState('finished');
            setRaceDone(raceResults(race, r.elapsed - (r.distance - race.distanceM) / Math.max(0.5, speed / 3.6)));
            saveWorkout(withSteps(summarise('run', `Race ${(race.distanceM / 1000).toFixed(1)} km`, r.samples, r.climb, kcalOf(r)), r));
          }
          setRaceView({ ...race, bots: race.bots.map((b) => ({ ...b })) });
        }
        if (!stepAt(workout, r.elapsed)) { stopBelt(); setState('finished'); if (/^(p5k|st|wk)-/.test(workout.id)) { completePlan(workout.id); say('Session complete. Well done!'); } saveScored(r); }
      }
      reportLive({ kind: 'run', state: state === 'running' || state === 'countdown' ? 'riding' : state, name: route ? `${workout.name} · ${route.name}` : workout.name, elapsedS: r.elapsed, distanceM: r.distance, speedKmh: L.speed ?? 0, hr: L.hr === undefined ? undefined : Math.round(L.hr), inclinePct: L.incline ?? 0 });
      setView({ speed: L.speed ?? 0, incline: L.incline ?? 0, distance: r.distance, elapsed: r.elapsed, hr: Math.round(L.hr ?? 0), targetSpeed: tSpeed, targetIncline: tIncline, step: at?.index ?? -1, remaining: at?.remaining ?? 0, kcal: kcalOf(r), kcalSource: r.tmKcal > 0 ? 'tm' : 'est', steps: Math.round(garmin.current.seen ? garmin.current.delta + (r.steps - garmin.current.estAt) : r.steps), stepsSource: garmin.current.seen ? 'garmin' : 'est' });
    }, 1000);
    return () => clearInterval(id);
  }, [state, workout, intensity, maxSpeed, tm, stopBelt, route, followHills, racePace]);

  function saveScored(r: typeof run.current) {
    const sc = workout !== FREE && r.samples.length >= 60 ? scoreRun(workout, r.samples) : null;
    setScore(sc);
    saveWorkout(withScore(withSteps(summarise('run', workout.name, r.samples, r.climb, kcalOf(r)), r), workout === FREE ? undefined : workout.id, sc));
  }
  const begin = () => {
    if (state === 'idle' || state === 'finished') {
      run.current = { elapsed: 0, distance: 0, lastTmDist: live.current.dist ?? -1, samples: [], lastSample: 0, step: -1, adjSpeed: workout === FREE ? 3 : 0, adjIncline: 0, sentSpeed: -1, sentIncline: NaN, climb: 0, kcalEst: 0, tmKcal0: -1, tmKcal: 0, steps: 0 };
      void readGarmin(true);
      setUpload({ state: 'idle' });
      setRaceDone(null); lastEvent.current = ''; setScore(null);
      raceRef.current = raceChoice.on ? makeRace('run', raceChoice.distanceM, raceChoice.size, raceChoice.difficulty) : null;
      setRaceView(raceRef.current);
    }
    run.current.sentSpeed = -1; run.current.sentIncline = NaN;
    setCountdown(3); setState('countdown');
  };
  const pause = () => { stopBelt(); setState('paused'); };
  const finish = () => { stopBelt(); tm?.setIncline(0); setState('finished');
    if (/^(p5k|st|wk)-/.test(workout.id) && (run.current.elapsed >= totalSeconds(workout) * 0.9 || (workout.id === 'p5k-9-3' && run.current.distance >= 5000))) completePlan(workout.id);
    saveScored(run.current); };
  const voice = useVoiceCommands(state === 'running' || state === 'paused' || state === 'countdown', {
    stop: ['stop', 'emergency'], pause: ['pause', 'hold on'], resume: ['resume', 'go', 'start', 'continue'],
    faster: ['faster', 'speed up'], slower: ['slower', 'slow down'], steeper: ['steeper', 'incline up', 'higher'], flatter: ['flatter', 'incline down', 'lower'], finish: ['finish', 'end workout'],
  }, {
    stop: () => { stopBelt(); setState((s) => (s === 'running' || s === 'countdown' ? 'paused' : s)); },
    pause: () => { if (state === 'running') pause(); },
    resume: () => { if (state === 'paused') begin(); },
    faster: () => { run.current.adjSpeed += 0.5; }, slower: () => { run.current.adjSpeed -= 0.5; },
    steeper: () => { run.current.adjIncline += 1; }, flatter: () => { run.current.adjIncline -= 1; },
    finish: () => { if (state === 'running' || state === 'paused') finish(); },
  });
  useEffect(() => () => saveWorkout(withSteps(summarise('run', 'Treadmill', run.current.samples, run.current.climb, kcalOf(run.current)), run.current)), []);

  const buildFit = async () => (await import('./fit/exportFit')).encodeActivity(run.current.samples, 'running');
  const saveFit = async () => {
    try {
      const url = URL.createObjectURL(new Blob([(await buildFit()) as BlobPart], { type: 'application/vnd.ant.fit' }));
      const a = document.createElement('a'); a.href = url; a.download = `run-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.fit`; a.click(); URL.revokeObjectURL(url);
    } catch (e) { setError((e as Error).message); }
  };
  const uploadToGarmin = async () => {
    setUpload({ state: 'busy', text: 'Uploading to Garmin Connect…' });
    try {
      const r = await garminUpload(await buildFit(), `${workout.name} (treadmill)`);
      setUpload({ state: 'done', text: r.duplicate ? r.status : 'Uploaded to Garmin Connect. It will reach Strava from there.', url: r.url });
    } catch (e) { setUpload({ state: 'error', text: (e as Error).message }); }
  };
  const uploadToStrava = async () => {
    setUpload({ state: 'busy', text: 'Uploading to Strava…' });
    try {
      const r = await stravaUpload(await buildFit(), `${workout.name} (treadmill)`);
      setUpload({ state: 'done', text: r.url ? 'Uploaded to Strava.' : 'Uploaded; Strava is still processing it.', url: r.url });
    } catch (e) { setUpload({ state: 'error', text: (e as Error).message }); }
  };

  const adj = (ds: number, di: number) => { run.current.adjSpeed += ds; run.current.adjIncline += di; };
  const total = workout === FREE ? 0 : totalSeconds(workout);
  const active = state === 'running' || state === 'countdown';
  const next = workout.steps[view.step + 1];

  return (
    <>
      <header>
        <h1>Treadmill</h1>
        {voice.status !== 'off' && <span className={`voice-pill ${voice.status === 'error' ? 'off' : ''}`}>🎙️ {voice.status === 'error' ? 'Microphone blocked' : `Listening${voice.heard ? ` · ${voice.heard}` : ''}`}</span>}
        <div className="devices">
          <span className={`pill ${tm ? 'on' : ''}`}>{tm ? tm.name : 'No treadmill'}</span>
          <button onClick={connectTreadmill}>Connect treadmill</button>
          <button className="secondary" onClick={useSim}>Use simulator</button>
          <span className={`pill ${hrm ? 'on' : ''}`}>{hrm ? hrm.name : 'No HR'}</span>
          <button onClick={connectHr}>Connect heart rate</button>
          <PlayInGame kind="run" chosen={{ run: workout }} />
        </div>
      </header>
      {error && <p className="warn" onClick={() => setError('')}>{error}</p>}
      {tm instanceof FtmsTreadmill && !tm.controllable && <p className="warn">This treadmill shares its data but won't accept speed or incline commands, so set them by hand. The workout still shows the targets.</p>}

      <div className="run-controls">
        {active
          ? <button className="stop" onClick={pause}>STOP belt <small>(Space)</small></button>
          : <button className="go" onClick={begin} disabled={!tm}>{state === 'paused' ? 'Resume' : 'Start'}</button>}
        {(state === 'paused' || state === 'running') && <button className="secondary" onClick={finish}>Finish</button>}
        {state === 'countdown' && <span className="countdown">Starting in {countdown}…</span>}
      </div>

      <div className="metrics">
        <div className="metric big"><span className="label">Speed</span><span className="value">{view.speed.toFixed(1)} <small>km/h</small></span><small>target {view.targetSpeed.toFixed(1)}</small></div>
        <div className="metric big"><span className="label">Incline</span><span className="value">{view.incline.toFixed(1)} <small>%</small></span><small>target {view.targetIncline.toFixed(1)}</small></div>
        <div className="metric"><span className="label">Pace</span><span className="value">{pace(view.speed)} <small>/km</small></span></div>
        <div className="metric"><span className="label">Distance</span><span className="value">{(view.distance / 1000).toFixed(2)} <small>km</small></span></div>
        <div className="metric"><span className="label">Time</span><span className="value">{fmt(view.elapsed)}</span>{total > 0 && <small>of {fmt(total)}</small>}</div>
        <div className="metric"><span className="label">Heart rate</span><span className="value">{view.hr || '–'} <small>bpm</small></span></div>
        <div className="metric"><span className="label">Calories</span><span className="value">{Math.round(view.kcal)} <small>kcal</small></span><small>{view.kcalSource === 'tm' ? 'from treadmill' : 'estimated'}</small></div>
        <div className="metric"><span className="label">Steps</span><span className="value">{view.steps.toLocaleString()}</span><small>{view.stepsSource === 'garmin' ? 'from your Garmin' : `estimated · ${Math.round(stepsPerMin(view.speed))} /min`}</small></div>
      </div>

      {route && (
        <section className="map-wrap">
          <Flyover kind="run" route={route} distance={view.distance % route.lengthM} gradePct={view.incline} mode={camera}
            cadence={state === 'running' ? strideRate(view.speed) : 0} speedMs={state === 'running' ? view.speed / 3.6 : 0} />
          <div className="map-buttons">
            <button className={camera === 'chase' ? '' : 'secondary'} onClick={() => setCamera('chase')}>Chase</button>
            <button className={camera === 'overhead' ? '' : 'secondary'} onClick={() => setCamera('overhead')}>Overhead</button>
          </div>
        </section>
      )}

      {raceView && state !== 'idle' && !raceDone && <RaceLive race={raceView} me={view.distance} />}
      {raceDone && <RaceResults list={raceDone} onClose={() => setRaceDone(null)} />}


      {active || state === 'paused' ? (
        <div className="panel">
          <div className="step-now">
            <div><strong>{workout.steps[view.step]?.label ?? '—'}</strong> {workout !== FREE && <span className="muted">· {fmt(view.remaining)} left</span>}</div>
            {next && workout !== FREE && <div className="muted">Next: {next.label}, {targetSpeed(next, intensity, maxSpeed).toFixed(1)} km/h at {next.inclinePct}%</div>}
          </div>
          <div className="adjust">
            <span>Speed</span><button onClick={() => adj(-0.5, 0)}>−</button><button onClick={() => adj(0.5, 0)}>+</button>
            <span>Incline</span><button onClick={() => adj(0, -1)}>−</button><button onClick={() => adj(0, 1)}>+</button>
            <span className="muted">Arrow keys work too. Changes last until the next step.</span>
          </div>
          {total > 0 && <div className="progress"><div style={{ width: `${Math.min(100, (view.elapsed / total) * 100)}%` }} /></div>}
        </div>
      ) : (
        <div className="panel">
          <label>Workout{' '}
            <select value={workoutId} onChange={(e) => setWorkoutId(e.target.value)} disabled={state !== 'idle' && state !== 'finished'}>
              {planned && <option value={planned.id}>My week: {planned.title}</option>}
              <optgroup label="Walking">{WORKOUTS.filter((w) => w.kind === 'walk').map((w) => <option key={w.id} value={w.id}>{w.name} ({Math.round(totalSeconds(w) / 60)} min)</option>)}</optgroup>
              <optgroup label="Running">{WORKOUTS.filter((w) => w.kind === 'run').map((w) => <option key={w.id} value={w.id}>{w.name} ({Math.round(totalSeconds(w) / 60)} min)</option>)}</optgroup>
              <optgroup label="Walk to 5K plan">{PLAN_5K.map((w) => <option key={w.id} value={w.id}>{planDone.includes(w.id) ? '✓ ' : ''}Week {w.week}, run {w.day} ({Math.round(totalSeconds(w) / 60)} min)</option>)}</optgroup>
              <optgroup label="Stamina 10 plan">{STAMINA_RUN.map((w) => <option key={w.id} value={w.id}>{w.name.replace('Stamina · ', '')} ({Math.round(totalSeconds(w) / 60)} min)</option>)}</optgroup>
              <option value="free">Free run (manual)</option>
            </select>
          </label>
          <p className="muted">{workout.description}</p>
          {workout !== FREE && <CoachTips shape={shapeRun(workout, localZones().thresholdKmh)} />}
          <div className="plan5k">
            <div><strong>Walk to 5K</strong> · {planDone.length} of {PLAN_5K.length} runs done</div>
            <div className="progress"><div style={{ width: `${(planDone.length / PLAN_5K.length) * 100}%` }} /></div>
            {planNext ? (
              <div>Next: <strong>Week {planNext.week}, run {planNext.day}</strong>. {planNext.description.split('. ')[0].replace(/\.$/, '')}.{' '}
                {workoutId !== planNext.id && <button className="secondary" onClick={() => setWorkoutId(planNext.id)}>Choose it</button>}</div>
            ) : <div>Plan complete. You're a 5K runner! 🎉</div>}
            {workout.id.startsWith('p5k-') && <small className="muted">Jog speed is 8 km/h and walks are 5.5 km/h. Use Intensity below to make the whole session faster or slower.</small>}
            {planDone.length > 0 && <button className="link" onClick={() => { if (confirm('Start the 5K plan again from week 1?')) { void resetPlan('walk5k'); setPlanDone([]); } }}>Restart plan</button>}
          </div>
          <div className="adjust">
            <label>Run through{' '}
              <select value={routeId} onChange={(e) => setRouteId(e.target.value)}>
                <option value="">No map</option>
                {WORLD_ROUTES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            {routeId && <label><input type="checkbox" checked={followHills} onChange={(e) => setFollowHills(e.target.checked)} /> Incline follows the route's hills (instead of the workout)</label>}
          </div>
          <div className="adjust">
            <label>Intensity <input type="number" min={50} max={150} step={5} value={intensity} onChange={(e) => setIntensity(+e.target.value || 100)} /> %</label>
            <label>Max speed <input type="number" min={3} max={20} step={0.5} value={maxSpeed} onChange={(e) => setMaxSpeed(+e.target.value || 14)} /> km/h</label>
          </div>
          {workout !== FREE && (
            <table className="steps"><tbody>
              {workout.steps.map((s, i) => <tr key={i}><td>{s.label}</td><td>{s.minutes} min</td><td>{targetSpeed(s, intensity, maxSpeed).toFixed(1)} km/h</td><td>{s.inclinePct}%</td></tr>)}
            </tbody></table>
          )}
          <RacePicker value={raceChoice} onChange={setRaceChoice} disabled={false}
            distances={[1000, 3000, 5000, 10000, 21097].map((m) => ({ m, label: m === 21097 ? 'Half marathon' : `${m / 1000} km` }))}
            extra={<label>Your race pace <input type="text" style={{ width: 70 }} defaultValue={`${Math.floor(racePace / 60)}:${String(racePace % 60).padStart(2, '0')}`}
              onBlur={(e) => { const [m, sec] = e.target.value.split(':').map(Number); const v = m * 60 + (sec || 0); if (v >= 150 && v <= 900) setRacePace(v); }} /> min/km
              <small className="muted">The runners are set around this. Free run lets you pick your own speed.</small></label>} />
          <p className="muted">Safety: wear the treadmill's safety clip. Space or Escape stops the belt from the keyboard, and the treadmill's own stop button always works.</p>
        </div>
      )}

      {state === 'finished' && <ScorePanel score={score} />}
      {state === 'finished' && view.elapsed > 0 && workout !== FREE && <CoachFeedback shape={shapeRun(workout, localZones().thresholdKmh)} done={{ durationS: view.elapsed, plannedS: totalSeconds(workout), avgHr: avgOf(run.current.samples.map((x) => x.heartRate)), hrDriftPct: hrDrift(run.current.samples.map((x) => x.heartRate)) }} />}
      {state === 'finished' && view.elapsed > 0 && (
        <div className="panel">
          <button onClick={saveFit}>Save .FIT</button>{' '}
          <button onClick={uploadToGarmin} disabled={upload.state === 'busy'}>Upload to Garmin</button>{' '}
          <button className="secondary" onClick={uploadToStrava} disabled={upload.state === 'busy'}>Upload to Strava</button>{' '}
          {upload.text && <span className={upload.state === 'error' ? 'warn-text' : 'muted'}>{upload.text} {upload.url && <a href={upload.url} target="_blank" rel="noreferrer">Open</a>}</span>}
        </div>
      )}
    </>
  );
}

/** Treadmill's own count when it sends one, otherwise our estimate. */
function kcalOf(r: { kcalEst: number; tmKcal: number }) { return r.tmKcal > 0 ? r.tmKcal : r.kcalEst; }

function withSteps<T extends { steps?: number } | null>(w: T, r: { steps: number }): T { if (w) w.steps = Math.round(r.steps); return w; }

function avgOf(v: (number | undefined)[]) { const x = v.filter((n): n is number => !!n); return x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : undefined; }
