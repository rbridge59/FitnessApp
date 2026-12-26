import { STAMINA_BIKE, STAMINA_PLAN } from './sim/stamina';
import { markDone } from './plans';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FtmsTrainer, type BikeData, type Trainer } from './ble/ftms';
import { HeartRateMonitor } from './ble/heartRate';
import { SimulatedTrainer, simulatedHeartRate } from './sim/simulatedTrainer';
import { BUILT_IN_ROUTES, elevationAt, gradeAt, parseFit, parseGpx, positionAt, type Route } from './sim/route';
import { DEFAULT_RIDER, stepSpeed, type RiderSetup } from './sim/physics';
import type { Sample } from './fit/exportFit';
import { ElevationProfile } from './ui/ElevationProfile';
import { Flyover, type CameraMode } from './ui/Flyover';
import { WORLD_ROUTES, loadWorldRoute } from './sim/worldRoutes';
import { StravaPanel } from './ui/StravaPanel';
import { ControllersPanel } from './ui/ControllersPanel';
import { GEAR_COUNT, NEUTRAL_GEAR, gearFactor, resistanceForGear } from './sim/gears';
import { stravaUpload, type StravaStatus, garminUpload } from './strava';
import { reportLive, saveWorkout, summarise, withScore } from './activity';
import { scoreBike, type SessionScore } from './coach/score';
import { ScorePanel } from './ui/ScorePanel';
import { WPrimeGauge } from './ui/WPrimeGauge';
import { localWprime, setLocalWprime, stepWbal, suggestWprime, wbalSeries } from './sim/wbal';
import { BIKE_WORKOUTS, ftpFromRamp, targetAt, type TargetNow } from './sim/bikeWorkouts';
import { ghostDistance, ghostGap, loadGhost, offerGhost, type Ghost } from './sim/ghosts';
import { BadgesPanel, PACE_PARTNERS, PartnersPicker, RaceBoard, WorkoutHud, WorkoutPicker, type Racer } from './ui/TrainingPanels';
import { api, type Profile } from './api';
import { inDraft, makeRace, results as raceResults, stepRace, type Placing, type Race } from './sim/race';
import { RaceLive, RacePicker, RaceResults, type RaceChoice } from './ui/RacePanels';
import { getAppKey } from './strava';
import { findPlanned, WEEK_PLAN } from './plan/weekPlan';
import { CoachFeedback, CoachTips } from './ui/CoachTips';
import { hrDrift, shapeBike } from './coach/tips';
import { PlayInGame } from './ui/PlayInGame';
import './index.css';

type RideState = 'idle' | 'riding' | 'paused' | 'finished';

