// Bike vs treadmill: one computer, one screen. The KICKR and the treadmill both connect to this
// page; the screen is split with a 3D view for each athlete, and each can see the other on the route.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FtmsTrainer, type Trainer } from './ble/ftms';
import { FtmsTreadmill, SimulatedTreadmill, type Treadmill } from './ble/treadmill';
import { HeartRateMonitor } from './ble/heartRate';
import { SimulatedTrainer } from './sim/simulatedTrainer';
import { DEFAULT_RIDER, stepSpeed, type RiderSetup } from './sim/physics';
import { elevationAt, gradeAt, positionAt, type Route } from './sim/route';
import { MAP_ROUTES, WORLD_ROUTES, loadWorldRoute } from './sim/worldRoutes';
import { Flyover, type CameraMode } from './ui/Flyover';
import { ElevationProfile } from './ui/ElevationProfile';
import { courseD, fairRunKm, lead, progress, type Athlete } from './sim/duel';
import { reportLive, saveWorkout, summarise } from './activity';
import { say } from './trainer/coach';
import type { Sample } from './fit/exportFit';

type State = 'setup' | 'countdown' | 'racing' | 'paused' | 'done';
const fmt = (s: number) => { const m = Math.floor(s / 60), x = Math.floor(s % 60); return `${m}:${String(x).padStart(2, '0')}`; };
const load = <T,>(k: string, d: T): T => { try { return { ...d, ...JSON.parse(localStorage.getItem(k) ?? '{}') }; } catch { return d; } };

