// Body (#/body): weight against your goal line with your weekly rate, a lose / gain / hold range,
// and progress photos on a timeline with a before/after slider.
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyGate } from './SettingsPage';
import { api } from './api';
import { getAppKey } from './strava';
import { healthHistory, healthStates, resolveMetrics } from './health/api';
import { weeklyRate, dailyWeights, etaDate, type BodyGoal, type WeightPoint } from './health/bodyGoal';

interface Photo { id: string; at: string; pose: 'front' | 'side' | 'back'; note?: string; weightKg?: number }

export function BodyPage() {
  return <><header><h1>Body</h1></header><KeyGate><BodyBody /></KeyGate></>;
}

function BodyBody() {
  const [points, setPoints] = useState<WeightPoint[]>([]);
  const [goal, setGoal] = useState<BodyGoal | null>(null);
  const [days, setDays] = useState(90);
  const [msg, setMsg] = useState('');
  const [kg, setKg] = useState('');
  const load = async () => {
    const own = await api<{ weighIns: { time: string; weightKg: number }[] }>('/api/body').then((r) => r.weighIns.map((w) => ({ t: Date.parse(w.time), kg: w.weightKg, src: 'Pulse' })), () => []);
    let ha: WeightPoint[] = [];
    try {
      const st = await healthStates();
      const m = st.configured ? resolveMetrics(st.sensors).find((x) => x.metric.key === 'weight') : undefined;
      if (m) { const h = await healthHistory([m.sensor.id], 365); ha = (h[m.sensor.id] ?? []).map(([t, v]) => ({ t, kg: v, src: m.sensor.source })); }
    } catch { /* no Home Assistant */ }
    setPoints([...own, ...ha].filter((p) => p.kg > 20 && p.kg < 400).sort((a, b) => a.t - b.t));
  };
  useEffect(() => { load(); api<{ goal: BodyGoal | null }>('/api/bodygoal').then((r) => setGoal(r.goal), () => {}); }, []);

  const daily = useMemo(() => dailyWeights(points), [points]);
  const latest = daily.at(-1);
  const rate = weeklyRate(daily);
  const shown = daily.filter((p) => p.t >= Date.now() - days * 86400_000);
  const addWeight = async () => {
    const v = Number(kg.replace(',', '.')); if (!(v > 20 && v < 400)) { setMsg('Enter your weight in kg.'); return; }
    try { await api('/api/body', { method: 'POST', body: { time: new Date().toISOString(), weightKg: v, source: 'manual' } }); setKg(''); setMsg('Saved.'); load(); } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <>
      <section className="panel">
        <div className="metrics">
          <div className="metric"><span className="label">Weight</span><span className="value">{latest ? latest.kg.toFixed(1) : '–'} <small>kg</small></span></div>
          <div className="metric"><span className="label">Weekly rate (4 weeks)</span><span className="value">{rate == null ? '–' : `${rate > 0 ? '+' : ''}${rate.toFixed(2)}`} <small>kg/week</small></span></div>
          {goal?.targetKg != null && <div className="metric"><span className="label">Goal</span><span className="value">{goal.mode === 'hold' ? `${goal.targetKg} ± ${goal.rangeKg}` : goal.targetKg} <small>kg</small></span></div>}
        </div>
        <GoalLine goal={goal} latest={latest?.kg ?? null} rate={rate} />
        <div className="row wrap" style={{ marginTop: 8 }}>
          {[30, 90, 365].map((d) => <button key={d} className={days === d ? 'primary' : 'secondary'} onClick={() => setDays(d)}>{d === 365 ? '1 year' : `${d} days`}</button>)}
        </div>
        <WeightChart points={shown} goal={goal} />
        <form className="row wrap" onSubmit={(e) => { e.preventDefault(); addWeight(); }}>
          <label>Log weight <input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} placeholder="kg" style={{ width: 80 }} /></label><button>Save</button>
          <span className="muted small">Scale, Withings, Garmin and Apple Health weights come in on their own.</span>
        </form>
        {msg && <p className="muted small">{msg}</p>}
      </section>
      <GoalEditor goal={goal} latest={latest?.kg ?? null} onSaved={setGoal} />
      <Photos latestKg={latest?.kg} />
    </>
  );
}

