// Score visuals and the Recovery, Strain and Sleep detail screens.
import { useEffect, useMemo, useState } from 'react';
import { api, postOrQueue, type DayScores, type FoodEntry, type HabitEntry, type Scores, type Vital } from '../api';
import { healthHistory, dailyLast, formatValue, type Metric, type Sensor } from './api';
import { LineChart } from './Chart';

export const PILLAR = { recovery: '#3ee08f', strain: '#ff8a3d', sleep: '#9b8cff', energy: '#ffd24a', water: '#3cc8ff', food: '#ff6b8b' } as const;
export type Pillar = keyof typeof PILLAR;

/** Recovery colour shifts with the score (red, amber, green) like a traffic light. */
export const recoveryColour = (s: number | null | undefined) => (s === null || s === undefined ? '#6b7280' : s >= 75 ? PILLAR.recovery : s >= 50 ? '#ffc53d' : '#ff5c5c');
export const recoveryWord = (s: number | null | undefined) => (s === null || s === undefined ? 'Not enough data' : s >= 75 ? 'Ready to push' : s >= 50 ? 'Take it steady' : 'Prioritise rest');
export const strainWord = (s: number) => (s >= 80 ? 'All out' : s >= 60 ? 'High' : s >= 35 ? 'Moderate' : s > 0 ? 'Light' : 'Resting');
export const sleepWord = (s: number | null | undefined) => (s === null || s === undefined ? 'No sleep data' : s >= 85 ? 'Excellent' : s >= 70 ? 'Good' : s >= 50 ? 'Fair' : 'Poor');
export const hm = (h?: number) => (h === undefined ? '–' : `${Math.floor(h)}h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}m`);
const shortDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'narrow' });

/** A score ring with a soft glow, a gradient arc and an optional target band. */
export function ScoreRing({ value, max = 100, colour, size = 150, stroke = 12, label, sub, band, unit = '%' }: { value: number | null | undefined; max?: number; colour: string; size?: number; stroke?: number; label?: string; sub?: string; band?: { low: number; high: number }; unit?: string }) {
  const r = size / 2 - stroke, c = 2 * Math.PI * r;
  const pct = value === null || value === undefined ? 0 : Math.max(0, Math.min(1, value / max));
  const id = useMemo(() => `g${Math.random().toString(36).slice(2, 8)}`, []);
  const arc = (from: number, to: number) => `${(to - from) * c} ${c}`;
  return (
    <div className="hx-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={colour} stopOpacity=".55" /><stop offset="1" stopColor={colour} /></linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,.07)" strokeWidth={stroke} fill="none" />
        {band && <circle cx={size / 2} cy={size / 2} r={r + stroke / 2 + 4} stroke={colour} strokeOpacity=".35" strokeWidth={3} fill="none" strokeDasharray={arc(band.low / max, band.high / max)} strokeDashoffset={-(band.low / max) * 2 * Math.PI * (r + stroke / 2 + 4)} transform={`rotate(-90 ${size / 2} ${size / 2})`} strokeLinecap="round" />}
        <circle cx={size / 2} cy={size / 2} r={r} stroke={`url(#${id})`} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${pct * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ filter: `drop-shadow(0 0 6px ${colour}66)`, transition: 'stroke-dasharray .8s ease' }} />
      </svg>
      <div className="hx-ring-text">
        <b style={{ fontSize: size * 0.24 }}>{value === null || value === undefined ? '–' : Math.round(value)}{value !== null && value !== undefined && unit ? <small>{unit}</small> : null}</b>
        {label && <span className="hx-ring-label">{label}</span>}
        {sub && <span className="hx-ring-sub">{sub}</span>}
      </div>
    </div>
  );
}

