// Personal trainer: webcam body tracking, rep counting, form coaching and guided workouts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { listCameras, cameraNames } from './darts/cameras';
import { BONES, EXERCISES, exerciseById, inView, RepCounter, type Exercise, type Pt } from './trainer/pose';
import { kcalFor, lastKg, nextKg, PLANS, rememberKg, type Plan, type PlanSet } from './trainer/plans';
import { busy, praise, say, voiceOn } from './trainer/coach';
import { detect, loadTracker } from './trainer/tracker';
import { reportLive, saveWorkout } from './activity';
import { useVoiceCommands } from './voice/commands';

type Stage = 'idle' | 'ready' | 'set' | 'rest' | 'done';
interface SetResult { ex: string; reps: number; target?: number; seconds: number; targetS?: number; formPct: number; kg?: number }
const READY_S = 8, READY_WEIGHTS_S = 12;
const readyS = (ex: Exercise | null) => (ex?.equip ? READY_WEIGHTS_S : READY_S);
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

export function TrainerPage() {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [camId, setCamId] = useState(localStorage.getItem('trainer.cam') ?? '');
  const [camOn, setCamOn] = useState(false);
  const [msg, setMsg] = useState('');
  const [voice, setVoice] = useState(voiceOn());
  const [weight, setWeight] = useState(Number(localStorage.getItem('trainer.weightKg') ?? 80));
  const [planId, setPlanId] = useState('starter');
  const [freeEx, setFreeEx] = useState('squat');

  // Session state lives in a ref so the video loop can update it without re-rendering every frame.
  const s = useRef({
    stage: 'idle' as Stage, plan: null as Plan | null, idx: 0, set: null as PlanSet | null, counter: null as RepCounter | null,
    stageStart: 0, sessionStart: 0, results: [] as SetResult[], cue: '', cueAt: 0, visible: true, lastCount: 0, holdSpoken: 0,
  });
  const [, setTick] = useState(0);
  const redraw = () => setTick((n) => n + 1);

  useEffect(() => { listCameras().then(setCams, () => {}); }, []);

  const startCamera = async () => {
    setMsg('Starting camera and loading body tracking…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: camId ? { exact: camId } : undefined, width: { ideal: 1280 }, height: { ideal: 720 } } });
      video.current!.srcObject = stream; await video.current!.play();
      await loadTracker();
      setCamOn(true); setMsg('');
      setCams(await listCameras());
    } catch (e) { setMsg(`Couldn't start: ${(e as Error).message}`); }
  };
  useEffect(() => () => { (video.current?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop()); speechSynthesis?.cancel(); }, []);

  const current = (): Exercise | null => (s.current.set ? exerciseById(s.current.set.ex) : null);

  const beginReady = useCallback((idx: number) => {
    const st = s.current; const set = st.plan ? st.plan.sets[idx] : { ex: freeEx, restS: 0 };
    st.idx = idx; st.set = set; st.stage = 'ready'; st.stageStart = performance.now(); st.counter = null; st.cue = '';
    const ex = exerciseById(set.ex);
    if (ex.equip?.dumbbells && !lastKg(ex.id)) rememberKg(ex.id, ex.equip.dumbbells === 1 ? 12 : 8);
    const kg = ex.equip?.dumbbells ? ` with ${lastKg(ex.id)} kilos` : '';
    say(`${st.plan ? (idx === 0 ? "Let's go. " : 'Next up, ') : ''}${set.reps ? `${set.reps} ` : ''}${ex.name}${kg}${set.seconds ? `, ${set.seconds} seconds` : ''}. ${ex.setup}`, { urgent: true });
    redraw();
  }, [freeEx]);

  const start = (free: boolean) => {
    const st = s.current;
    st.plan = free ? null : PLANS.find((p) => p.id === planId)!; st.results = []; st.sessionStart = Date.now();
    beginReady(0);
  };

  const finishSet = useCallback(() => {
    const st = s.current; const c = st.counter; if (!c || !st.set) return;
    const ex = c.ex; const secs = (performance.now() - st.stageStart) / 1000;
    st.results.push({ ex: ex.id, reps: c.reps, target: st.set.reps, seconds: ex.kind === 'hold' ? Math.round(c.holdS) : Math.round(secs), targetS: st.set.seconds, formPct: ex.kind === 'hold' ? Math.round((c.holdS / Math.max(1, secs)) * 100) : c.avgScore, kg: ex.equip?.dumbbells ? lastKg(ex.id) : undefined });
    const more = st.plan && st.idx + 1 < st.plan.sets.length;
    if (!more) { st.stage = 'done'; say('Workout complete. Brilliant effort!', { urgent: true }); saveSession(); }
    else if (st.set.restS > 0) { st.stage = 'rest'; st.stageStart = performance.now(); say(`${praise()}. Rest for ${st.set.restS} seconds.`, { urgent: true }); }
    else beginReady(st.idx + 1);
    redraw();
  }, [beginReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveSession = () => {
    const st = s.current; const durationS = Math.round((Date.now() - st.sessionStart) / 1000);
    const reps = st.results.reduce((a, r) => a + r.reps, 0);
    const scored = st.results.filter((r) => r.formPct > 0);
    const kcal = st.results.reduce((a, r) => a + kcalFor(exerciseById(r.ex).met, weight, r.seconds), 0);
    // Weight suggestions for next time, from the last set of each dumbbell exercise.
    const lastSets = new Map<string, SetResult>(); st.results.forEach((r) => { if (r.kg) lastSets.set(r.ex, r); });
    lastSets.forEach((r) => rememberKg(r.ex, nextKg(r.kg!, r.reps, r.target, r.formPct).kg));
    const volumeKg = st.results.reduce((a, r) => a + (r.kg ? r.kg * r.reps * (exerciseById(r.ex).equip?.dumbbells ?? 1) : 0), 0);
    if (durationS < 60) return;
    saveWorkout({
      kind: 'strength', name: st.plan?.name ?? `Free: ${exerciseById(st.results[0]?.ex ?? 'squat').name}`, start: new Date(st.sessionStart).toISOString(),
      durationS, distanceM: 0, avgSpeedKmh: 0, reps, kcal: Math.round(kcal), volumeKg: volumeKg || undefined,
      formPct: scored.length ? Math.round(scored.reduce((a, r) => a + r.formPct, 0) / scored.length) : undefined,
    });
  };

  // The video loop: track the body, count reps, coach, and draw the skeleton.
  useEffect(() => {
    if (!camOn) return;
    let raf = 0, lastVideoT = -1, lastUi = 0, stopped = false;
    const loop = async () => {
      if (stopped) return;
      raf = requestAnimationFrame(loop);
      const v = video.current, cv = canvas.current; if (!v || !cv || v.readyState < 2) return;
      if (v.currentTime === lastVideoT) return; lastVideoT = v.currentTime;
      const tracker = await loadTracker();
      const now = performance.now();
      const lm = detect(tracker, v, now);
      const st = s.current; const ex = current();
      const aspect = v.videoWidth / v.videoHeight;
      let cues: string[] = [];

      if (st.stage === 'ready' && now - st.stageStart > readyS(ex) * 1000 && !busy()) {
        st.stage = 'set'; st.stageStart = now; st.counter = new RepCounter(ex!); st.lastCount = 0; st.holdSpoken = 0;
        say(ex!.kind === 'hold' ? 'Hold it… go!' : 'Go!', { urgent: true });
      }
      if (st.stage === 'rest' && now - st.stageStart > (st.set?.restS ?? 0) * 1000) beginReady(st.idx + 1);

      if (lm && ex && (st.stage === 'set' || st.stage === 'ready')) {
        st.visible = inView(ex, lm);
        if (!st.visible) { if (st.stage === 'set') say('Step back so I can see all of you', { gapMs: 8000 }); }
        else if (st.stage === 'set' && st.counter) {
          const r = st.counter.update(lm, aspect, now);
          cues = r.cues;
          if (r.rep) {
            const n = r.rep.rep; const target = st.set?.reps;
            if (target && n >= target) { finishSet(); }
            else if (target && target - n <= 3 && target - n > 0) say(target - n === 1 ? 'Last one!' : `${target - n} more`, { urgent: true });
            else if (r.rep.issues.length && !busy()) say(r.rep.issues[0], { gapMs: 6000 });
            else say(n <= 10 ? WORDS[n] : String(n), { urgent: true });
          } else if (cues.length && !busy()) say(cues[0], { gapMs: 7000 });
          if (ex.kind === 'hold' && st.counter && st.set?.seconds) {
            const left = Math.ceil(st.set.seconds - st.counter.holdS);
            if (left <= 0) finishSet();
            else if (left <= 5 && left !== st.holdSpoken) { st.holdSpoken = left; say(String(left), { urgent: true }); }
            else if (Math.abs(st.counter.holdS - st.set.seconds / 2) < 0.1 && st.holdSpoken !== -1) { st.holdSpoken = -1; say('Halfway, keep holding'); }
          }
        }
        if (cues.length) { st.cue = cues[0]; st.cueAt = now; } else if (now - st.cueAt > 1500) st.cue = '';
        const sec = Math.floor((now - st.stageStart) / 1000);
        if (st.stage === 'set') reportLive({ kind: 'strength', state: 'running', name: st.plan?.name ?? 'Free training', elapsedS: Math.round((Date.now() - st.sessionStart) / 1000), distanceM: 0, speedKmh: 0, exercise: ex.name, reps: st.counter?.reps ?? 0, target: st.set?.reps, formPct: st.counter?.avgScore || undefined, kg: ex.equip?.dumbbells ? lastKg(ex.id) : undefined });
        void sec;
      }

      // Draw.
      cv.width = v.videoWidth; cv.height = v.videoHeight;
      const g = cv.getContext('2d')!; g.clearRect(0, 0, cv.width, cv.height);
      if (lm) drawSkeleton(g, lm, cv.width, cv.height, cues.length ? '#ffb020' : '#3ddc84');
      if (now - lastUi > 100) { lastUi = now; redraw(); }
    };
    raf = requestAnimationFrame(loop);
    return () => { stopped = true; cancelAnimationFrame(raf); };
  }, [camOn, beginReady, finishSet]); // eslint-disable-line react-hooks/exhaustive-deps

  const st = s.current; const ex = current(); const c = st.counter;
  const now = performance.now();
  const endWorkout = () => { finishSet(); s.current.stage = 'done'; speechSynthesis.cancel(); saveSession(); redraw(); };
  const voiceCmd = useVoiceCommands(camOn && ['ready', 'set', 'rest'].includes(st.stage), {
    next: ['next', 'done', 'skip'], rest: ['skip rest', 'ready'], finish: ['finish', 'end workout', 'stop workout'], status: ['how many', 'status', 'repeat'],
    heavier: ['heavier', 'add weight'], lighter: ['lighter', 'less weight'],
  }, {
    next: () => { if (s.current.stage === 'set') finishSet(); else if (s.current.stage === 'rest' || s.current.stage === 'ready') beginReady(s.current.stage === 'rest' ? s.current.idx + 1 : s.current.idx); },
    rest: () => { if (s.current.stage === 'rest') beginReady(s.current.idx + 1); },
    finish: endWorkout,
    status: () => { const cc = s.current.counter; say(cc ? `${cc.reps} reps${s.current.set?.reps ? ` of ${s.current.set.reps}` : ''}` : 'Get ready', { urgent: true }); },
    heavier: () => { const e = current(); if (e?.equip?.dumbbells) { rememberKg(e.id, lastKg(e.id) + 1); say(`${lastKg(e.id)} kilos`, { urgent: true }); redraw(); } },
    lighter: () => { const e = current(); if (e?.equip?.dumbbells) { rememberKg(e.id, Math.max(0, lastKg(e.id) - 1)); say(`${lastKg(e.id)} kilos`, { urgent: true }); redraw(); } },
  });
  const plan = PLANS.find((p) => p.id === planId)!;
  const left = (secs: number) => Math.max(0, Math.ceil(secs - (now - st.stageStart) / 1000));
  const meter = c && ex && ex.kind === 'reps' ? Math.max(0, Math.min(1, (c.value - ex.down) / (ex.up - ex.down))) : null;

  return (
    <div className="trainer">
      <header className="top"><h1>Personal trainer</h1>{voiceCmd.status !== 'off' && <span className={`voice-pill ${voiceCmd.status === 'error' ? 'off' : ''}`}>🎙️ {voiceCmd.status === 'error' ? 'Microphone blocked' : `Say "next", "skip rest", "heavier" or "finish"${voiceCmd.heard ? ` · heard: ${voiceCmd.heard}` : ''}`}</span>}</header>
      <div className="trainer-grid">
        <div className="mirror">
          <video ref={video} playsInline muted />
          <canvas ref={canvas} />
          {!camOn && <div className="mirror-empty"><p>Point a webcam at the space where you'll exercise, about 2–3 metres back, so your whole body fits in the picture.</p></div>}
          {camOn && st.stage !== 'idle' && (
            <div className="hud">
              {ex && <div className="hud-ex">{ex.name}{ex.equip?.dumbbells ? <span className="hud-kg">{lastKg(ex.id)} kg</span> : null}{st.plan && <small> · set {st.idx + 1} of {st.plan.sets.length}</small>}</div>}
              {st.stage === 'ready' && <div className="hud-big">{left(readyS(ex)) || 'Go'}</div>}
              {st.stage === 'ready' && ex && <div className="hud-note">{ex.setup}</div>}
              {st.stage === 'set' && c && ex?.kind === 'reps' && <div className="hud-big">{c.reps}{st.set?.reps ? <small>/{st.set.reps}</small> : null}</div>}
              {st.stage === 'set' && c && ex?.kind === 'hold' && <div className={`hud-big ${c.holdingNow ? '' : 'dim'}`}>{st.set?.seconds ? Math.max(0, Math.ceil(st.set.seconds - c.holdS)) : Math.floor(c.holdS)}<small>s</small></div>}
              {st.stage === 'rest' && <div className="hud-big">{left(st.set?.restS ?? 0)}<small>s rest</small></div>}
              {st.stage === 'rest' && st.plan && st.idx + 1 < st.plan.sets.length && <div className="hud-note">Next: {exerciseById(st.plan.sets[st.idx + 1].ex).name}</div>}
              {st.stage === 'set' && !st.visible && <div className="hud-cue warn">Step back so I can see all of you</div>}
              {st.stage === 'set' && st.visible && st.cue && <div className="hud-cue">{st.cue}</div>}
              {st.stage === 'set' && c && c.scores.length > 0 && <div className="hud-form">Form {c.avgScore}%</div>}
              {meter !== null && <div className="hud-meter"><div style={{ height: `${(1 - meter) * 100}%` }} /></div>}
              {st.stage === 'done' && <div className="hud-big">Done!</div>}
            </div>
          )}
        </div>

        <aside className="panel trainer-side">
          {!camOn ? (
            <>
              <label>Camera <select value={camId} onChange={(e) => { setCamId(e.target.value); localStorage.setItem('trainer.cam', e.target.value); }}>
                <option value="">Default camera</option>
                {cams.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{cameraNames(cams)[i]}</option>)}
              </select></label>
              <button className="primary" onClick={startCamera}>Start camera</button>
              {msg && <p className="muted small">{msg}</p>}
              <p className="muted small">Tracking runs on this computer. Video is never uploaded.</p>
            </>
          ) : st.stage === 'idle' || st.stage === 'done' ? (
            <>
              {st.stage === 'done' && <Summary results={st.results} />}
              <h3>Guided workout</h3>
              <div className="plan-list">{PLANS.map((p) => (
                <button key={p.id} className={`plan ${p.id === planId ? 'on' : ''}`} onClick={() => setPlanId(p.id)}><b>{p.name}{p.weights ? ' 🏋️' : ''}</b><span>{p.text}</span></button>
              ))}</div>
              <button className="primary" onClick={() => start(false)}>Start {plan.name}</button>
              <h3>Free training</h3>
              <div className="row"><select value={freeEx} onChange={(e) => setFreeEx(e.target.value)}>{EXERCISES.map((e) => <option key={e.id} value={e.id}>{e.name}{e.equip?.dumbbells ? ' (dumbbells)' : ''}</option>)}</select>
                <button onClick={() => start(true)}>Start</button></div>
              <label className="check"><input type="checkbox" checked={voice} onChange={(e) => { setVoice(e.target.checked); localStorage.setItem('trainer.voice', e.target.checked ? '1' : '0'); }} /> Voice coach</label>
              <label>Your weight (for calories) <input type="number" style={{ width: 70 }} value={weight} onChange={(e) => { setWeight(Number(e.target.value)); localStorage.setItem('trainer.weightKg', e.target.value); }} /> kg</label>
            </>
          ) : (
            <>
              {st.plan && <ol className="plan-steps">{st.plan.sets.map((p, i) => (
                <li key={i} className={i === st.idx ? 'on' : i < st.idx ? 'done' : ''}>{exerciseById(p.ex).name} {p.reps ? `× ${p.reps}` : `${p.seconds}s`}</li>
              ))}</ol>}
              <WeightStepper ex={st.stage === 'rest' && st.plan && st.idx + 1 < st.plan.sets.length ? exerciseById(st.plan.sets[st.idx + 1].ex) : ex} onChange={redraw} />
              {st.stage === 'set' && <button onClick={finishSet}>{st.plan ? 'Next exercise' : 'Finish'}</button>}
              {st.stage === 'rest' && <button onClick={() => beginReady(st.idx + 1)}>Skip rest</button>}
              <button className="danger" onClick={endWorkout}>End workout</button>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function Summary({ results }: { results: SetResult[] }) {
  if (!results.length) return null;
  const reps = results.reduce((a, r) => a + r.reps, 0);
  const volume = results.reduce((a, r) => a + (r.kg ? r.kg * r.reps * (exerciseById(r.ex).equip?.dumbbells ?? 1) : 0), 0);
  const lastSets = new Map<string, SetResult>(); results.forEach((r) => { if (r.kg) lastSets.set(r.ex, r); });
  const advice = [...lastSets.values()].map((r) => { const n = nextKg(r.kg!, r.reps, r.target, r.formPct); return [exerciseById(r.ex).name, n.kg, n.why] as const; });
  return (
    <div className="trainer-summary">
      <h3>Workout summary</h3>
      <p><b>{reps}</b> reps · {mmss(results.reduce((a, r) => a + r.seconds, 0))} working</p>
      <table className="steps"><thead><tr><th>Exercise</th><th>Weight</th><th>Done</th><th>Form</th></tr></thead><tbody>
        {results.map((r, i) => <tr key={i}><td>{exerciseById(r.ex).name}</td><td>{r.kg ? `${r.kg} kg` : '–'}</td><td>{exerciseById(r.ex).kind === 'hold' ? `${r.seconds}s` : `${r.reps}${r.target ? ` / ${r.target}` : ''}`}</td><td>{r.formPct ? `${r.formPct}%` : '–'}</td></tr>)}
      </tbody></table>
      {volume > 0 && <p>Total lifted: <b>{Math.round(volume).toLocaleString('en-GB')} kg</b></p>}
      {advice.length > 0 && <><h4>Next time</h4><ul className="advice">{advice.map(([name, kg, why]) => <li key={name}><b>{name}: {kg} kg</b>. {why}</li>)}</ul></>}
      <p className="muted small">Saved to Health if you've unlocked it with your app key.</p>
    </div>
  );
}

function WeightStepper({ ex, onChange }: { ex: Exercise | null; onChange: () => void }) {
  if (!ex?.equip?.dumbbells) return null;
  const kg = lastKg(ex.id);
  const set = (v: number) => { rememberKg(ex.id, Math.max(0, Math.round(v * 2) / 2)); onChange(); };
  return (
    <div className="weight-stepper">
      <span>{ex.name}: {ex.equip.dumbbells === 2 ? 'each dumbbell' : 'dumbbell'}{ex.equip.bench ? ' · bench' : ''}</span>
      <div className="row"><button onClick={() => set(kg - 1)}>−1</button><input type="number" step={0.5} value={kg} onChange={(e) => set(Number(e.target.value))} /><span>kg</span><button onClick={() => set(kg + 1)}>+1</button></div>
    </div>
  );
}

function drawSkeleton(g: CanvasRenderingContext2D, lm: Pt[], w: number, h: number, colour: string) {
  g.lineWidth = Math.max(3, w / 250); g.lineCap = 'round'; g.strokeStyle = colour;
  for (const [a, b] of BONES) {
    if ((lm[a].visibility ?? 1) < 0.4 || (lm[b].visibility ?? 1) < 0.4) continue;
    g.beginPath(); g.moveTo(lm[a].x * w, lm[a].y * h); g.lineTo(lm[b].x * w, lm[b].y * h); g.stroke();
  }
  g.fillStyle = '#fff';
  for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    if ((lm[i].visibility ?? 1) < 0.4) continue;
    g.beginPath(); g.arc(lm[i].x * w, lm[i].y * h, Math.max(4, w / 180), 0, Math.PI * 2); g.fill();
  }
}