export function DuelPage() {
  const [cfg, setCfg] = useState(() => load('duel.cfg', { routeId: MAP_ROUTES[0]?.id ?? '', bikeKm: 9, runKm: 3, bikeName: 'Rider', runName: 'Runner', followHills: true, difficulty: 50 }));
  useEffect(() => { localStorage.setItem('duel.cfg', JSON.stringify(cfg)); }, [cfg]);
  const [route, setRoute] = useState<Route | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!cfg.routeId) return;
    let ok = true;
    loadWorldRoute(cfg.routeId).then((r) => ok && setRoute(r), (e) => setError((e as Error).message));
    return () => { ok = false; };
  }, [cfg.routeId]);

  // Devices: both connect to this one page.
  const [trainer, setTrainer] = useState<Trainer | null>(null);
  const [tm, setTm] = useState<Treadmill | null>(null);
  const [bikeHrm, setBikeHrm] = useState<HeartRateMonitor | null>(null);
  const [runHrm, setRunHrm] = useState<HeartRateMonitor | null>(null);
  const bikeLive = useRef<{ power?: number; cadence?: number; hr?: number }>({});
  const runLive = useRef<{ speed?: number; incline?: number; hr?: number }>({});
  const rider: RiderSetup = useMemo(() => { try { return { ...DEFAULT_RIDER, ...JSON.parse(localStorage.getItem('rider') ?? '{}') }; } catch { return DEFAULT_RIDER; } }, []);
  const [simPower, setSimPower] = useState(180);

  const attachTrainer = (t: Trainer) => { t.onData = (d) => { bikeLive.current = { ...bikeLive.current, power: d.power, cadence: d.cadence, hr: bikeHrm ? bikeLive.current.hr : d.heartRate ?? bikeLive.current.hr }; }; setTrainer(t); };
  const attachTm = (t: Treadmill) => { t.onData = (d) => { if (d.speedKmh !== undefined) runLive.current.speed = d.speedKmh; if (d.inclinePct !== undefined) runLive.current.incline = d.inclinePct; if (d.heartRate !== undefined && !runHrm) runLive.current.hr = d.heartRate; }; setTm(t); };
  const tryBt = async (f: () => Promise<void>) => { setError(''); try { await f(); } catch (e) { if ((e as Error).name !== 'NotFoundError') setError((e as Error).message); } };
  const connectTrainer = () => tryBt(async () => attachTrainer(await FtmsTrainer.connect(() => { setTrainer(null); setError('Bike trainer disconnected'); })));
  const connectTm = () => tryBt(async () => attachTm(await FtmsTreadmill.connect(() => { setTm(null); setError('Treadmill disconnected'); })));
  const connectHr = (who: 'bike' | 'run') => tryBt(async () => {
    const m = await HeartRateMonitor.connect(() => (who === 'bike' ? setBikeHrm(null) : setRunHrm(null)));
    m.onHeartRate = (bpm) => { (who === 'bike' ? bikeLive : runLive).current.hr = bpm; };
    if (who === 'bike') setBikeHrm(m); else setRunHrm(m);
  });
  useEffect(() => { if (trainer instanceof SimulatedTrainer) trainer.targetPower = simPower; }, [trainer, simPower]);

  // Race state.
  const [state, setState] = useState<State>('setup');
  const [count, setCount] = useState(0);
  const race = useRef({ t: 0, bike: { d: 0, targetM: 1, finishT: null } as Athlete, run: { d: 0, targetM: 1, finishT: null } as Athlete, bikeV: 0, bikeSamples: [] as Sample[], runSamples: [] as Sample[], lastSample: 0, leader: '' as string, sentIncline: NaN, climb: 0 });
  const [view, setView] = useState({ t: 0, bikeD: 0, runD: 0, bikeV: 0, runV: 0, power: 0, cadence: 0, bikeHr: 0, runHr: 0, runSpeed: 0, incline: 0, grade: 0, bikeFinish: null as number | null, runFinish: null as number | null });
  const [camera, setCamera] = useState<CameraMode>('chase');

  const stopBelt = useCallback(() => { tm?.setSpeed(0); tm?.stop(); }, [tm]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'SELECT') return;
      if (e.key === ' ' || e.key === 'Escape') { e.preventDefault(); stopBelt(); setState((s) => (s === 'racing' || s === 'countdown' ? 'paused' : s)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stopBelt]);

  const start = () => {
    if (!route) return setError('Pick a route first.');
    if (!trainer || !tm) return setError('Connect the bike trainer and the treadmill first (or use the simulators).');
    const r = race.current;
    if (state === 'setup' || state === 'done') {
      Object.assign(r, { t: 0, bike: { d: 0, targetM: cfg.bikeKm * 1000, finishT: null }, run: { d: 0, targetM: cfg.runKm * 1000, finishT: null }, bikeV: 0, bikeSamples: [], runSamples: [], lastSample: 0, leader: '', sentIncline: NaN, climb: 0 });
    }
    setCount(5); setState('countdown');
    say('Get ready. Race starts in five seconds.', { urgent: true });
  };
  useEffect(() => {
    if (state !== 'countdown') return;
    if (count <= 0) { setState('racing'); say('Go!', { urgent: true }); tm?.start(); return; }
    const id = setTimeout(() => setCount((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [state, count, tm]);

  const finishRace = useCallback(() => {
    const r = race.current;
    stopBelt(); tm?.setIncline(0); trainer?.setResistance({ gradePct: 0 });
    setState('done');
    saveWorkout(summarise('bike', `Duel vs ${cfg.runName} (${route?.name ?? ''})`, r.bikeSamples));
    saveWorkout(summarise('run', `Duel vs ${cfg.bikeName} (${route?.name ?? ''})`, r.runSamples, r.climb));
  }, [stopBelt, tm, trainer, cfg.bikeName, cfg.runName, route]);

  // Race loop, 4 times a second.
  useEffect(() => {
    if (!route) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now(), dt = Math.min(2, (now - last) / 1000); last = now;
      const r = race.current, L = route.lengthM;
      const power = bikeLive.current.power ?? 0, runKmh = runLive.current.speed ?? 0;
      const bikeGrade = gradeAt(route, Math.min(L, courseD(r.bike, L)));
      const runGrade = gradeAt(route, Math.min(L, courseD(r.run, L)));
      if (state === 'racing') {
        r.t += dt;
        if (r.bike.finishT == null) {
          trainer?.setResistance({ gradePct: Math.round(bikeGrade * (cfg.difficulty / 100) * 10) / 10 });
          r.bikeV = stepSpeed(r.bikeV, power, bikeGrade, dt, rider);
          const before = r.bike.d; r.bike.d += r.bikeV * dt;
          if (r.bike.d >= r.bike.targetM) { r.bike.finishT = r.t - dt + (r.bike.targetM - before) / Math.max(0.1, r.bikeV); r.bike.d = r.bike.targetM; say(`${cfg.bikeName} finishes!`, { urgent: true }); trainer?.setResistance({ gradePct: 0 }); }
        }
        if (r.run.finishT == null) {
          const incline = cfg.followHills ? Math.max(0, Math.round(runGrade * 2) / 2) : null;
          if (incline !== null && incline !== r.sentIncline) { tm?.setIncline(incline); r.sentIncline = incline; }
          const before = r.run.d; r.run.d += (runKmh / 3.6) * dt;
          r.climb += (runKmh / 3.6) * dt * ((runLive.current.incline ?? 0) / 100);
          if (r.run.d >= r.run.targetM) { r.run.finishT = r.t - dt + (r.run.targetM - before) / Math.max(0.1, runKmh / 3.6); r.run.d = r.run.targetM; say(`${cfg.runName} finishes!`, { urgent: true }); stopBelt(); }
        }
        if (r.t - r.lastSample >= 1) {
          r.lastSample = r.t;
          const bp = positionAt(route, courseD(r.bike, L)), rp = positionAt(route, courseD(r.run, L));
          if (r.bike.finishT == null) r.bikeSamples.push({ time: new Date(), power, cadence: bikeLive.current.cadence, heartRate: bikeLive.current.hr ? Math.round(bikeLive.current.hr) : undefined, speed: r.bikeV, distance: r.bike.d, altitude: elevationAt(route, courseD(r.bike, L)), lat: bp?.lat, lon: bp?.lon });
          if (r.run.finishT == null) r.runSamples.push({ time: new Date(), speed: runKmh / 3.6, distance: r.run.d, altitude: r.climb, heartRate: runLive.current.hr ? Math.round(runLive.current.hr) : undefined, lat: rp?.lat, lon: rp?.lon });
        }
        // Commentary on lead changes.
        const ld = lead(r.bike, r.run, L, r.bikeV, runKmh / 3.6);
        if (r.t > 20 && ld.metres > 15 && ld.leader !== r.leader) { if (r.leader) say(`${ld.leader === 'bike' ? cfg.bikeName : cfg.runName} takes the lead!`, { gapMs: 15000 }); r.leader = ld.leader; }
        if (r.bike.finishT != null && r.run.finishT != null) finishRace();
      }
      reportLive({ kind: 'bike', state: state === 'racing' ? 'riding' : state, name: `Duel: ${cfg.bikeName} vs ${cfg.runName}`, elapsedS: r.t, distanceM: r.bike.d, speedKmh: r.bikeV * 3.6, power, cadence: bikeLive.current.cadence, gradePct: bikeGrade });
      setView({ t: r.t, bikeD: r.bike.d, runD: r.run.d, bikeV: r.bikeV, runV: runKmh / 3.6, power, cadence: Math.round(bikeLive.current.cadence ?? 0), bikeHr: Math.round(bikeLive.current.hr ?? 0), runHr: Math.round(runLive.current.hr ?? 0), runSpeed: runKmh, incline: runLive.current.incline ?? 0, grade: bikeGrade, bikeFinish: r.bike.finishT, runFinish: r.run.finishT });
    }, 250);
    return () => clearInterval(id);
  }, [state, route, trainer, tm, rider, cfg, stopBelt, finishRace]);

  const r = race.current;
  const L = route?.lengthM ?? 1;
  const bikeA: Athlete = { d: view.bikeD, targetM: r.bike.targetM, finishT: view.bikeFinish };
  const runA: Athlete = { d: view.runD, targetM: r.run.targetM, finishT: view.runFinish };
  const bikeCourse = courseD(bikeA, L), runCourse = courseD(runA, L);
  const ld = lead(bikeA, runA, L, view.bikeV, view.runV);
  const courseSpeed = (v: number, a: Athlete) => (v * L) / a.targetM;
  const bikeOther = useMemo(() => [{ id: 'runner', kind: 'run' as const, distance: runCourse, speedMs: courseSpeed(view.runV, runA), label: `🏃 ${cfg.runName}` }], [runCourse, view.runV, cfg.runName]); // eslint-disable-line react-hooks/exhaustive-deps
  const runOther = useMemo(() => [{ id: 'rider', kind: 'bike' as const, distance: bikeCourse, speedMs: courseSpeed(view.bikeV, bikeA), label: `🚴 ${cfg.bikeName}` }], [bikeCourse, view.bikeV, cfg.bikeName]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = state === 'racing' || state === 'countdown';
  const winner = state === 'done' ? (ld.leader === 'bike' ? cfg.bikeName : cfg.runName) : null;
  const adjSpeed = (d: number) => tm?.setSpeed(Math.max(0, (runLive.current.speed ?? 0) + d));

  return (
    <div className="duel">
      <header>
        <h1>Bike vs Treadmill</h1>
        {state !== 'setup' && <span className="duel-clock">{fmt(view.t)}</span>}
        <div className="devices">
          {active ? <button className="stop" onClick={() => { stopBelt(); setState('paused'); }}>STOP <small>(Space)</small></button>
            : <button className="go" onClick={start} disabled={!route}>{state === 'paused' ? 'Resume' : state === 'done' ? 'Race again' : 'Start race'}</button>}
          {(state === 'paused') && <button className="secondary" onClick={finishRace}>End race</button>}
          {state !== 'setup' && !active && <button className="secondary" onClick={() => setState('setup')}>Setup</button>}
        </div>
      </header>
      {error && <p className="warn" onClick={() => setError('')}>{error}</p>}
      {!navigator.bluetooth && <p className="warn">Bluetooth needs Chrome or Edge on Windows or Mac. The simulators still work.</p>}

      {state === 'countdown' && <div className="duel-count">{count}</div>}
      {winner && <div className="duel-winner">🏆 {winner} wins{ld.seconds != null ? ` by ${fmt(ld.seconds)}` : ''}!</div>}

      {route && state !== 'setup' && (
        <>
          <div className="duel-split">
            {(['bike', 'run'] as const).map((who) => {
              const isBike = who === 'bike';
              const a = isBike ? bikeA : runA;
              return (
                <section key={who} className={`duel-side ${who}`}>
                  <div className="duel-map">
                    <Flyover kind={who} route={route} distance={isBike ? bikeCourse : runCourse} gradePct={isBike ? view.grade : view.incline} mode={camera}
                      cadence={state === 'racing' ? (isBike ? view.cadence : 70 + view.runV * 2) : 0} speedMs={state === 'racing' ? courseSpeed(isBike ? view.bikeV : view.runV, a) : 0}
                      others={isBike ? bikeOther : runOther} />
                    <div className="duel-name">{isBike ? `🚴 ${cfg.bikeName}` : `🏃 ${cfg.runName}`}{ld.leader === who && ld.metres > 5 && state === 'racing' ? ' · leading' : ''}</div>
                  </div>
                  <div className="duel-stats">
                    {isBike ? <>
                      <div><b>{view.power}</b><small>W</small></div>
                      <div><b>{(view.bikeV * 3.6).toFixed(1)}</b><small>km/h</small></div>
                      <div><b>{view.cadence}</b><small>rpm</small></div>
                      <div><b>{view.grade.toFixed(1)}%</b><small>grade</small></div>
                    </> : <>
                      <div><b>{view.runSpeed.toFixed(1)}</b><small>km/h</small></div>
                      <div><b>{view.runSpeed > 0.5 ? fmt(3600 / view.runSpeed) : '–'}</b><small>/km</small></div>
                      <div><b>{view.incline.toFixed(1)}%</b><small>incline</small></div>
                      <div className="duel-adj"><button onClick={() => adjSpeed(-0.5)}>−</button><button onClick={() => adjSpeed(0.5)}>+</button></div>
                    </>}
                    <div><b>{(isBike ? view.bikeHr : view.runHr) || '–'}</b><small>bpm</small></div>
                    <div><b>{(a.d / 1000).toFixed(2)}</b><small>of {(a.targetM / 1000).toFixed(1)} km</small></div>
                    <div><b>{a.finishT != null ? fmt(a.finishT) : `${Math.round(progress(a) * 100)}%`}</b><small>{a.finishT != null ? 'finished' : 'done'}</small></div>
                  </div>
                </section>
              );
            })}
          </div>
          <section className="duel-track">
            <div className="duel-lead">{state === 'racing' && ld.metres > 5 ? `${ld.leader === 'bike' ? cfg.bikeName : cfg.runName} leads by ${Math.round(ld.metres)} m${ld.seconds != null ? ` (about ${Math.round(ld.seconds)} s)` : ''}` : state === 'racing' ? 'Neck and neck!' : ''}</div>
            <ElevationProfile route={route} distance={bikeCourse} marks={[{ d: runCourse, cls: 'runner', label: cfg.runName }]} />
            <div className="map-buttons inline">
              <button className={camera === 'chase' ? '' : 'secondary'} onClick={() => setCamera('chase')}>Chase</button>
              <button className={camera === 'overhead' ? '' : 'secondary'} onClick={() => setCamera('overhead')}>Overhead</button>
            </div>
          </section>
        </>
      )}

      {(state === 'setup' || state === 'paused' || state === 'done') && (
        <section className="panel duel-setup">
          <div className="duel-cols">
            <div>
              <h3>🚴 Bike</h3>
              <label>Name <input value={cfg.bikeName} onChange={(e) => setCfg({ ...cfg, bikeName: e.target.value })} /></label>
              <div className="row"><span className={`pill ${trainer ? 'on' : ''}`}>{trainer ? trainer.name : 'No trainer'}</span>
                <button onClick={connectTrainer}>Connect KICKR</button><button className="secondary" onClick={() => { trainer?.disconnect(); attachTrainer(new SimulatedTrainer()); }}>Simulator</button></div>
              <div className="row"><span className={`pill ${bikeHrm ? 'on' : ''}`}>{bikeHrm ? bikeHrm.name : 'No HR'}</span><button className="secondary" onClick={() => connectHr('bike')}>Rider heart rate</button></div>
              {trainer instanceof SimulatedTrainer && <label>Simulated power: {simPower} W <input type="range" min={0} max={500} step={5} value={simPower} onChange={(e) => setSimPower(+e.target.value)} /></label>}
              <label>Distance <input type="number" min={1} step={0.5} value={cfg.bikeKm} disabled={state === 'paused'} onChange={(e) => setCfg({ ...cfg, bikeKm: +e.target.value || 1 })} /> km</label>
              <label>Hill feel: {cfg.difficulty}% <input type="range" min={0} max={100} step={5} value={cfg.difficulty} onChange={(e) => setCfg({ ...cfg, difficulty: +e.target.value })} /></label>
            </div>
            <div>
              <h3>🏃 Treadmill</h3>
              <label>Name <input value={cfg.runName} onChange={(e) => setCfg({ ...cfg, runName: e.target.value })} /></label>
              <div className="row"><span className={`pill ${tm ? 'on' : ''}`}>{tm ? tm.name : 'No treadmill'}</span>
                <button onClick={connectTm}>Connect treadmill</button><button className="secondary" onClick={() => { tm?.disconnect(); attachTm(new SimulatedTreadmill()); }}>Simulator</button></div>
              <div className="row"><span className={`pill ${runHrm ? 'on' : ''}`}>{runHrm ? runHrm.name : 'No HR'}</span><button className="secondary" onClick={() => connectHr('run')}>Runner heart rate</button></div>
              <label>Distance <input type="number" min={0.5} step={0.5} value={cfg.runKm} disabled={state === 'paused'} onChange={(e) => setCfg({ ...cfg, runKm: +e.target.value || 0.5 })} /> km</label>
              <label className="check"><input type="checkbox" checked={cfg.followHills} onChange={(e) => setCfg({ ...cfg, followHills: e.target.checked })} /> Incline follows the route's hills</label>
              <p className="muted small">The runner sets their speed with the treadmill's own buttons (or + and − on screen).</p>
            </div>
            <div>
              <h3>Course</h3>
              <label>Route <select value={cfg.routeId} disabled={state === 'paused'} onChange={(e) => setCfg({ ...cfg, routeId: e.target.value })}>
                {WORLD_ROUTES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select></label>
              <p className="muted small">Handicap: cycling is about 3× faster than running, so the runner's distance is shorter. You're each shown on the route by how far through your own distance you are, so you hit the same hills at the same place.</p>
              <div className="row">
                <button className="secondary" disabled={state === 'paused'} onClick={() => setCfg({ ...cfg, runKm: fairRunKm(cfg.bikeKm, 3) })}>Fair: run = bike ÷ 3</button>
                <button className="secondary" disabled={state === 'paused'} onClick={() => setCfg({ ...cfg, runKm: fairRunKm(cfg.bikeKm, 2.5) })}>Runner-friendly (÷ 2.5)</button>
                <button className="secondary" disabled={state === 'paused'} onClick={() => setCfg({ ...cfg, runKm: fairRunKm(cfg.bikeKm, 3.5) })}>Rider-friendly (÷ 3.5)</button>
              </div>
              <p className="muted small">Space or Escape stops the belt at any time. Wear the treadmill's safety clip.</p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