const fmtTime = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`;
};

export default function App() {
  const [trainer, setTrainer] = useState<Trainer | null>(null);
  const [hrm, setHrm] = useState<HeartRateMonitor | null>(null);
  const [error, setError] = useState('');
  const [routes, setRoutes] = useState<Route[]>(BUILT_IN_ROUTES);
  const [route, setRoute] = useState<Route>(BUILT_IN_ROUTES[1]);
  const [routeKey, setRouteKey] = useState('b:1');
  const [routeLoading, setRouteLoading] = useState('');
  const [rider, setRider] = useState<RiderSetup>(() => {
    const saved = localStorage.getItem('rider');
    return saved ? { ...DEFAULT_RIDER, ...JSON.parse(saved) } : DEFAULT_RIDER;
  });
  const [difficulty, setDifficulty] = useState(100);
  const [simPower, setSimPower] = useState(180);
  const [state, setState] = useState<RideState>('idle');
  const [camera, setCamera] = useState<CameraMode>('chase');
  const [gear, setGear] = useState(NEUTRAL_GEAR);
  const shift = useCallback((d: number) => setGear((g) => Math.min(GEAR_COUNT, Math.max(1, g + d))), []);
  const [strava, setStrava] = useState<StravaStatus | null>(null);
  const [upload, setUpload] = useState<{ state: 'idle' | 'busy' | 'done' | 'error'; text?: string; url?: string | null }>({ state: 'idle' });
  const hasMap = route.points[0].lat !== undefined;

  // Structured workouts, ERG and FTP.
  const [workoutId, setWorkoutId] = useState(() => localStorage.getItem('bike.workout') ?? '');
  const [raceChoice, setRaceChoice] = useState<RaceChoice>(() => { try { return { on: false, distanceM: 10000, difficulty: 'matched', size: 5, ...JSON.parse(localStorage.getItem('bike.race') ?? '{}') }; } catch { return { on: false, distanceM: 10000, difficulty: 'matched', size: 5 }; } });
  useEffect(() => { localStorage.setItem('bike.race', JSON.stringify(raceChoice)); }, [raceChoice]);
  const raceRef = useRef<Race | null>(null);
  const [raceView, setRaceView] = useState<Race | null>(null);
  const [raceDone, setRaceDone] = useState<Placing[] | null>(null);
  const [drafting, setDrafting] = useState(false);
  const workout = raceChoice.on ? undefined : BIKE_WORKOUTS.find((w) => w.id === workoutId) ?? STAMINA_BIKE.find((w) => w.id === workoutId) ?? (workoutId.startsWith('wk-') ? findPlanned(workoutId)?.bike : undefined);
  const lapping = !!workout || raceChoice.on;
  const [erg, setErg] = useState(() => localStorage.getItem('bike.erg') !== '0');
  const [ftp, setFtpState] = useState(() => +(localStorage.getItem('bike.ftp') ?? 0) || 200);
  const [ftpHistory, setFtpHistory] = useState<number[]>(() => { try { return JSON.parse(localStorage.getItem('bike.ftpHistory') ?? '[]'); } catch { return []; } });
  const [target, setTarget] = useState<TargetNow | null>(null);
  const [rampResult, setRampResult] = useState<number | null>(null);
  const [badgeRefresh, setBadgeRefresh] = useState(0);
  const [note, setNote] = useState('');
  const setFtp = (n: number) => { setFtpState(n); localStorage.setItem('bike.ftp', String(n)); };
  useEffect(() => { localStorage.setItem('bike.workout', workoutId); localStorage.setItem('bike.erg', erg ? '1' : '0'); }, [workoutId, erg]);
  // Take FTP from the profile on the server, if there is one.
  useEffect(() => {
    if (!getAppKey()) return;
    api<{ profile: Profile & { ftpHistory?: number[] } }>('/api/profile').then(({ profile }) => {
      if (profile?.ftp) setFtp(profile.ftp);
      if (profile?.ftpHistory?.length) setFtpHistory(profile.ftpHistory);
    }, () => {});
  }, []);
  const saveFtp = async (n: number) => {
    setFtp(n);
    const hist = [...ftpHistory, n].slice(-20);
    setFtpHistory(hist); localStorage.setItem('bike.ftpHistory', JSON.stringify(hist));
    setRampResult(null);
    if (!getAppKey()) { setNote(`FTP set to ${n} W on this browser.`); return; }
    try {
      const { profile } = await api<{ profile: Profile }>('/api/profile');
      await api('/api/profile', { method: 'PUT', body: { ...profile, ftp: n, ftpHistory: hist } });
      setNote(`FTP set to ${n} W and saved to your profile.`);
    } catch { setNote(`FTP set to ${n} W on this browser (couldn't reach the server).`); }
  };

  // Ghost and pace partners.
  const [ghost, setGhost] = useState<Ghost | null>(null);
  const [ghostOn, setGhostOn] = useState(true);
  const [partners, setPartners] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('bike.partners') ?? '[]'); } catch { return []; } });
  useEffect(() => { localStorage.setItem('bike.partners', JSON.stringify(partners)); }, [partners]);
  useEffect(() => { setGhost(loadGhost(route.name)); }, [route]);
  const bots = useRef<Record<string, { d: number; v: number }>>({});
  const [racers, setRacers] = useState<Racer[]>([]);
  const rampLow = useRef(0);

  // Live values are kept in refs and copied to `view` a few times a second.
  const live = useRef<BikeData & { hr?: number }>({});
  const [wPrime, setWPrimeState] = useState(localWprime);
  const setWPrime = (j: number) => { setWPrimeState(j); setLocalWprime(j); };
  const [wbalOn, setWbalOn] = useState(() => localStorage.getItem('bike.wbalOn') !== '0');
  useEffect(() => { localStorage.setItem('bike.wbalOn', wbalOn ? '1' : '0'); }, [wbalOn]);
  const [score, setScore] = useState<SessionScore | null>(null);
  const freshRide = () => ({ distance: 0, speed: 0, elapsed: 0, samples: [] as Sample[], lastSample: 0, workJ: 0, wbal: localWprime(), minWbal: localWprime() });
  const ride = useRef(freshRide());
  const [view, setView] = useState({ power: 0, cadence: 0, hr: 0, speed: 0, distance: 0, elapsed: 0, grade: 0, ele: 0, kcal: 0, wbal: localWprime() });

  useEffect(() => { localStorage.setItem('rider', JSON.stringify(rider)); }, [rider]);

  const attachTrainer = useCallback((t: Trainer) => {
    t.onData = (d) => { live.current = { ...live.current, ...d, hr: live.current.hr ?? d.heartRate }; };
    setTrainer(t);
  }, []);

  const connectTrainer = async () => {
    setError('');
    try { attachTrainer(await FtmsTrainer.connect(() => { setTrainer(null); setError('Trainer disconnected'); })); }
    catch (e) { if ((e as Error).name !== 'NotFoundError') setError((e as Error).message); }
  };
  const useSimulator = () => { trainer?.disconnect(); attachTrainer(new SimulatedTrainer()); };
  const connectHr = async () => {
    setError('');
    try {
      const m = await HeartRateMonitor.connect(() => { setHrm(null); });
      m.onHeartRate = (bpm) => { live.current.hr = bpm; };
      setHrm(m);
    } catch (e) { if ((e as Error).name !== 'NotFoundError') setError((e as Error).message); }
  };

  useEffect(() => { if (trainer instanceof SimulatedTrainer) trainer.targetPower = simPower; }, [simPower, trainer]);

  // Simulation loop: 4 Hz physics, 1 Hz recording, grade sent to the trainer (and Climb).
  useEffect(() => {
    const DT = 0.25;
    let last = performance.now();
    const id = setInterval(() => {
      // Use real elapsed time so the ride stays accurate even if the browser delays the timer.
      const now = performance.now();
      const dt = Math.min(2, (now - last) / 1000);
      last = now;
      const r = ride.current;
      const power = live.current.power ?? 0;
      // In a workout the route repeats as laps.
      const lapD = (d: number) => (lapping ? d % route.lengthM : d);
      const grade = gradeAt(route, lapD(r.distance));
      let tgt: TargetNow | null = null;
      if (state === 'riding') {
        if (trainer instanceof SimulatedTrainer && !hrm) live.current.hr = simulatedHeartRate(live.current.hr ?? 70, power);
        const race = raceRef.current;
        const draft = !!race && inDraft(race, r.distance);
        r.speed = stepSpeed(r.speed, power, grade, dt, draft ? { ...rider, cda: rider.cda * 0.7 } : rider);
        if (race) { stepRace(race, dt, { gradeAt: (d) => gradeAt(route, d % route.lengthM), me: r.distance, bike: { refPower: ftp * 0.92, rider } }); setDrafting(draft); }
        r.distance += r.speed * dt;
        r.elapsed += dt;
        r.workJ += Math.max(0, power) * dt;
        r.wbal = stepWbal(r.wbal, power, dt, ftp, wPrime); r.minWbal = Math.min(r.minWbal, r.wbal);
        if (workout) {
          tgt = targetAt(workout, r.elapsed, ftp);
          if (erg) trainer?.setTargetPower(tgt.watts);
          else trainer?.setResistance(resistanceForGear(grade * (difficulty / 100), gearFactor(gear)));
        } else trainer?.setResistance(resistanceForGear(grade * (difficulty / 100), gearFactor(gear)));
        // Pace partners ride the same physics at a fixed W/kg.
        for (const p of PACE_PARTNERS) {
          if (!partners.includes(p.id)) continue;
          const b = (bots.current[p.id] ??= { d: 0, v: 0 });
          b.v = stepSpeed(b.v, p.wkg * rider.riderKg, gradeAt(route, lapD(b.d)), dt, rider);
          b.d += b.v * dt;
        }
        if (r.elapsed - r.lastSample >= 1) {
          r.lastSample = r.elapsed;
          const pos = positionAt(route, lapD(r.distance));
          r.samples.push({
            time: new Date(), power, cadence: live.current.cadence, heartRate: live.current.hr === undefined ? undefined : Math.round(live.current.hr),
            speed: r.speed, distance: r.distance, altitude: elevationAt(route, lapD(r.distance)), lat: pos?.lat, lon: pos?.lon,
          });
        }
        // Ramp test ends when you can't hold the step for 10 seconds.
        if (workout?.ramp && tgt && r.elapsed > 180) {
          rampLow.current = power < tgt.watts * 0.75 ? rampLow.current + dt : 0;
          if (rampLow.current >= 10) finishWorkout();
        }
        if (workout && !workout.ramp && tgt?.done) finishWorkout();
        if (race && r.distance >= race.distanceM) {
          const over = (r.distance - race.distanceM) / Math.max(0.1, r.speed);
          r.distance = race.distanceM;
          setRaceDone(raceResults(race, r.elapsed - over));
          setState('finished'); trainer?.setResistance({ gradePct: 0 });
          saveWorkout(summarise('bike', `Race ${(race.distanceM / 1000).toFixed(1)} km (${route.name})`, r.samples, undefined, r.workJ / 1000));
          setBadgeRefresh((n) => n + 1);
        }
        if (!lapping && r.distance >= route.lengthM) {
          r.distance = route.lengthM; setState('finished'); trainer?.setResistance({ gradePct: 0 }); saveWorkout(summarise('bike', route.name, r.samples, undefined, r.workJ / 1000));
          const pb = offerGhost(route.name, r.samples.map((x, i) => ({ elapsed: i + 1, distance: x.distance })), route.lengthM);
          if (pb) { setGhost(loadGhost(route.name)); setNote(ghost ? 'New personal best! Your ghost has been updated.' : 'Route done. Next time you can race your ghost.'); }
          setBadgeRefresh((n) => n + 1);
        }
      }
      setTarget(tgt);
      if (raceRef.current) setRaceView({ ...raceRef.current, bots: raceRef.current.bots.map((b) => ({ ...b })) });
      const others: Racer[] = raceRef.current ? raceRef.current.bots.map((b) => ({ id: b.id, name: b.name, distance: b.d, cls: 'bot' })) : PACE_PARTNERS.filter((p) => partners.includes(p.id)).map((p) => ({ id: p.id, name: `${p.name} (${p.wkg} W/kg)`, distance: bots.current[p.id]?.d ?? 0, cls: 'bot' }));
      if (ghost && ghostOn && !lapping) others.push({ id: 'ghost', name: 'Your ghost', distance: ghostDistance(ghost, r.elapsed), cls: 'ghost' });
      setRacers(others);
      reportLive({ kind: 'bike', state, name: route.name, elapsedS: r.elapsed, distanceM: r.distance, speedKmh: r.speed * 3.6, hr: live.current.hr === undefined ? undefined : Math.round(live.current.hr), power, cadence: Math.round(live.current.cadence ?? 0), gradePct: grade, gear });
      setView({
        power, cadence: Math.round(live.current.cadence ?? 0), hr: Math.round(live.current.hr ?? 0),
        speed: r.speed * 3.6, distance: r.distance, elapsed: r.elapsed, grade, ele: elevationAt(route, lapD(r.distance)), kcal: r.workJ / 1000, wbal: r.wbal,
      });
    }, DT * 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, route, rider, difficulty, trainer, hrm, gear, workout, erg, ftp, partners, ghost, ghostOn, lapping, wPrime]);

  function finishWorkout() {
    const r = ride.current;
    setState('finished');
    trainer?.setResistance({ gradePct: 0 });
    const sc = workout ? scoreBike(workout, r.samples, ftp) : null;
    setScore(sc);
    const sum = withScore(summarise('bike', workout ? `${workout.name} (${route.name})` : route.name, r.samples, undefined, r.workJ / 1000), workout?.id, sc);
    saveWorkout(sum && { ...sum, minWbalPct: Math.round((r.minWbal / wPrime) * 100) });
    const biggerW = suggestWprime(wbalSeries(r.samples.map((x) => x.power), ftp, wPrime), wPrime);
    if (workout?.id.startsWith('st-')) void markDone(STAMINA_PLAN, workout.id);
    if (workout?.id.startsWith('wk-')) void markDone(WEEK_PLAN, workout.id);
    if (workout?.ramp) {
      const f = ftpFromRamp(r.samples.map((x) => x.power ?? 0));
      setRampResult(f > 0 ? f : null);
    } else setNote(`Workout complete. Nice work.${biggerW ? ` You went past an empty W′, so yours is bigger than ${(wPrime / 1000).toFixed(1)} kJ: about ${(biggerW / 1000).toFixed(1)} kJ (change it in the settings below).` : ''}`);
    setBadgeRefresh((n) => n + 1);
  }

  const start = () => {
    if (state === 'idle' || state === 'finished') setUpload({ state: 'idle' });
    if (state === 'idle' || state === 'finished') { ride.current = freshRide(); bots.current = {}; rampLow.current = 0; setRampResult(null); setNote(''); setRaceDone(null); setScore(null);
      raceRef.current = raceChoice.on ? makeRace('bike', raceChoice.distanceM || route.lengthM, raceChoice.size, raceChoice.difficulty) : null; setRaceView(raceRef.current); }
    setState('riding');
  };
  // Keep a record of the ride when it is reset or the page is left.
  useEffect(() => () => saveWorkout(summarise('bike', route.name, ride.current.samples, undefined, ride.current.workJ / 1000)), [route]);
  const reset = () => { saveWorkout(summarise('bike', route.name, ride.current.samples, undefined, ride.current.workJ / 1000)); reportLive({ kind: 'bike', state: 'idle', name: route.name, elapsedS: 0, distanceM: 0, speedKmh: 0 }, true); ride.current = freshRide(); bots.current = {}; raceRef.current = null; setRaceView(null); setRaceDone(null); setRacers([]); setTarget(null); setState('idle'); trainer?.setResistance({ gradePct: 0 }); };

  const buildFit = async () => {
    const { encodeActivity } = await import('./fit/exportFit'); // FIT SDK is large; load on demand
    return encodeActivity(ride.current.samples, 'cycling');
  };

  const uploadToStrava = async () => {
    setUpload({ state: 'busy', text: 'Uploading to Strava…' });
    try {
      const r = await stravaUpload(await buildFit(), `${route.name} (virtual ride)`);
      setUpload({ state: 'done', text: r.url ? 'Uploaded to Strava.' : 'Uploaded; Strava is still processing it.', url: r.url });
    } catch (e) { setUpload({ state: 'error', text: (e as Error).message }); }
  };

  const uploadToGarmin = async () => {
    setUpload({ state: 'busy', text: 'Uploading to Garmin Connect…' });
    try {
      const r = await garminUpload(await buildFit(), `${route.name} (virtual ride)`);
      setUpload({ state: 'done', text: r.duplicate ? r.status : 'Uploaded to Garmin Connect. It will reach Strava from there.', url: r.url });
    } catch (e) { setUpload({ state: 'error', text: (e as Error).message }); }
  };

  const saveFit = async () => {
    try {
      const bytes = await buildFit();
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.ant.fit' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `ride-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.fit`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError((e as Error).message); }
  };

  const chooseRoute = async (key: string) => {
    setError('');
    if (key.startsWith('b:')) { setRoute(routes[+key.slice(2)]); setRouteKey(key); reset(); return; }
    setRouteLoading('Loading route…');
    try {
      const r = await loadWorldRoute(key.slice(2));
      setRoute(r); setRouteKey(key); reset();
    } catch (e) { setError((e as Error).message); }
    finally { setRouteLoading(''); }
  };

  const loadGpx = async (file: File) => {
    try {
      const name = file.name.replace(/\.(gpx|fit)$/i, '');
      const r = /\.fit$/i.test(file.name) ? await parseFit(name, new Uint8Array(await file.arrayBuffer())) : parseGpx(name, await file.text());
      setRoutes((rs) => { setRouteKey(`b:${rs.length}`); return [...rs, r]; });
      setRoute(r);
      reset();
    } catch (e) { setError((e as Error).message); }
  };

  const wkg = view.power / rider.riderKg;
  const gradeClass = view.grade > 6 ? 'steep' : view.grade > 2 ? 'up' : view.grade < -2 ? 'down' : '';

  return (
    <div className="app">
      <header>
        <h1>Bike</h1>
        <div className="devices">
          <span className={`pill ${trainer ? 'on' : ''}`}>{trainer ? trainer.name : 'No trainer'}</span>
          <button onClick={connectTrainer}>Connect trainer</button>
          <button className="secondary" onClick={useSimulator}>Use simulator</button>
          <span className={`pill ${hrm ? 'on' : ''}`}>{hrm ? hrm.name : 'No HR'}</span>
          <button onClick={connectHr}>Connect heart rate</button>
          <PlayInGame kind="bike" chosen={workout ? { bike: workout } : undefined} />
        </div>
      </header>
      {!navigator.bluetooth && <p className="warn">Bluetooth isn't available in this browser. Open this page in Chrome or Edge on Windows or Mac. The simulator still works.</p>}
      {error && <p className="warn" onClick={() => setError('')}>{error}</p>}

      <section className="metrics">
        <Metric label="Power" value={Math.round(view.power)} unit="W" big />
        <Metric label="W/kg" value={wkg.toFixed(1)} />
        <Metric label="Cadence" value={view.cadence} unit="rpm" />
        <Metric label="Heart rate" value={view.hr || '--'} unit="bpm" />
        <Metric label="Speed" value={view.speed.toFixed(1)} unit="km/h" />
        <Metric label="Distance" value={(view.distance / 1000).toFixed(2)} unit="km" />
        <Metric label="Time" value={fmtTime(view.elapsed)} />
        <Metric label="Calories" value={Math.round(view.kcal)} unit="kcal" />
        <Metric label="Gradient" value={`${view.grade.toFixed(1)}%`} className={gradeClass} big />
        <Metric label="Gear" value={`${gear}/${GEAR_COUNT}`} />
        {workout && <Metric label="Target" value={target?.watts ?? '--'} unit="W" />}
      </section>

      {hasMap ? (
        <section className="map-wrap">
          <Flyover route={route} distance={lapping ? view.distance % route.lengthM : view.distance} gradePct={view.grade} mode={camera} cadence={state === "riding" ? view.cadence : 0} speedMs={state === "riding" ? view.speed / 3.6 : 0} />
          <div className="map-buttons">
            <button className={camera === 'chase' ? '' : 'secondary'} onClick={() => setCamera('chase')}>Chase</button>
            <button className={camera === 'overhead' ? '' : 'secondary'} onClick={() => setCamera('overhead')}>Overhead</button>
          </div>
        </section>
      ) : (
        <p className="hint">Load a GPX route (from Strava, Komoot or Garmin Connect) below to ride it in 3D. Built-in routes show the elevation profile only.</p>
      )}

      {wbalOn && state !== 'idle' && state !== 'finished' && <WPrimeGauge bal={view.wbal} w0={wPrime} cp={ftp} power={view.power} target={workout && !workout.ramp ? target?.watts : undefined} remainingS={workout && !workout.ramp ? target?.remaining : undefined} />}
      {workout && target && state !== 'idle' && <WorkoutHud w={workout} target={target} power={view.power} erg={erg} t={view.elapsed} ftp={ftp} />}
      {rampResult !== null && (
        <section className="panel ramp-result">
          <strong>Your FTP: {rampResult} W</strong> ({(rampResult / rider.riderKg).toFixed(2)} W/kg). Was {ftp} W.
          <button className="go" onClick={() => saveFtp(rampResult)}>Use this FTP</button>
          <button className="secondary" onClick={() => setRampResult(null)}>Ignore</button>
        </section>
      )}
      {note && <p className="note" onClick={() => setNote('')}>{note}</p>}
      {raceView && state !== 'idle' && !raceDone && <RaceLive race={raceView} me={view.distance} drafting={drafting} />}
      {raceDone && <RaceResults list={raceDone} onClose={() => setRaceDone(null)} />}
      {!raceView && state !== 'idle' && (racers.length > 0) && <RaceBoard me={view.distance} racers={racers} ghostGap={ghost && ghostOn && !workout ? ghostGap(ghost, view.elapsed, view.distance) : null} />}


      <section className="route">
        <div className="route-head">
          <strong>{route.name}</strong>
          <span>{(route.lengthM / 1000).toFixed(1)} km · {Math.round(route.ascentM)} m climbing · {lapping ? `lap ${Math.floor(view.distance / route.lengthM) + 1}` : `${((view.distance / route.lengthM) * 100).toFixed(0)}% done`} · {Math.round(view.ele)} m · {Math.round(Math.max(0, raceView ? raceView.distanceM - view.distance : route.lengthM - (lapping ? view.distance % route.lengthM : view.distance)))} m to go</span>
        </div>
        <ElevationProfile route={route} distance={lapping ? view.distance % route.lengthM : view.distance} marks={racers.map((x) => ({ d: lapping ? x.distance % route.lengthM : x.distance, cls: x.cls, label: x.name }))} />
      </section>

      <section className="controls">
        {state !== 'riding' && <button className="go" onClick={start} disabled={!trainer || state === 'finished'}>{state === 'paused' ? 'Resume' : 'Start ride'}</button>}
        {state === 'riding' && <button onClick={() => setState('paused')}>Pause</button>}
        {workout && (state === 'riding' || state === 'paused') && <button onClick={finishWorkout}>{workout.ramp ? 'End test' : 'End workout'}</button>}
        {(state === 'paused' || state === 'finished') && <button onClick={saveFit}>Save .FIT</button>}
        {(state === 'paused' || state === 'finished') && strava?.connected && (
          <button className="strava-btn" onClick={uploadToStrava} disabled={upload.state === 'busy' || upload.state === 'done'}>Upload to Strava</button>
        )}
        {(state === 'paused' || state === 'finished') && <button onClick={uploadToGarmin} disabled={upload.state === 'busy' || upload.state === 'done'}>Upload to Garmin</button>}
        {state !== 'idle' && <button className="secondary" onClick={() => { reset(); setUpload({ state: 'idle' }); }}>Discard</button>}
        {upload.text && <span className={upload.state === 'error' ? 'err' : 'done'}>{upload.text} {upload.url && <a href={upload.url} target="_blank" rel="noreferrer">View activity</a>}</span>}
        {state === 'finished' && <span className="done">Route complete. Save your ride.</span>}
      </section>

      {trainer instanceof SimulatedTrainer && (
        <section className="panel">
          <label>Simulated power: {simPower} W
            <input type="range" min={0} max={500} step={5} value={simPower} onChange={(e) => setSimPower(+e.target.value)} />
          </label>
        </section>
      )}

      <RacePicker value={raceChoice} onChange={setRaceChoice} disabled={state === 'riding'}
        distances={[{ m: Math.round(route.lengthM), label: `Full route (${(route.lengthM / 1000).toFixed(1)} km)` }, ...[3000, 5000, 10000, 20000, 40000].map((m) => ({ m, label: `${m / 1000} km${m > route.lengthM ? ' (laps)' : ''}` }))]}
        extra={<small className="muted">Bots are matched to your FTP ({ftp} W).</small>} />
      {!raceChoice.on && workout && state !== 'finished' && <CoachTips shape={shapeBike(workout)} />}
      {state === 'finished' && <ScorePanel score={score} />}
      {state === 'finished' && workout && <CoachFeedback shape={shapeBike(workout)} done={{ durationS: ride.current.elapsed, avgPower: avgN(ride.current.samples.map((x) => x.power)), avgHr: avgN(ride.current.samples.map((x) => x.heartRate)), hrDriftPct: hrDrift(ride.current.samples.map((x) => x.heartRate)) }} />}
      {!raceChoice.on && <WorkoutPicker value={workoutId} onChange={setWorkoutId} erg={erg} setErg={setErg} ftp={ftp} setFtp={setFtp} disabled={state === 'riding'} />}
      {!raceChoice.on && <PartnersPicker on={partners} setOn={setPartners} riderKg={rider.riderKg} hasGhost={!!ghost} ghostOn={ghostOn} setGhostOn={setGhostOn} ghostTime={ghost?.seconds} disabled={state === 'riding'} />}

      <ControllersPanel gear={gear} onShift={shift} setError={setError} />

      <StravaPanel onStatus={setStrava} />

      <BadgesPanel refresh={badgeRefresh} ftpHistory={ftpHistory} />

      <section className="panel settings" aria-disabled={state === 'riding'}>
        <label>Route {routeLoading && <em className="loading">{routeLoading}</em>}
          <select value={routeKey} disabled={state === 'riding' || !!routeLoading} onChange={(e) => chooseRoute(e.target.value)}>
            <optgroup label="Real world (3D)">
              {WORLD_ROUTES.map((r) => <option key={r.id} value={`w:${r.id}`}>{r.name}</option>)}
            </optgroup>
            <optgroup label="Practice (profile only)">
              {routes.map((r, i) => <option key={i} value={`b:${i}`}>{r.name}</option>)}
            </optgroup>
          </select>
          {routeKey.startsWith('w:') && <small>{WORLD_ROUTES.find((r) => `w:${r.id}` === routeKey)?.blurb}</small>}
        </label>
        <label>Load GPX route or Garmin .FIT ride
          <input type="file" accept=".gpx,.fit" title="GPX route or Garmin .FIT activity" disabled={state === 'riding'} onChange={(e) => e.target.files?.[0] && loadGpx(e.target.files[0])} />
        </label>
        <label>Rider weight (kg)
          <input type="number" min={30} max={200} value={rider.riderKg} onChange={(e) => setRider({ ...rider, riderKg: +e.target.value || DEFAULT_RIDER.riderKg })} />
        </label>
        <label>Bike weight (kg)
          <input type="number" min={5} max={30} value={rider.bikeKg} onChange={(e) => setRider({ ...rider, bikeKg: +e.target.value || DEFAULT_RIDER.bikeKg })} />
        </label>
        <label>W′ (kJ): energy above FTP
          <input type="number" min={5} max={60} step={0.5} value={wPrime / 1000} onChange={(e) => setWPrime(Math.max(5000, Math.min(60000, (+e.target.value || 20) * 1000)))} />
          <small><input type="checkbox" checked={wbalOn} onChange={(e) => setWbalOn(e.target.checked)} /> Show W′ balance while riding. Most riders are 15–25 kJ.</small>
        </label>
        <label>Trainer difficulty: {difficulty}%
          <input type="range" min={0} max={100} step={5} value={difficulty} onChange={(e) => setDifficulty(+e.target.value)} />
        </label>
      </section>
    </div>
  );
}

function Metric({ label, value, unit, big, className = '' }: { label: string; value: string | number; unit?: string; big?: boolean; className?: string }) {
  return (
    <div className={`metric ${big ? 'big' : ''} ${className}`}>
      <span className="label">{label}</span>
      <span className="value">{value}{unit && <small> {unit}</small>}</span>
    </div>
  );
}

function avgN(v: (number | undefined)[]) { const x = v.filter((n): n is number => !!n); return x.length ? Math.round(x.reduce((a, b) => a + b, 0) / x.length) : undefined; }