function GoalLine({ goal, latest, rate }: { goal: BodyGoal | null; latest: number | null; rate: number | null }) {
  if (!goal || goal.targetKg == null || latest == null) return <p className="muted small">Set a goal below to see a goal line and when you'll reach it.</p>;
  if (goal.mode === 'hold') {
    const off = latest - goal.targetKg;
    return <p className="small">{Math.abs(off) <= goal.rangeKg ? `Holding nicely: ${latest.toFixed(1)} kg is inside ${goal.targetKg - goal.rangeKg}-${goal.targetKg + goal.rangeKg} kg.` : `${Math.abs(off).toFixed(1)} kg ${off > 0 ? 'above' : 'below'} your range.`}</p>;
  }
  const left = goal.targetKg - latest;
  if ((goal.mode === 'lose' && left >= 0) || (goal.mode === 'gain' && left <= 0)) return <p className="small">Goal reached: {latest.toFixed(1)} kg. Switch to “hold” to keep it there.</p>;
  const eta = etaDate(latest, goal.targetKg, rate);
  const want = goal.mode === 'lose' ? -goal.ratePerWeek : goal.ratePerWeek;
  const pace = rate == null ? '' : Math.sign(rate) !== Math.sign(want) ? ` You're moving the other way at the moment (${rate > 0 ? '+' : ''}${rate.toFixed(2)} kg/week).` : Math.abs(rate) > Math.abs(want) * 1.5 ? ` That's faster than your ${goal.ratePerWeek} kg/week plan; slower is easier to keep.` : Math.abs(rate) < Math.abs(want) * 0.5 ? ` A bit slower than your ${goal.ratePerWeek} kg/week plan.` : ' Right on your planned pace.';
  return <p className="small">{Math.abs(left).toFixed(1)} kg to go{eta ? `, around ${eta.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} at this rate` : ''}.{pace}</p>;
}

function GoalEditor({ goal, latest, onSaved }: { goal: BodyGoal | null; latest: number | null; onSaved: (g: BodyGoal) => void }) {
  const [g, setG] = useState<BodyGoal>(() => goal ?? { mode: 'hold', targetKg: latest, rangeKg: 1.5, ratePerWeek: 0.5 });
  useEffect(() => { if (goal) setG(goal); }, [goal]);
  const [open, setOpen] = useState(false);
  const save = async () => { const r = await api<{ goal: BodyGoal }>('/api/bodygoal', { method: 'PUT', body: g }); onSaved(r.goal); setOpen(false); };
  if (!open) return <section className="panel"><button className="secondary" onClick={() => { if (!goal && latest) setG({ ...g, targetKg: latest }); setOpen(true); }}>{goal ? 'Change weight goal' : 'Set a weight goal'}</button></section>;
  return (
    <section className="panel">
      <h3>Weight goal</h3>
      <div className="seg">{(['lose', 'hold', 'gain'] as const).map((m) => <button key={m} className={g.mode === m ? 'on' : ''} onClick={() => setG({ ...g, mode: m })}>{m[0].toUpperCase() + m.slice(1)}</button>)}</div>
      <div className="row wrap">
        <label>Target <input type="number" step={0.1} value={g.targetKg ?? ''} onChange={(e) => setG({ ...g, targetKg: e.target.value === '' ? null : Number(e.target.value) })} style={{ width: 80 }} /> kg</label>
        {g.mode === 'hold' ? <label>Range ± <input type="number" step={0.5} min={0.5} max={5} value={g.rangeKg} onChange={(e) => setG({ ...g, rangeKg: Number(e.target.value) })} style={{ width: 60 }} /> kg</label>
          : <label>Pace <input type="number" step={0.1} min={0.1} max={1.5} value={g.ratePerWeek} onChange={(e) => setG({ ...g, ratePerWeek: Number(e.target.value) })} style={{ width: 60 }} /> kg/week</label>}
      </div>
      <p className="muted small">{g.mode === 'lose' ? 'About 0.5% of your body weight a week keeps most of your muscle.' : g.mode === 'gain' ? 'For lean gains, 0.1 to 0.3 kg a week is plenty.' : 'Day-to-day swings of a kilo or so are just water and food.'}</p>
      <div className="row"><button className="secondary" onClick={() => setOpen(false)}>Cancel</button><button className="primary" onClick={save}>Save goal</button></div>
    </section>
  );
}