/** 14 days of one score as rounded bars; today is highlighted. */
export function WeekBars({ history, field, colour, max = 100, format }: { history: DayScores[]; field: 'recovery' | 'strain' | 'sleep' | 'sleepH'; colour: string | ((v: number) => string); max?: number; format?: (v: number) => string }) {
  const vals = history.map((h) => h[field] ?? null);
  const known = vals.filter((v): v is number => v !== null);
  const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
  return (
    <div className="hx-bars">
      <div className="hx-bars-row">
        {history.map((h, i) => {
          const v = vals[i];
          const col = typeof colour === 'function' ? colour(v ?? 0) : colour;
          return (
            <div key={h.day} className={`hx-bar ${i === history.length - 1 ? 'today' : ''}`} title={`${new Date(`${h.day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}: ${v === null ? 'no data' : format ? format(v) : Math.round(v)}`}>
              <span className="hx-bar-val">{v === null ? '' : format ? format(v) : Math.round(v)}</span>
              <span className="hx-bar-track"><span style={{ height: `${v === null ? 0 : Math.max(4, Math.min(100, (v / max) * 100))}%`, background: col }} /></span>
              <span className="hx-bar-day">{shortDay(h.day)}</span>
            </div>
          );
        })}
      </div>
      {avg !== null && <p className="muted small">Average {format ? format(avg) : Math.round(avg)}</p>}
    </div>
  );
}

/** Today's vitals against your usual range, as a dot on a low/normal/high track. */
export function VitalsCard({ vitals }: { vitals: Vital[] }) {
  if (!vitals.length) return <div className="hx-card"><h3>Vitals</h3><p className="muted">Vitals appear once Home Assistant has a few days of resting heart rate, HRV, blood oxygen or weight.</p></div>;
  const off = vitals.filter((v) => v.status === 'low' || v.status === 'high').length;
  return (
    <div className="hx-card">
      <div className="hx-card-head"><h3>Vitals</h3><span className={`hx-chip ${off ? 'warn' : 'ok'}`}>{off ? `${off} outside your range` : 'All in your normal range'}</span></div>
      <div className="hx-vitals">
        {vitals.map((v) => {
          const lo = v.low ?? v.today, hi = v.high ?? v.today, span = Math.max(1e-6, hi - lo);
          const pos = v.status === 'learning' ? 50 : Math.max(2, Math.min(98, 33 + ((v.today - lo) / span) * 34));
          return (
            <div key={v.key} className={`hx-vital ${v.status}`}>
              <div className="hx-vital-top"><span>{v.label}</span><b>{Math.round(v.today * 10) / 10} <small>{v.unit}</small></b></div>
              <div className="hx-range"><span className="lo" /><span className="mid" /><span className="hi" /><i style={{ left: `${pos}%` }} /></div>
              <div className="muted small">{v.status === 'learning' ? 'Learning your range' : `Usual ${v.low}–${v.high} ${v.unit}${v.status !== 'normal' ? ` · ${v.status}` : ''}`}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Garmin body battery and stress, when Home Assistant has them. */
export function EnergyCard({ sensors }: { sensors: Sensor[] }) {
  const find = (re: RegExp) => sensors.find((s) => re.test(s.id) && Number.isFinite(Number(s.state)));
  const bat = find(/^sensor\.garmin_connect_body_battery(_most_recent)?$/) ?? find(/garmin_connect_body_battery/);
  const stress = find(/^sensor\.garmin_connect_average_stress_level$/) ?? find(/garmin_connect_.*stress/);
  if (!bat && !stress) return null;
  const b = bat ? Number(bat.state) : null, s = stress ? Number(stress.state) : null;
  return (
    <div className="hx-card">
      <h3>Energy</h3>
      <div className="hx-energy">
        {b !== null && <ScoreRing value={b} colour={PILLAR.energy} size={96} stroke={9} label="Battery" unit="" />}
        <div>
          {b !== null && <p><b>{b >= 70 ? 'Charged' : b >= 40 ? 'Some energy in the tank' : 'Running low'}</b></p>}
          {s !== null && <p className="muted">Average stress <b style={{ color: s > 50 ? '#ff8a3d' : '#e8eaed' }}>{Math.round(s)}</b> / 100 {s > 50 ? '(high)' : s > 25 ? '(medium)' : '(low)'}</p>}
        </div>
      </div>
    </div>
  );
}

/** Calories and macros eaten today against the target. */
export function NutritionCard({ target }: { target?: number }) {
  const [list, setList] = useState<FoodEntry[] | null>(null);
  useEffect(() => { api<{ entries: FoodEntry[] }>('/api/log/food?days=1').then((r) => setList(r.entries), () => setList([])); }, []);
  const today = (list ?? []).filter((e) => new Date(e.time).toDateString() === new Date().toDateString());
  const t = today.reduce((a, e) => ({ kcal: a.kcal + e.kcal, p: a.p + (e.protein ?? 0), c: a.c + (e.carbs ?? 0), f: a.f + (e.fat ?? 0) }), { kcal: 0, p: 0, c: 0, f: 0 });
  const macroKcal = t.p * 4 + t.c * 4 + t.f * 9 || 1;
  return (
    <a className="hx-card hx-link" href="#/health" onClick={(e) => { e.preventDefault(); window.dispatchEvent(new CustomEvent('health-tab', { detail: 'food' })); }}>
      <h3>Nutrition</h3>
      <div className="hx-energy">
        <ScoreRing value={target ? (t.kcal / target) * 100 : t.kcal ? 100 : 0} colour={PILLAR.food} size={96} stroke={9} unit="" label="" />
        <div className="grow">
          <p><b>{Math.round(t.kcal).toLocaleString('en-GB')}</b>{target ? <span className="muted"> / {target.toLocaleString('en-GB')} kcal</span> : ' kcal'}</p>
          <div className="hx-macro"><span style={{ width: `${(t.p * 4 / macroKcal) * 100}%`, background: '#3ee08f' }} /><span style={{ width: `${(t.c * 4 / macroKcal) * 100}%`, background: '#3cc8ff' }} /><span style={{ width: `${(t.f * 9 / macroKcal) * 100}%`, background: '#ffd24a' }} /></div>
          <p className="muted small">Protein {Math.round(t.p)} g · Carbs {Math.round(t.c)} g · Fat {Math.round(t.f)} g</p>
        </div>
      </div>
    </a>
  );
}

// ---------- Water and caffeine ----------
const WATER_TARGET = 2500;
/** Caffeine still in your system, assuming a 5-hour half-life. */
export function activeCaffeine(entries: HabitEntry[], now = Date.now()) {
  return entries.filter((e) => e.kind === 'caffeine').reduce((a, e) => { const h = (now - Date.parse(e.time)) / 3600_000; return h < 0 ? a : a + e.amount * Math.pow(0.5, h / 5); }, 0);
}
export function HabitsCard() {
  const [list, setList] = useState<HabitEntry[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { api<{ entries: HabitEntry[] }>('/api/log/habit?days=2').then((r) => setList(r.entries), () => {}); }, []);
  const today = list.filter((e) => new Date(e.time).toDateString() === new Date().toDateString());
  const water = today.filter((e) => e.kind === 'water').reduce((a, e) => a + e.amount, 0);
  const caffeine = today.filter((e) => e.kind === 'caffeine').reduce((a, e) => a + e.amount, 0);
  const active = activeCaffeine(list);
  const add = async (kind: HabitEntry['kind'], amount: number) => {
    const e: HabitEntry = { time: new Date().toISOString(), kind, amount };
    const r = await postOrQueue('/api/log/habit', e);
    setList((l) => [e, ...l]);
    setMsg(r === 'queued' ? 'Saved on this device; it will sync later.' : '');
  };
  const undo = async () => {
    const last = today[0]; if (!last) return;
    await api(`/api/log/habit?time=${encodeURIComponent(last.time)}`, { method: 'DELETE' }).catch(() => {});
    setList((l) => l.filter((x) => x.time !== last.time));
  };
  // Caffeine left at 10 pm affects sleep; flag it if more than ~50 mg will still be around.
  const at10 = new Date(); at10.setHours(22, 0, 0, 0);
  const bedtime = activeCaffeine(list, at10.getTime());
  return (
    <div className="hx-card">
      <div className="hx-card-head"><h3>Water and caffeine</h3>{today.length > 0 && <button className="hx-ghost" onClick={undo}>Undo last</button>}</div>
      <div className="hx-habit">
        <div>
          <div className="hx-habit-top"><span style={{ color: PILLAR.water }}>💧 Water</span><b>{(water / 1000).toFixed(1)} <small>/ {WATER_TARGET / 1000} L</small></b></div>
          <div className="hx-progress"><span style={{ width: `${Math.min(100, (water / WATER_TARGET) * 100)}%`, background: PILLAR.water }} /></div>
          <div className="hx-quick">{[250, 500].map((ml) => <button key={ml} className="hx-pill" onClick={() => add('water', ml)}>+{ml} ml</button>)}</div>
        </div>
        <div>
          <div className="hx-habit-top"><span style={{ color: '#c8a27a' }}>☕ Caffeine</span><b>{Math.round(caffeine)} <small>mg today</small></b></div>
          <div className="hx-progress"><span style={{ width: `${Math.min(100, (caffeine / 400) * 100)}%`, background: caffeine > 400 ? '#ff5c5c' : '#c8a27a' }} /></div>
          <div className="hx-quick">{([['Espresso', 65], ['Coffee', 95], ['Tea', 45], ['Energy drink', 80]] as const).map(([n, mg]) => <button key={n} className="hx-pill" onClick={() => add('caffeine', mg)}>{n}</button>)}</div>
          <p className="muted small">About {Math.round(active)} mg active now{bedtime > 50 ? `, still ~${Math.round(bedtime)} mg at 10 pm, which can cut deep sleep` : ''}.</p>
        </div>
      </div>
      {msg && <p className="muted small">{msg}</p>}
    </div>
  );
}

// ---------- Detail screens ----------
type Headline = { metric: Metric; sensor: Sensor }[];
function SensorTrend({ headline, keyName, title, days = 30, colour }: { headline: Headline; keyName: string; title: string; days?: number; colour?: string }) {
  const h = headline.find((x) => x.metric.key === keyName);
  const [pts, setPts] = useState<[number, number][] | null>(null);
  useEffect(() => { if (h) healthHistory([h.sensor.id], days).then((s) => setPts(dailyLast(s[h.sensor.id] ?? [])), () => setPts([])); }, [h?.sensor.id, days]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!h) return null;
  return (
    <div className="hx-card">
      <div className="hx-card-head"><h3>{title}</h3><span className="muted">now {formatValue(h.metric, h.sensor)} {h.metric.fmt ? '' : h.sensor.unit}</span></div>
      {pts ? <LineChart points={pts} unit={h.metric.fmt ? '' : h.sensor.unit} height={200} colour={colour} {...(h.metric.fmt ? { format: (v: number) => h.metric.fmt!(v, h.sensor.unit) } : {})} /> : <p className="muted">Loading…</p>}
    </div>
  );
}

export function RecoveryView({ scores, headline, sensors }: { scores: Scores; headline: Headline; sensors: Sensor[] }) {
  const s = scores.recovery.score, col = recoveryColour(s);
  return (
    <div className="hx-stack">
      <div className="hx-hero" style={{ '--glow': col } as React.CSSProperties}>
        <ScoreRing value={s} colour={col} size={190} stroke={14} label="Recovery" />
        <div>
          <h2 style={{ color: col }}>{recoveryWord(s)}</h2>
          <p className="muted">How ready your body is to take on strain today, from last night's sleep, your heart rate and HRV against your usual, recent training load and how you feel.</p>
        </div>
      </div>
      <div className="hx-card">
        <h3>What's driving it</h3>
        {scores.recovery.parts.length ? <div className="hx-contrib">{scores.recovery.parts.map((p) => (
          <div key={p.key}><div className="hx-habit-top"><span>{p.label}</span><span className="muted">{p.note}</span></div><div className="hx-progress"><span style={{ width: `${p.score}%`, background: recoveryColour(p.score) }} /></div></div>
        ))}</div> : <p className="muted">Recovery needs sleep or heart data from Home Assistant, or a journal check-in on the Today tab.</p>}
      </div>
      <div className="hx-card"><h3>Last 14 days</h3><WeekBars history={scores.history} field="recovery" colour={recoveryColour} /></div>
      <VitalsCard vitals={scores.vitals} />
      <EnergyCard sensors={sensors} />
      <SensorTrend headline={headline} keyName="hrv" title="HRV, 30 days" colour={PILLAR.recovery} />
      <SensorTrend headline={headline} keyName="rhr" title="Resting heart rate, 30 days" colour="#ff6b8b" />
    </div>
  );
}

export function StrainView({ scores, headline, children }: { scores: Scores; headline: Headline; children?: React.ReactNode }) {
  const st = scores.strain;
  const inBand = st.score >= st.target.low && st.score <= st.target.high;
  return (
    <div className="hx-stack">
      <div className="hx-hero" style={{ '--glow': PILLAR.strain } as React.CSSProperties}>
        <ScoreRing value={st.score} colour={PILLAR.strain} size={190} stroke={14} label="Strain" band={st.target} />
        <div>
          <h2 style={{ color: PILLAR.strain }}>{strainWord(st.score)}</h2>
          <p className="muted">Cardio load from today's workouts (weighted by heart rate) plus everyday movement. Based on your recovery, aim for <b>{st.target.low}–{st.target.high}</b> today{st.score > st.target.high ? '. You are past it, so ease off.' : inBand ? '. You are in the zone.' : '.'}</p>
        </div>
      </div>
      <div className="hx-card">
        <h3>Today's contributions</h3>
        {st.workouts.length || st.everyday ? <div className="hx-contrib">
          {st.workouts.map((w) => <div key={w.key} className="hx-habit-top"><span>{w.kind === 'bike' ? '🚴' : w.kind === 'strength' ? '🏋️' : '🏃'} {w.label} <span className="muted">{w.minutes} min</span></span><b>+{w.load}</b></div>)}
          {st.everyday > 0 && <div className="hx-habit-top"><span>🚶 Everyday movement</span><b>+{st.everyday}</b></div>}
        </div> : <p className="muted">Nothing yet today. Workouts from the bike, treadmill and trainer count automatically, and so do active calories from your watch.</p>}
        <p className="muted small">Max heart rate used: {st.maxHr} bpm (set yours in Settings). Training this week: {st.weekMinutes} min.</p>
      </div>
      <div className="hx-card"><h3>Last 14 days</h3><WeekBars history={scores.history} field="strain" colour={PILLAR.strain} /></div>
      <SensorTrend headline={headline} keyName="active" title="Active calories, 30 days" colour={PILLAR.strain} />
      <SensorTrend headline={headline} keyName="steps" title="Steps, 30 days" colour={PILLAR.strain} />
      {children}
    </div>
  );
}

export function SleepView({ scores, headline }: { scores: Scores; headline: Headline }) {
  const sl = scores.sleep;
  const st = sl.stages;
  const total = (st.deep ?? 0) + (st.light ?? 0) + (st.rem ?? 0) + (st.awake ?? 0);
  const stages: [string, number | undefined, string][] = [['Awake', st.awake, '#ff8a8a'], ['REM', st.rem, '#5ac8fa'], ['Light', st.light, '#9b8cff'], ['Deep', st.deep, '#5b4bdb']];
  return (
    <div className="hx-stack">
      <div className="hx-hero" style={{ '--glow': PILLAR.sleep } as React.CSSProperties}>
        <ScoreRing value={sl.score} colour={PILLAR.sleep} size={190} stroke={14} label="Sleep" />
        <div>
          <h2 style={{ color: PILLAR.sleep }}>{sleepWord(sl.score)}</h2>
          <p><b className="hx-big">{hm(sl.hours)}</b> <span className="muted">of {hm(sl.needH)} needed</span></p>
          <div className="hx-progress"><span style={{ width: `${Math.min(100, ((sl.hours ?? 0) / sl.needH) * 100)}%`, background: PILLAR.sleep }} /></div>
          <p className="muted small">Tonight's need includes extra for yesterday's strain{sl.debtH > 0 ? ` and part of your ${hm(sl.debtH)} sleep debt from the last 3 nights` : ''}.</p>
        </div>
      </div>
      {total > 0 && (
        <div className="hx-card">
          <h3>Stages</h3>
          <div className="hx-stages">{stages.filter(([, v]) => v).map(([n, v, c]) => <span key={n} style={{ flex: v, background: c }} title={`${n} ${hm((v ?? 0) / 60)}`} />)}</div>
          <div className="hx-stage-legend">{stages.map(([n, v, c]) => v !== undefined && <div key={n}><i style={{ background: c }} />{n}<b>{hm(v / 60)}</b><span className="muted">{Math.round((v / total) * 100)}%</span></div>)}</div>
        </div>
      )}
      <div className="hx-card"><h3>Hours slept, last 14 days</h3><WeekBars history={scores.history} field="sleepH" max={10} colour={(v) => (v >= sl.needH - 0.25 ? PILLAR.sleep : '#5c5394')} format={(v) => v.toFixed(1)} /></div>
      <div className="hx-card"><h3>Sleep score, last 14 days</h3><WeekBars history={scores.history} field="sleep" colour={PILLAR.sleep} /></div>
      <SensorTrend headline={headline} keyName="sleep" title="Sleep, 30 days" colour={PILLAR.sleep} />
      <SensorTrend headline={headline} keyName="deep" title="Deep sleep, 30 days" colour="#5b4bdb" />
    </div>
  );
}
