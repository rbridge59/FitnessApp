// Outdoor: record a walk, run or ride with the phone's GPS. Distance, pace, steps, heart rate,
// height and calories every second, a live map, a spoken update at each km, and on finish the
// same map and stage-by-stage table as History.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Sample } from './fit/exportFit';
import { HeartRateMonitor } from './ble/heartRate';
import { packStream, reportLive, saveWorkout, unpackStream, type PackedStream, type WorkoutSummary } from './activity';
import { RouteMap } from './ui/RouteMap';
import { fillHeartRate, fmtPace, outdoorKcalPerMin, splits, SPORTS, StepCounter, Track, type OutdoorSport } from './outdoor/track';
import { defaultName, garminDayHr, sportName, summariseOutdoor } from './outdoor/save';
import { localWeightKg, stepsPerMin } from './sim/calories';
import { SessionDetail } from './HistoryPage';

type State = 'setup' | 'recording' | 'paused' | 'done';
const SAVE_KEY = 'outdoor.inprogress';
const fmtDur = (s: number) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const say = (t: string) => { try { const u = new SpeechSynthesisUtterance(t); u.lang = 'en-GB'; speechSynthesis.speak(u); } catch { /* no voice */ } };
const spokenPace = (sPerKm: number) => { const m = Math.floor(sPerKm / 60), s = Math.round(sPerKm % 60); return `${m} minute${m === 1 ? '' : 's'} ${s}`; };

interface Rec {
  sport: OutdoorSport; samples: Sample[]; moving: number; kcal: number; lastTick: number;
  steps: StepCounter; motionSteps: boolean; estSteps: number; announced: number; hr?: number; lastFixAt: number;
}
interface Saved { sport: OutdoorSport; stream: PackedStream; moving: number; kcal: number; announced: number; at: number }