/** Weight dots, a 7-day average line, the goal line (or hold band). Hover for the date and value. */
function WeightChart({ points, goal }: { points: WeightPoint[]; goal: BodyGoal | null }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <p className="muted">Not enough weigh-ins in this period yet.</p>;
  const W = 800, H = 260, L = 44, R = 12, T = 12, B = 26;
  const vals = points.map((p) => p.kg);
  if (goal?.targetKg != null) { vals.push(goal.targetKg); if (goal.mode === 'hold') vals.push(goal.targetKg - goal.rangeKg, goal.targetKg + goal.rangeKg); }
  const lo = Math.floor(Math.min(...vals) - 0.5), hi = Math.ceil(Math.max(...vals) + 0.5);
  const t0 = points[0].t, t1 = points.at(-1)!.t;
  const x = (t: number) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / Math.max(0.1, hi - lo)) * (H - T - B);
  const avg = points.map((p, i) => { const w = points.filter((q) => q.t <= p.t && q.t > p.t - 7 * 86400_000); void i; return [p.t, w.reduce((a, q) => a + q.kg, 0) / w.length] as [number, number]; });
  const path = avg.map(([t, v], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const h = hover != null ? points[hover] : null;
  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="line-chart" onMouseLeave={() => setHover(null)} onMouseMove={(e) => {
        const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W;
        let bi = 0, bd = Infinity; points.forEach((p, i) => { const d = Math.abs(x(p.t) - px); if (d < bd) { bd = d; bi = i; } }); setHover(bi);
      }}>
        {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 6} y={y(v) + 4} textAnchor="end" className="axis">{v.toFixed(0)}</text></g>)}
        {goal?.targetKg != null && goal.mode === 'hold' && <rect x={L} width={W - L - R} y={y(goal.targetKg + goal.rangeKg)} height={y(goal.targetKg - goal.rangeKg) - y(goal.targetKg + goal.rangeKg)} className="goal-band" />}
        {goal?.targetKg != null && <><line x1={L} x2={W - R} y1={y(goal.targetKg)} y2={y(goal.targetKg)} className="goal-line" /><text x={W - R} y={y(goal.targetKg) - 4} textAnchor="end" className="axis">goal {goal.targetKg} kg</text></>}
        {points.map((p, i) => <circle key={i} cx={x(p.t)} cy={y(p.kg)} r={2.5} className="dot" />)}
        <path d={path} className="avg-line" fill="none" />
        {h && <><line x1={x(h.t)} x2={x(h.t)} y1={T} y2={H - B} className="crosshair" /><circle cx={x(h.t)} cy={y(h.kg)} r={4.5} className="dot hi" /></>}
        <text x={L} y={H - 6} className="axis">{new Date(t0).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text>
        <text x={W - R} y={H - 6} textAnchor="end" className="axis">{new Date(t1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text>
      </svg>
      {h && <div className="chart-tip">{new Date(h.t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}: <b>{h.kg.toFixed(1)} kg</b> · 7-day average {avg[hover!][1].toFixed(1)} kg · {h.src}</div>}
      <p className="muted small">Dots are daily weigh-ins, the line is the 7-day average.</p>
    </div>
  );
}

/** Photos are resized on this device (which also drops any location data) before they're uploaded. */
async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}
const photoUrl = (id: string) => `/api/photos/${id}`;
/** Fetch a private photo with the app key or session and hand back an object URL. */
function usePhoto(id: string | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!id) return; let u = ''; let gone = false;
    fetch(photoUrl(id), { headers: { 'X-App-Key': getAppKey() }, credentials: 'same-origin' }).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b && !gone) { u = URL.createObjectURL(b); setUrl(u); } }, () => {});
    return () => { gone = true; if (u) URL.revokeObjectURL(u); };
  }, [id]);
  return url;
}
function Thumb({ p, sel, onClick }: { p: Photo; sel: boolean; onClick: () => void }) {
  const url = usePhoto(p.id);
  return <button className={`photo-thumb ${sel ? 'sel' : ''}`} onClick={onClick}>{url ? <img src={url} alt="" /> : <span className="muted small">…</span>}<span className="small">{new Date(p.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' })}{p.weightKg ? ` · ${p.weightKg.toFixed(1)} kg` : ''}</span></button>;
}

function Photos({ latestKg }: { latestKg?: number }) {
  const [list, setList] = useState<Photo[]>([]);
  const [pose, setPose] = useState<'front' | 'side' | 'back'>('front');
  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { api<{ photos: Photo[] }>('/api/photos').then((r) => setList(r.photos), () => {}); }, []);
  const ofPose = list.filter((p) => p.pose === pose);
  useEffect(() => { setA(ofPose[0]?.id ?? null); setB(ofPose.at(-1)?.id ?? null); }, [pose, list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const upload = async (f: File) => {
    setBusy(true); setMsg('');
    try { const image = await shrink(f); const r = await api<{ photos: Photo[] }>('/api/photos', { method: 'POST', body: { image, mediaType: 'image/jpeg', pose, at: new Date(f.lastModified || Date.now()).toISOString(), ...(latestKg ? { weightKg: latestKg } : {}) } }); setList(r.photos); setMsg('Photo added.'); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const del = async (id: string) => { if (!confirm('Delete this photo?')) return; const r = await api<{ photos: Photo[] }>(`/api/photos/${id}`, { method: 'DELETE' }); setList(r.photos); };
  return (
    <section className="panel">
      <h3>Progress photos</h3>
      <p className="muted small">Same spot, same light, same time of day works best. Photos stay private on your server; they're resized on this device first, which also strips location data.</p>
      <div className="row wrap">
        <div className="seg">{(['front', 'side', 'back'] as const).map((p) => <button key={p} className={pose === p ? 'on' : ''} onClick={() => setPose(p)}>{p[0].toUpperCase() + p.slice(1)} ({list.filter((x) => x.pose === p).length})</button>)}</div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
        <button className="primary" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Uploading…' : `Add ${pose} photo`}</button>
      </div>
      {msg && <p className="muted small">{msg}</p>}
      {ofPose.length >= 2 && a && b && a !== b && <BeforeAfter a={ofPose.find((p) => p.id === a)!} b={ofPose.find((p) => p.id === b)!} />}
      {ofPose.length > 0 && (
        <>
          <p className="muted small">{ofPose.length >= 2 ? 'Tap a photo to set it as Before, then another as After.' : 'Add a second photo to compare.'}</p>
          <div className="photo-strip">
            {ofPose.map((p) => <div key={p.id} className="photo-cell"><Thumb p={p} sel={p.id === a || p.id === b} onClick={() => { if (p.id === a || p.id === b) return; if (Date.parse(p.at) < Date.parse(ofPose.find((x) => x.id === b)?.at ?? '')) setA(p.id); else setB(p.id); }} /><button className="link danger small" onClick={() => del(p.id)}>Delete</button></div>)}
          </div>
        </>
      )}
    </section>
  );
}

function BeforeAfter({ a, b }: { a: Photo; b: Photo }) {
  const ua = usePhoto(a.id), ub = usePhoto(b.id);
  const [pos, setPos] = useState(50);
  const daysApart = Math.round((Date.parse(b.at) - Date.parse(a.at)) / 86400_000);
  return (
    <div className="before-after">
      <div className="ba-frame">
        {ub && <img src={ub} alt="After" />}
        {ua && <img src={ua} alt="Before" className="ba-before" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />}
        <div className="ba-handle" style={{ left: `${pos}%` }} />
        <span className="ba-tag left">Before · {new Date(a.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' })}</span>
        <span className="ba-tag right">After · {new Date(b.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' })}</span>
      </div>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Before and after slider" style={{ width: '100%' }} />
      <p className="muted small">{daysApart} days apart{a.weightKg && b.weightKg ? ` · ${(b.weightKg - a.weightKg > 0 ? '+' : '')}${(b.weightKg - a.weightKg).toFixed(1)} kg` : ''}.</p>
    </div>
  );
}
