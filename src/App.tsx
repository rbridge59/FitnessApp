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
import { stravaUpload, type StravaStatus } from './strava';
import { reportLive, saveWorkout, summarise } from './activity';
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

  // Live values are kept in refs and copied to `view` a few times a second.
  const live = useRef<BikeData & { hr?: number }>({});
  const ride = useRef({ distance: 0, speed: 0, elapsed: 0, samples: [] as Sample[], lastSample: 0 });
  const [view, setView] = useState({ power: 0, cadence: 0, hr: 0, speed: 0, distance: 0, elapsed: 0, grade: 0, ele: 0 });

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
      const grade = gradeAt(route, r.distance);
      if (state === 'riding') {
        if (trainer instanceof SimulatedTrainer && !hrm) live.current.hr = simulatedHeartRate(live.current.hr ?? 70, power);
        r.speed = stepSpeed(r.speed, power, grade, dt, rider);
        r.distance += r.speed * dt;
        r.elapsed += dt;
        trainer?.setResistance(resistanceForGear(grade * (difficulty / 100), gearFactor(gear)));
        if (r.elapsed - r.lastSample >= 1) {
          r.lastSample = r.elapsed;
          const pos = positionAt(route, r.distance);
          r.samples.push({
            time: new Date(), power, cadence: live.current.cadence, heartRate: live.current.hr === undefined ? undefined : Math.round(live.current.hr),
            speed: r.speed, distance: r.distance, altitude: elevationAt(route, r.distance), lat: pos?.lat, lon: pos?.lon,
          });
        }
        if (r.distance >= route.lengthM) { r.distance = route.lengthM; setState('finished'); trainer?.setResistance({ gradePct: 0 }); saveWorkout(summarise('bike', route.name, r.samples)); }
      }
      reportLive({ kind: 'bike', state, name: route.name, elapsedS: r.elapsed, distanceM: r.distance, speedKmh: r.speed * 3.6, hr: live.current.hr === undefined ? undefined : Math.round(live.current.hr), power, cadence: Math.round(live.current.cadence ?? 0), gradePct: grade, gear });
      setView({
        power, cadence: Math.round(live.current.cadence ?? 0), hr: Math.round(live.current.hr ?? 0),
        speed: r.speed * 3.6, distance: r.distance, elapsed: r.elapsed, grade, ele: elevationAt(route, r.distance),
      });
    }, DT * 1000);
    return () => clearInterval(id);
  }, [state, route, rider, difficulty, trainer, hrm, gear]);

  const start = () => {
    if (state === 'idle' || state === 'finished') setUpload({ state: 'idle' });
    if (state === 'idle' || state === 'finished') ride.current = { distance: 0, speed: 0, elapsed: 0, samples: [], lastSample: 0 };
    setState('riding');
  };
  // Keep a record of the ride when it is reset or the page is left.
  useEffect(() => () => saveWorkout(summarise('bike', route.name, ride.current.samples)), [route]);
  const reset = () => { saveWorkout(summarise('bike', route.name, ride.current.samples)); reportLive({ kind: 'bike', state: 'idle', name: route.name, elapsedS: 0, distanceM: 0, speedKmh: 0 }, true); ride.current = { distance: 0, speed: 0, elapsed: 0, samples: [], lastSample: 0 }; setState('idle'); trainer?.setResistance({ gradePct: 0 }); };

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
        </div>
      </header>
      {!navigator.bluetooth && <p className="warn">Bluetooth isn't available in this browser. Open this page in Chrome or Edge on Windows or Mac. The simulator still works.</p>}
      {error && <p className="warn" onClick={() => setError('')}>{error}</p>}

      {hasMap ? (
        <section className="map-wrap">
          <Flyover route={route} distance={view.distance} gradePct={view.grade} mode={camera} cadence={state === "riding" ? view.cadence : 0} speedMs={state === "riding" ? view.speed / 3.6 : 0} />
          <div className="map-buttons">
            <button className={camera === 'chase' ? '' : 'secondary'} onClick={() => setCamera('chase')}>Chase</button>
            <button className={camera === 'overhead' ? '' : 'secondary'} onClick={() => setCamera('overhead')}>Overhead</button>
          </div>
        </section>
      ) : (
        <p className="hint">Load a GPX route (from Strava, Komoot or Garmin Connect) below to ride it in 3D. Built-in routes show the elevation profile only.</p>
      )}

      <section className="metrics">
        <Metric label="Power" value={Math.round(view.power)} unit="W" big />
        <Metric label="W/kg" value={wkg.toFixed(1)} />
        <Metric label="Cadence" value={view.cadence} unit="rpm" />
        <Metric label="Heart rate" value={view.hr || '--'} unit="bpm" />
        <Metric label="Speed" value={view.speed.toFixed(1)} unit="km/h" />
        <Metric label="Distance" value={(view.distance / 1000).toFixed(2)} unit="km" />
        <Metric label="Time" value={fmtTime(view.elapsed)} />
        <Metric label="Gradient" value={`${view.grade.toFixed(1)}%`} className={gradeClass} big />
        <Metric label="Gear" value={`${gear}/${GEAR_COUNT}`} />
      </section>

      <section className="route">
        <div className="route-head">
          <strong>{route.name}</strong>
          <span>{(route.lengthM / 1000).toFixed(1)} km · {Math.round(route.ascentM)} m climbing · {((view.distance / route.lengthM) * 100).toFixed(0)}% done · {Math.round(view.ele)} m</span>
        </div>
        <ElevationProfile route={route} distance={view.distance} />
      </section>

      <section className="controls">
        {state !== 'riding' && <button className="go" onClick={start} disabled={!trainer || state === 'finished'}>{state === 'paused' ? 'Resume' : 'Start ride'}</button>}
        {state === 'riding' && <button onClick={() => setState('paused')}>Pause</button>}
        {(state === 'paused' || state === 'finished') && <button onClick={saveFit}>Save .FIT</button>}
        {(state === 'paused' || state === 'finished') && strava?.connected && (
          <button className="strava-btn" onClick={uploadToStrava} disabled={upload.state === 'busy' || upload.state === 'done'}>Upload to Strava</button>
        )}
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

      <ControllersPanel gear={gear} onShift={shift} setError={setError} />

      <StravaPanel onStatus={setStrava} />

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