export function OutdoorPage() {
  const [sport, setSport] = useState<OutdoorSport>(() => (localStorage.getItem('outdoor.sport') as OutdoorSport) || 'walk');
  const [autoPause, setAutoPause] = useState(() => localStorage.getItem('outdoor.autoPause') !== '0');
  const [voice, setVoice] = useState(() => localStorage.getItem('outdoor.voice') !== '0');
  const [state, setState] = useState<State>('setup');
  const [error, setError] = useState('');
  const [gps, setGps] = useState<{ acc: number; at: number } | null>(null);
  const [hrm, setHrm] = useState<HeartRateMonitor | null>(null);
  const [tick, setTick] = useState(0);
  const [saved, setSaved] = useState<WorkoutSummary | null>(null);
  const [resume, setResume] = useState<Saved | null>(() => { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null; return s && Date.now() - s.at < 12 * 3600_000 ? s : null; } catch { return null; } });
  const [wakeOk, setWakeOk] = useState(true);
  useEffect(() => { localStorage.setItem('outdoor.sport', sport); }, [sport]);
  useEffect(() => { localStorage.setItem('outdoor.autoPause', autoPause ? '1' : '0'); }, [autoPause]);
  useEffect(() => { localStorage.setItem('outdoor.voice', voice ? '1' : '0'); }, [voice]);

  const rec = useRef<Rec | null>(null);
  const track = useRef<Track | null>(null);
  const watchId = useRef<number | null>(null);
  const wake = useRef<WakeLockSentinel | null>(null);
  const stateRef = useRef<State>('setup');
  stateRef.current = state;
  const manualPause = useRef(false);

  // ---- Sensors ----
  const startGps = () => {
    if (!('geolocation' in navigator)) { setError('This browser has no location access.'); return; }
    watchId.current = navigator.geolocation.watchPosition((p) => {
      const f = { t: p.timestamp || Date.now(), lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, alt: p.coords.altitude, altAcc: p.coords.altitudeAccuracy };
      setGps({ acc: Math.round(f.acc), at: Date.now() });
      if (track.current && rec.current && stateRef.current !== 'setup' && (stateRef.current === 'recording' || !manualPause.current)) {
        track.current.add(f);
        rec.current.lastFixAt = Date.now();
      }
    }, (e) => setError(e.code === 1 ? 'Location is blocked. Allow location for this site in your phone’s settings (Settings › Privacy › Location Services › Safari Websites), then try again.' : `GPS: ${e.message}`),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  };
  const stopGps = () => { if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current); watchId.current = null; };
  useEffect(() => { startGps(); return () => { stopGps(); window.removeEventListener('devicemotion', onMotion); void wake.current?.release().catch(() => {}); hrmRef.current?.disconnect(); }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  // One handler for the life of the page, so it can be removed again.
  const onMotion = useRef((e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    const r = rec.current;
    if (!a || a.x === null || !r || stateRef.current !== 'recording') return;
    r.motionSteps = true;
    r.steps.feed(Math.hypot(a.x ?? 0, a.y ?? 0, a.z ?? 0), e.timeStamp || performance.now());
  }).current;
  const hrmRef = useRef<HeartRateMonitor | null>(null);
  useEffect(() => { hrmRef.current = hrm; }, [hrm]);
  const startMotion = async (s: OutdoorSport) => {
    if (s === 'ride') return;
    const DM = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    try { if (DM.requestPermission && (await DM.requestPermission()) !== 'granted') return; } catch { return; }
    window.addEventListener('devicemotion', onMotion);
  };
  const keepAwake = async () => {
    try { wake.current = await navigator.wakeLock.request('screen'); setWakeOk(true); } catch { setWakeOk(false); }
  };
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible' && (stateRef.current === 'recording' || stateRef.current === 'paused')) void keepAwake(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);

  const connectHr = async () => {
    setError('');
    try {
      const m = await HeartRateMonitor.connect(() => setHrm(null));
      m.onHeartRate = (bpm) => { if (rec.current) rec.current.hr = bpm; };
      setHrm(m);
    } catch (e) { if ((e as Error).name !== 'NotFoundError') setError((e as Error).message); }
  };

  // ---- Recording ----
  const begin = async (from?: Saved) => {
    setError('');
    const s = from?.sport ?? sport;
    setSport(s);
    track.current = new Track(s);
    const samples = from ? unpackStream(from.stream) : [];
    const steps = new StepCounter();
    const lastSteps = samples[samples.length - 1]?.steps ?? 0;
    if (from) {
      track.current.distance = samples[samples.length - 1]?.distance ?? 0;
      const last = [...samples].reverse().find((x) => x.lat !== undefined);
      if (last) track.current.lastFix = { t: last.time.getTime(), lat: last.lat!, lon: last.lon!, acc: 10 };
      steps.steps = lastSteps;
    }
    rec.current = { sport: s, samples, moving: from?.moving ?? 0, kcal: from?.kcal ?? 0, lastTick: Date.now(), steps, motionSteps: false, estSteps: lastSteps, announced: from?.announced ?? 0, lastFixAt: Date.now() };
    manualPause.current = false;
    setResume(null); setSaved(null);
    await startMotion(s);
    await keepAwake();
    if (voice) say(`${sportName[s]} started`);
    setState('recording');
  };

  // Once a second: take a sample, count time, steps, calories; auto-pause; spoken km updates; keep a copy.
  useEffect(() => {
    if (state !== 'recording' && state !== 'paused') return;
    const iv = setInterval(() => {
      const r = rec.current, t = track.current;
      if (!r || !t) return;
      const now = Date.now();
      const dt = Math.min(5, (now - r.lastTick) / 1000);
      r.lastTick = now;
      const st = stateRef.current;
      if (st === 'recording' && autoPause && r.samples.length > 10 && t.stopped && now - r.lastFixAt < 20000) { setState('paused'); if (voice) say('Paused'); return; }
      if (st === 'paused') {
        if (!manualPause.current && !t.stopped) { setState('recording'); if (voice) say('Resumed'); }
        return;
      }
      r.moving += dt;
      const fix = t.lastFix;
      const prev = r.samples[r.samples.length - 1];
      // Slope from the last ~30 samples, for calories.
      const back = r.samples[Math.max(0, r.samples.length - 30)];
      const grade = back && t.distance - back.distance > 20 && t.altitude !== null ? ((t.altitude - back.altitude) / (t.distance - back.distance)) * 100 : 0;
      r.kcal += (outdoorKcalPerMin(r.sport, t.speed, Math.max(-10, Math.min(15, grade)), localWeightKg()) * dt) / 60;
      if (r.sport !== 'ride') r.estSteps += (stepsPerMin(t.speed * 3.6) * dt) / 60;
      const steps = r.sport === 'ride' ? undefined : r.motionSteps ? r.steps.steps : Math.round(r.estSteps);
      // Cadence: steps per minute over the last 15 s.
      const ago = r.samples[Math.max(0, r.samples.length - 15)];
      const cadence = steps !== undefined && ago?.steps !== undefined && prev ? Math.round(((steps - ago.steps) / Math.max(1, (now - ago.time.getTime()) / 1000)) * 60) : undefined;
      r.samples.push({
        time: new Date(now), distance: t.distance, speed: t.speed, altitude: t.altitude ?? prev?.altitude ?? 0,
        lat: fix?.lat, lon: fix?.lon, heartRate: r.hr, ...(steps !== undefined ? { steps, cadence: cadence && cadence > 20 ? cadence : undefined } : {}),
      });
      // Spoken update at each km.
      const km = Math.floor(t.distance / 1000);
      if (km > r.announced) {
        r.announced = km;
        const sp = splits(r.samples, 'km');
        const last = sp.filter((x) => !x.partial).pop();
        if (voice && last) say(`${km} kilometre${km > 1 ? 's' : ''}. ${r.sport === 'ride' ? `${last.speedKmh.toFixed(1)} kilometres an hour` : `Pace ${spokenPace(last.paceSPerKm)}`}${last.avgHr ? `. Heart rate ${last.avgHr}` : ''}.`);
      }
      if (r.samples.length % 15 === 0) {
        try { localStorage.setItem(SAVE_KEY, JSON.stringify({ sport: r.sport, stream: packStream(r.samples), moving: r.moving, kcal: r.kcal, announced: r.announced, at: now } satisfies Saved)); } catch { /* storage full */ }
      }
      reportLive({ kind: r.sport === 'ride' ? 'bike' : 'run', state: 'riding', name: `Outdoor ${sportName[r.sport].toLowerCase()}`, elapsedS: r.moving, distanceM: t.distance, speedKmh: t.speed * 3.6, hr: r.hr });
      setTick((x) => x + 1);
    }, 1000);
    return () => clearInterval(iv);
  }, [state, autoPause, voice]);

  const pause = () => { manualPause.current = true; setState('paused'); };
  // After a manual pause, start the line again from where you are (no straight line across the gap).
  const resumeRec = () => { manualPause.current = false; if (rec.current) rec.current.lastTick = Date.now(); if (track.current) track.current.lastFix = null; setState('recording'); };

  const finish = async () => {
    const r = rec.current, t = track.current;
    setState('done');
    window.removeEventListener('devicemotion', onMotion);
    void wake.current?.release().catch(() => {});
    if (!r || !t) return;
    if (voice) say(`${sportName[r.sport]} finished. ${(t.distance / 1000).toFixed(2)} kilometres.`);
    const samples = r.samples;
    // No strap? Fill heart rate from the Garmin watch's own readings (if it has synced).
    if (!samples.some((s) => s.heartRate) && samples.length) {
      try {
        const series = await garminDayHr(samples[0].time);
        fillHeartRate(samples, series);
      } catch { /* Garmin not set up: fill in later from History */ }
    }
    const w = summariseOutdoor(r.sport, samples, { name: defaultName(r.sport, samples[0]?.time ?? new Date()), kcal: r.kcal, movingS: r.moving, climbM: t.climb, descentM: t.descent, source: 'phone' });
    if (!w) { setError('Too short to save (under 30 seconds).'); localStorage.removeItem(SAVE_KEY); return; }
    saveWorkout(w);
    localStorage.removeItem(SAVE_KEY);
    setSaved(w);
  };
  const discard = () => { if (!confirm('Throw away this recording?')) return; rec.current = null; localStorage.removeItem(SAVE_KEY); setState('setup'); };

  // ---- Screens ----
  const r = rec.current, t = track.current;
  const points = useMemo(() => (r ? r.samples.slice() : []), [tick, r]); // eslint-disable-line react-hooks/exhaustive-deps
  const gpsOld = !gps || Date.now() - gps.at > 15000;

  if (state === 'done' && saved) return <SessionDetail w={saved} backLabel="← Record another" onBack={() => { setSaved(null); rec.current = null; setState('setup'); }} onDeleted={() => { setSaved(null); rec.current = null; setState('setup'); }} onChanged={setSaved} />;

  if (state === 'setup' || state === 'done') {
    return (
      <div className="outdoor">
        <h1>📍 Outdoor</h1>
        <p className="muted">Record a walk, run or ride with your phone’s GPS. You get distance, pace, steps, heart rate, height and calories every second, a spoken update every km, and afterwards the route on a map with each km’s vitals.</p>
        {resume && (
          <div className="warn" onClick={() => void begin(resume)}>
            You have an unfinished {sportName[resume.sport].toLowerCase()} ({(unpackStream(resume.stream).slice(-1)[0]?.distance / 1000 || 0).toFixed(2)} km). Tap to carry on with it.
            <button className="secondary" style={{ marginLeft: 10 }} onClick={(e) => { e.stopPropagation(); localStorage.removeItem(SAVE_KEY); setResume(null); }}>Throw away</button>
          </div>
        )}
        <div className="sport-pick">
          {SPORTS.map((s) => <button key={s.id} className={sport === s.id ? '' : 'secondary'} onClick={() => setSport(s.id)}><span>{s.icon}</span>{s.label}</button>)}
        </div>
        <div className="adjust">
          <label><input type="checkbox" checked={autoPause} onChange={(e) => setAutoPause(e.target.checked)} /> Pause when I stop</label>
          <label><input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} /> Speak each km</label>
          {'bluetooth' in navigator && <button className="secondary" onClick={connectHr}>{hrm ? `❤️ ${hrm.name}` : '❤️ Connect heart-rate strap'}</button>}
        </div>
        <p className="muted">GPS: {gps ? (gpsOld ? 'waiting for a signal…' : `ready, accurate to ${gps.acc} m${gps.acc > 30 ? ' (step outside for a better signal)' : ''}`) : 'waiting for a signal… (allow location when asked)'}</p>
        {error && <p className="warn">{error}</p>}
        <button className="big-go" onClick={() => void begin()}>Start {sportName[sport].toLowerCase()}</button>
        <div className="card">
          <h3>Heart rate and other vitals</h3>
          <ul className="muted small">
            <li>Wear your Garmin: if no strap is connected, heart rate is filled in from the watch’s readings once it has synced (you can also do this later from History).</li>
            <li>Steps come from your phone’s motion sensor (keep it in a pocket or your hand), or are estimated from your speed.</li>
            <li>For the full set from the watch itself (heart rate every second, cadence, steps), record on your Garmin and use <a href="#/history">History › Import</a>.</li>
            <li>Keep this page open: phones stop sharing GPS with web pages when the screen locks. The screen is kept on while recording.</li>
          </ul>
        </div>
      </div>
    );
  }

  // Recording / paused
  const last = r?.samples[r.samples.length - 1];
  const dist = t?.distance ?? 0;
  const moving = r?.moving ?? 0;
  const done = r ? splits(r.samples, 'km') : [];
  const lastKm = done.filter((x) => !x.partial).pop();
  const ride = sport === 'ride';
  const curPace = t && t.speed > 0.3 ? 1000 / t.speed : 0;
  const avgPace = dist > 20 ? moving / (dist / 1000) : 0;
  return (
    <div className="outdoor recording">
      <div className={`rec-status ${state}`}>{state === 'paused' ? '⏸ Paused' : '● Recording'} · {SPORTS.find((s) => s.id === sport)?.icon} {sportName[sport]}
        {gpsOld ? <span className="warn-text"> · no GPS signal</span> : gps && gps.acc > 30 ? <span className="warn-text"> · weak GPS ({gps.acc} m)</span> : null}
        {!wakeOk && <span className="warn-text"> · keep the screen on</span>}
      </div>
      <div className="metrics">
        <div className="metric big"><span className="label">Time</span><span className="value">{fmtDur(moving)}</span></div>
        <div className="metric big"><span className="label">Distance</span><span className="value">{(dist / 1000).toFixed(2)}<small> km</small></span></div>
        {ride
          ? <div className="metric"><span className="label">Speed</span><span className="value">{((t?.speed ?? 0) * 3.6).toFixed(1)}<small> km/h</small></span><small>avg {moving ? ((dist / moving) * 3.6).toFixed(1) : '–'}</small></div>
          : <div className="metric"><span className="label">Pace</span><span className="value">{fmtPace(curPace)}<small> /km</small></span><small>avg {fmtPace(avgPace)}</small></div>}
        <div className="metric"><span className="label">Heart rate</span><span className="value">{last?.heartRate ?? '–'}<small> bpm</small></span><small>{hrm ? hrm.name : 'from Garmin afterwards'}</small></div>
        {!ride && <div className="metric"><span className="label">Steps</span><span className="value">{(last?.steps ?? 0).toLocaleString()}</span><small>{last?.cadence ? `${last.cadence} /min` : r?.motionSteps ? 'motion sensor' : 'estimated'}</small></div>}
        <div className="metric"><span className="label">Climb</span><span className="value">{Math.round(t?.climb ?? 0)}<small> m</small></span><small>height {t?.altitude !== null && t?.altitude !== undefined ? `${Math.round(t.altitude)} m` : '–'}</small></div>
        <div className="metric"><span className="label">Calories</span><span className="value">{Math.round(r?.kcal ?? 0)}</span></div>
        <div className="metric"><span className="label">Last km</span><span className="value">{lastKm ? (ride ? `${lastKm.speedKmh.toFixed(1)}` : fmtPace(lastKm.paceSPerKm)) : '–'}<small>{ride ? ' km/h' : ' /km'}</small></span><small>{lastKm?.avgHr ? `${lastKm.avgHr} bpm` : `km ${Math.floor(dist / 1000) + 1}: ${Math.round(dist % 1000)} m`}</small></div>
      </div>
      <RouteMap points={points} follow labels={done.filter((x) => !x.partial).map((x) => ({ i: x.to, text: String(x.n) }))} height="42vh" />
      <div className="rec-buttons">
        {state === 'recording' ? <button className="secondary" onClick={pause}>⏸ Pause</button> : <button onClick={resumeRec}>▶ Resume</button>}
        <button className="stop" onClick={() => void finish()}>■ Finish</button>
        {'bluetooth' in navigator && !hrm && <button className="secondary" onClick={connectHr}>❤️ Strap</button>}
        <button className="secondary" onClick={discard}>Discard</button>
      </div>
      {error && <p className="warn">{error}</p>}
    </div>
  );
}
