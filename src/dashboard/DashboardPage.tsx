// "2027" dashboard (#/dashboard): training and health from the person's own data, in six screens.
// Layout, motion and the five looks follow docs/dashboard.md. Real data only: a card with no data is left out.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '../api';
import { PLAN_5K, plan5kDone } from '../sim/plan5k';
import { kmhToPace, paceZones } from '../sim/zones';
import { Bars, CountUp, Donut, LineChart, Ring, StackBar, TipProvider, reducedMotion, useTip, type Bar, type LineSeries } from './charts';
import { Cloud, type CloudNode } from './Cloud';
import {
  ageDays, autoDone, baseline, bpStatus, dayKey, daysUntil, fmt, lastDays, lastPoint, mean, parseDay, phaseAt, phases, readinessStatus,
  sessions as allSessions, sourceName, sportSplit, SPORT_LABEL, thisWeek, weekly, type DashData, type Metric, type Prefs, type Session, type Status,
} from './model';
import { COLOURS, STATUS, STYLE_LIST, theme, type ColourName, type StyleName, type Theme } from './theme';
import './dashboard.css';

type Screen = 'today' | 'health' | 'workouts' | 'nutrition' | 'plan' | 'memory';
const SCREENS: { id: Screen; label: string; icon: ReactNode }[] = [
  { id: 'today', label: 'Today', icon: <path d="M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" /> },
  { id: 'health', label: 'Health', icon: <path d="M20.8 5.6a5 5 0 0 0-7.1 0L12 7.3l-1.7-1.7a5 5 0 1 0-7.1 7.1L12 21.5l8.8-8.8a5 5 0 0 0 0-7.1zM3.5 12h4l2-3 3 6 2-3h6" /> },
  { id: 'workouts', label: 'Workouts', icon: <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" /> },
  { id: 'nutrition', label: 'Nutrition', icon: <path d="M12 7c-1.5-2-5-2.2-6.6.4C3.8 10 4.6 15 7 18.3c1.2 1.7 2.6 2.4 3.6 2 .9-.3 1.9-.3 2.8 0 1 .4 2.4-.3 3.6-2 2.4-3.3 3.2-8.3 1.6-10.9C17 4.8 13.5 5 12 7zM12 7c0-2 1-3.5 3-4" /> },
  { id: 'plan', label: '5K plan', icon: <path d="M5 21V4M5 4h11l-2 4 2 4H5" /> },
  { id: 'memory', label: "Coach's memory", icon: <path d="M12 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM5 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM10.5 8.5 6.5 15.5M13.5 8.5l4 7M8 18h8" /> },
];
const Icon = ({ children }: { children: ReactNode }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>;

const DAY = 86400_000;
const GARMIN_LINE = 'Derived in part from Garmin device data';
const fmtDay = (k: string | number) => new Date(typeof k === 'number' ? k : parseDay(k)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtDur = (s: number) => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const fmtKm = (m?: number) => (m && m > 0 ? `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km` : '');
const pts = (m: Metric | undefined, days: number, now: number): [number, number][] => lastDays(m, days, now).map(([k, v]) => [parseDay(k), v]);
const agoText = (n?: number) => (n === undefined ? '' : n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);

// ---------- Card ----------
interface CardProps { i: number; title: string; tag?: { text: string; status?: Status }; big?: ReactNode; unit?: string; sources: string[]; garmin?: boolean; span?: 1 | 2 | 3 | 4; rows?: 1 | 2; children?: ReactNode; className?: string }
function Card({ i, title, tag, big, unit, sources, garmin, span = 1, rows = 1, children, className = '' }: CardProps) {
  const ref = useRef<HTMLElement>(null);
  const move = (e: React.MouseEvent) => {
    const el = ref.current; if (!el || reducedMotion()) return;
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty('--mx', `${x * 100}%`); el.style.setProperty('--my', `${y * 100}%`);
    el.style.transform = `perspective(900px) translateY(-4px) rotateX(${(0.5 - y) * 5}deg) rotateY(${(x - 0.5) * 5}deg)`;
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ''; };
  return (
    <section ref={ref} className={`dash-card span-${span} rows-${rows} ${className}`} style={{ animationDelay: `${i * 50}ms` }} onMouseMove={move} onMouseLeave={leave}>
      <div className="dash-light" aria-hidden />
      <header className="dash-card-head"><h3>{title}</h3>{tag && <span className={`dash-pill ${tag.status ?? ''}`}>{tag.text}</span>}</header>
      {big !== undefined && <div className="dash-big">{big}{unit && <small>{unit}</small>}</div>}
      <div className="dash-card-body">{children}</div>
      <footer className="dash-foot"><i /><span>{sources.join(' · ')}{garmin && <span className="dash-garmin">{GARMIN_LINE}</span>}</span></footer>
    </section>
  );
}

function Headline({ date, first, second, facts }: { date: string; first: string; second: string; facts: string[] }) {
  return (
    <div className="dash-hero">
      <div className="dash-date">{date}</div>
      <h1>{first} <em>{second}</em></h1>
      <div className="dash-facts">{facts.filter(Boolean).map((f, i) => <span key={i}>{f}</span>)}</div>
    </div>
  );
}

// ---------- Page ----------
export function DashboardPage() {
  const [data, setData] = useState<DashData | null>(null);
  const [error, setError] = useState('');
  const [screen, setScreen] = useState<Screen>(() => (localStorage.getItem('dash.screen') as Screen) || 'today');
  const [picker, setPicker] = useState(false);
  const load = useCallback(() => { setError(''); api<DashData>('/api/dashboard').then(setData, (e) => setError(e.message)); }, []);
  useEffect(load, [load]);
  useEffect(() => {
    // Manrope (and a serif for Editorial) from Google Fonts, added once.
    if (document.getElementById('dash-fonts')) return;
    const l = Object.assign(document.createElement('link'), { id: 'dash-fonts', rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Manrope:wght@300;400;500;600;700&family=Newsreader:opsz,wght@6..72,400;6..72,500&display=swap' });
    document.head.appendChild(l);
  }, []);
  const go = (s: Screen) => { setScreen(s); localStorage.setItem('dash.screen', s); window.scrollTo({ top: 0 }); };
  const setPrefs = (p: Partial<Prefs>) => {
    if (!data) return;
    setData({ ...data, prefs: { ...data.prefs, ...p } });
    api<{ prefs: Prefs }>('/api/dashboard/prefs', { method: 'PUT', body: { ...data.prefs, ...p } }).catch((e) => setError(e.message));
  };

  if (error && !data) return <div className="dash dash-calm dash-loading"><p>Couldn’t load your dashboard: {error}</p><button className="dash-btn" onClick={load}>Try again</button></div>;
  if (!data) return <div className="dash dash-calm dash-loading"><p>Loading your numbers…</p></div>;

  const p = data.prefs;
  const t = theme(p.style, p.accent, p.accent2);
  const photo = data.photos[p.photo];
  const vars = { '--acc': t.accent, '--acc2': t.accent2, '--ink': t.ink, ...(p.style === 'glass' && photo ? { '--photo': `url("${photo.url}")` } : {}) } as React.CSSProperties;
  return (
    <TipProvider>
      <div className={`dash dash-${p.style}`} style={vars}>
        {p.style === 'glass' && <div className="dash-wash" aria-hidden />}
        <nav className="dash-rail" aria-label="Dashboard screens">
          <div className="dash-badge" title={data.person.name || 'You'}>{data.person.initials}</div>
          {SCREENS.map((s) => (
            <button key={s.id} className={screen === s.id ? 'on' : ''} onClick={() => go(s.id)} aria-label={s.label} aria-current={screen === s.id ? 'page' : undefined}>
              <Icon>{s.icon}</Icon><span className="dash-tooltip">{s.label}</span>
            </button>
          ))}
          <button className="dash-rail-end" onClick={() => setPicker(!picker)} aria-label="Change the look" aria-expanded={picker}>
            <Icon><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.5-.8 1.5-1.6 0-1.2-1-1.7-1-2.9 0-1 .8-1.5 1.8-1.5H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8zM7.5 11.5h.01M10 7.5h.01M15 7.5h.01" /></Icon>
            <span className="dash-tooltip">Look</span>
          </button>
          <a className="dash-home" href="#/" aria-label="Back to the app"><Icon><path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5" /></Icon></a>
        </nav>
        {picker && <LookPicker prefs={p} set={setPrefs} close={() => setPicker(false)} />}
        <main className="dash-main">
          {p.style === 'editorial' && photo && <div className="dash-banner" style={{ backgroundImage: `url("${photo.url}")` }} role="img" aria-label={photo.place} />}
          <ScreenView key={screen} screen={screen} d={data} t={t} go={go} />
          <p className="dash-pulled">
            Numbers pulled {new Date(data.pulledAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}. <button className="dash-link" onClick={load}>Refresh</button>
            {photo && (p.style === 'glass' || p.style === 'editorial') && <> · Photo: <a href={photo.link} target="_blank" rel="noreferrer">{photo.place}, by {photo.by} on Unsplash</a></>}
          </p>
        </main>
      </div>
    </TipProvider>
  );
}

function LookPicker({ prefs, set, close }: { prefs: Prefs; set: (p: Partial<Prefs>) => void; close: () => void }) {
  return (
    <div className="dash-picker" role="dialog" aria-label="Change the look">
      <header><h3>Look</h3><button className="dash-link" onClick={close}>Done</button></header>
      <div className="dash-picker-styles">
        {STYLE_LIST.map((s) => <button key={s.id} className={prefs.style === s.id ? 'on' : ''} onClick={() => set({ style: s.id as StyleName })}><b>{s.label}</b><span>{s.text}</span></button>)}
      </div>
      <h4>Main colour</h4>
      <div className="dash-swatches">{(Object.keys(COLOURS) as ColourName[]).map((c) => <button key={c} title={COLOURS[c].label} aria-label={COLOURS[c].label} className={prefs.accent === c ? 'on' : ''} style={{ background: COLOURS[c].light }} onClick={() => set({ accent: c })} />)}</div>
      <h4>Second chart colour</h4>
      <div className="dash-swatches">
        <button className={`none ${prefs.accent2 === null ? 'on' : ''}`} title="None" aria-label="None" onClick={() => set({ accent2: null })} />
        {(Object.keys(COLOURS) as ColourName[]).map((c) => <button key={c} title={COLOURS[c].label} aria-label={COLOURS[c].label} className={prefs.accent2 === c ? 'on' : ''} style={{ background: COLOURS[c].light }} onClick={() => set({ accent2: c })} />)}
      </div>
    </div>
  );
}

function ScreenView({ screen, d, t, go }: { screen: Screen; d: DashData; t: Theme; go: (s: Screen) => void }) {
  const now = Date.parse(d.pulledAt);
  const list = useMemo(() => allSessions(d), [d]);
  const date = new Date(now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const props = { d, t, now, list, date, go };
  return (
    <div className="dash-screen">
      {screen === 'today' && <Today {...props} />}
      {screen === 'health' && <Health {...props} />}
      {screen === 'workouts' && <Workouts {...props} />}
      {screen === 'nutrition' && <Nutrition {...props} />}
      {screen === 'plan' && <Plan {...props} />}
      {screen === 'memory' && <Memory {...props} />}
    </div>
  );
}
interface SP { d: DashData; t: Theme; now: number; list: Session[]; date: string; go: (s: Screen) => void }
const src = (m?: Metric) => (m ? sourceName(m.source) : '');
const usesGarmin = (...ms: (Metric | undefined)[]) => ms.some((m) => m?.source === 'garmin');
const garminSrc = (d: DashData) => `${d.garmin.device} (Garmin)`;
const metricSrc = (d: DashData, m?: Metric) => (m?.source === 'garmin' ? garminSrc(d) : src(m));

/** Indexes cards in order of appearance so they fade up one after another. */
const counter = () => { let n = 0; return () => n++; };

// ---------- Today ----------
function Today({ d, t, now, list, date, go }: SP) {
  const n = counter();
  const m = d.metrics, r = d.readiness;
  const week = thisWeek(list, now);
  const done = week.reduce((a, x) => a + x.count, 0);
  const goalN = d.prefs.trainingDays.length || 3;
  const last = list[0];
  const hrv = m.hrv, rhr = m.rhr;
  const first = r?.score != null ? (r.score >= 75 ? "You're ready to train." : r.score >= 50 ? 'Recovery is on track.' : 'Your body wants an easy day.') : 'Here is your day.';
  const second = r?.score != null ? `Readiness is ${r.score}.` : `${done} of ${goalN} sessions this week.`;
  const weightPts = pts(m.weight, 90, now);
  // Last 7 whole days (yesterday back), each a slot even without a reading.
  const stepsPts = m.steps?.series ? Array.from({ length: 7 }, (_, i) => { const k = dayKey(now - (7 - i) * DAY); return [k, m.steps!.series!.find((x) => x[0] === k)?.[1]] as [string, number | undefined]; }) : [];
  const stepsVals = stepsPts.map((x) => x[1]).filter((v): v is number => v !== undefined);
  const goal = d.prefs.goal;
  const days = goal ? daysUntil(goal.date, now) : undefined;
  const span = goal ? Math.max(1, parseDay(goal.date) - parseDay('2026-12-18')) : 1;
  const trainDays = new Set(d.prefs.trainingDays.map((x) => (x + 6) % 7));
  const readinessGarmin = (usesGarmin(hrv) && (r?.parts ?? []).some((x) => x.key === 'hrv')) || Boolean(m.recoveryH);
  return (
    <>
      <Headline date={date} first={first} second={second} facts={[hrv ? `HRV ${fmt(hrv.value)} ms` : '', rhr ? `Resting HR ${fmt(rhr.value)} bpm` : '', `${done} of ${goalN} sessions this week`]} />
      <div className="dash-grid">
        {r && r.score !== null && (
          <Card i={n()} title="Readiness" rows={2} tag={readinessStatus(r.score) && { text: readinessStatus(r.score).label, status: readinessStatus(r.score).status }} sources={['Pulse readiness', ...new Set([hrv, rhr, m.sleepH].filter(Boolean).map((x) => metricSrc(d, x)))]} garmin={readinessGarmin}>
            <Ring value={r.score} max={100} color={t.accent} track={t.grid} size={132} width={11} tip={{ title: 'Readiness today', rows: [{ label: 'Score', value: `${r.score} of 100` }] }}>
              <b className="dash-ring-num"><CountUp value={r.score} /></b><span>of 100</span>
            </Ring>
            <ul className="dash-parts">
              {r.parts.map((x) => <li key={x.key}><span>{x.label}</span><b>{x.note}</b><i style={{ width: `${x.score}%`, background: x.score >= 75 ? STATUS.good : x.score >= 50 ? STATUS.warn : STATUS.bad }} /></li>)}
            </ul>
            {m.recoveryH && <dl className="dash-dl"><dt>Garmin recovery time</dt><dd>{fmt(m.recoveryH.value, 1)} h</dd></dl>}
            {r.suggestion?.title && <div className="dash-suggest"><b>{r.suggestion.title}</b><p className="dash-note">{r.suggestion.text}</p></div>}
          </Card>
        )}
        <Card i={n()} title="This week" span={2} tag={{ text: `Goal ${goalN} a week`, status: done >= goalN ? 'good' : undefined }} big={<CountUp value={done} />} unit={`of ${goalN} sessions`}
          sources={[...new Set(list.filter((s) => s.t >= parseDay(week[0].day)).map((s) => (s.source === 'garmin' ? garminSrc(d) : 'Pulse app'))), 'minutes per day'].filter(Boolean)}
          garmin={list.some((s) => s.source === 'garmin' && s.t >= parseDay(week[0].day))}>
          <Bars radius={t.barRadius} bars={week.map((w) => ({ key: w.day, label: w.label, value: w.minutes, color: t.ink, dim: !trainDays.has(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(w.label)) && w.minutes === 0,
            tip: { title: fmtDay(w.day), rows: [{ label: 'Sessions', value: String(w.count) }, { label: 'Minutes', value: String(w.minutes) }, ...(trainDays.has(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(w.label)) ? [{ label: 'Plan', value: 'Training day' }] : [])] } }))} />
        </Card>
        {goal && days !== undefined && (
          <Card i={n()} title="Countdown" tag={{ text: new Date(parseDay(goal.date)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) }} sources={['Your goal']}>
            <Ring value={span - Math.max(0, days) * DAY} max={span} color={t.accent} track={t.grid} size={112} width={9} tip={{ title: goal.title, rows: [{ label: 'Date', value: fmtDay(goal.date) }, { label: 'Days to go', value: String(days) }, { label: 'Weeks to go', value: String(Math.round(days / 7)) }] }}>
              <b className="dash-ring-num"><CountUp value={Math.max(0, days)} /></b><span>days</span>
            </Ring>
            <p className="dash-note">{goal.title}</p>
          </Card>
        )}
        {last && (
          <Card i={n()} title="Last workout" tag={{ text: SPORT_LABEL[last.sport] }} big={fmtDur(last.durationS)} sources={[last.source === 'garmin' ? garminSrc(d) : 'Pulse app']} garmin={last.source === 'garmin'}>
            <p className="dash-strong">{last.name}</p>
            <p className="dash-note">{fmtDay(last.t)}</p>
            <dl className="dash-dl">
              {last.distanceM ? <><dt>Distance</dt><dd>{fmtKm(last.distanceM)}</dd></> : null}
              {last.avgHr ? <><dt>Avg heart rate</dt><dd>{last.avgHr} bpm</dd></> : null}
              {last.load ? <><dt>Training load</dt><dd>{Math.round(last.load)}</dd></> : null}
              {last.kcal ? <><dt>Calories</dt><dd>{Math.round(last.kcal)} kcal</dd></> : null}
            </dl>
          </Card>
        )}
        {weightPts.length > 0 && m.weight && (
          <Card i={n()} title="Weight" span={2} big={<CountUp value={m.weight.value} dp={1} />} unit="kg" sources={[metricSrc(d, m.weight), m.weightGoal ? `goal from ${src(m.weightGoal)}` : ''].filter(Boolean)} garmin={usesGarmin(m.weight)}
            tag={{ text: `Last weigh-in ${agoText(ageDays(m.weight, now))}`, status: (ageDays(m.weight, now) ?? 0) > 14 ? 'warn' : undefined }}>
            <LineChart xMax={now} series={[{ label: 'Weight', color: t.ink, points: weightPts, unit: 'kg', dp: 1 }]} lineWidth={t.chartLine} grid={t.grid}
              refLine={m.weightGoal ? { y: m.weightGoal.value, label: `Goal ${fmt(m.weightGoal.value, 1)} kg`, color: t.accent2 } : undefined} />
          </Card>
        )}
        <Checklist i={n()} d={d} now={now} />
        {stepsVals.length > 0 && m.steps && (
          <Card i={n()} title="Steps" span={2} big={<CountUp value={mean(stepsVals) ?? 0} />} unit={`a day, ${stepsVals.length} of the last 7 days recorded`} sources={[metricSrc(d, m.steps)]} garmin={usesGarmin(m.steps)}
            tag={{ text: `Goal ${fmt(d.prefs.checklist.find((c) => c.auto === 'steps')?.target ?? m.stepGoal?.value ?? 6000)}` }}>
            <Bars radius={t.barRadius} target={{ value: d.prefs.checklist.find((c) => c.auto === 'steps')?.target ?? m.stepGoal?.value ?? 6000, label: 'Goal', color: t.accent2 }}
              bars={stepsPts.map(([k, v]) => ({ key: k, label: new Date(parseDay(k)).toLocaleDateString('en-GB', { weekday: 'short' }), value: v ?? 0, color: t.ink, tip: { title: fmtDay(k), rows: [{ label: 'Steps', value: v === undefined ? 'no new reading' : fmt(v) }] } }))} />
          </Card>
        )}
      </div>
      <div className="dash-actions"><button className="dash-btn" onClick={() => go('plan')}>See this week’s plan</button></div>
    </>
  );
}

function Checklist({ i, d, now }: { i: number; d: DashData; now: number }) {
  const key = `dash.check.${dayKey(now)}`;
  const [ticks, setTicks] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { return {}; } });
  const toggle = (id: string) => { const next = { ...ticks, [id]: !ticks[id] }; setTicks(next); localStorage.setItem(key, JSON.stringify(next)); };
  const items = d.prefs.checklist.map((c) => { const a = autoDone(c, d, now); return { ...c, done: Boolean(ticks[c.id] || a?.done), note: a?.note, auto: a?.done }; });
  const n = items.filter((x) => x.done).length;
  return (
    <Card i={i} title="Daily checklist" span={2} big={<CountUp value={n} />} unit={`of ${items.length} done`} tag={{ text: n === items.length ? 'All done' : 'Today', status: n === items.length ? 'good' : undefined }}
      sources={['Your ticks, saved in this browser', ...new Set(['Food log', d.metrics.weight ? sourceName(d.metrics.weight.source) : '', d.metrics.stepsToday ? sourceName(d.metrics.stepsToday.source) : ''].filter(Boolean))]}>
      <ul className="dash-check">
        {items.map((c) => (
          <li key={c.id} className={c.done ? 'done' : ''}>
            <label><input type="checkbox" checked={c.done} onChange={() => toggle(c.id)} /><span>{c.label}</span></label>
            {c.note && <small>{c.note}{c.auto ? ' ✓' : ''}</small>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------- Health ----------
function Health({ d, t, now, date }: SP) {
  const n = counter();
  const m = d.metrics;
  const sleepPts = lastDays(m.sleepH, 7, now);
  const lastSleep = lastPoint(m.sleepH);
  const hrvBase = m.hrvBaseline?.value ?? baseline(m.hrv, now);
  const rhrBase = baseline(m.rhr, now);
  const bp = m.bpSys && m.bpDia ? bpStatus(m.bpSys.value, m.bpDia.value) : null;
  const stages = [['Deep', m.deep], ['Light', m.light], ['REM', m.rem], ['Awake', m.awake]] as const;
  const stageDay = lastPoint(m.deep)?.[0];
  const stageColors = [t.accent, t.dark ? 'rgba(255,255,255,.45)' : '#B9C7CC', t.accent2, t.dark ? 'rgba(255,255,255,.2)' : '#E2DFD8'];
  const first = lastSleep ? `You slept ${fmt(lastSleep[1], 1)} hours.` : 'Your health at a glance.';
  const second = m.hrv && hrvBase ? `HRV is ${fmt(m.hrv.value)} ms against ${fmt(hrvBase)}.` : m.rhr ? `Resting heart rate is ${fmt(m.rhr.value)}.` : '';
  const hrvSeries: LineSeries[] = [{ label: 'HRV', color: t.ink, points: pts(m.hrv, 90, now), unit: 'ms' }, ...(m.hrvBaseline?.series ? [{ label: 'Baseline', color: t.accent2, points: pts(m.hrvBaseline, 90, now), unit: 'ms', dashed: true }] : [])];
  return (
    <>
      <Headline date={date} first={first} second={second} facts={[m.sleepScore ? `Sleep score ${fmt(m.sleepScore.value)}` : '', m.rhr ? `Resting HR ${fmt(m.rhr.value)} bpm` : '', m.stress ? `Stress ${fmt(m.stress.value)}` : '']} />
      <div className="dash-grid">
        {lastSleep && (
          <Card i={n()} title="Last night" span={2} big={<CountUp value={lastSleep[1]} dp={1} />} unit="hours asleep" tag={m.sleepScore ? { text: `Sleep score ${fmt(m.sleepScore.value)}` } : undefined}
            sources={[metricSrc(d, m.sleepH), ...(stageDay ? [`stages: ${garminSrc(d)}, ${fmtDay(stageDay)}`] : [])]} garmin={Boolean(stageDay) || usesGarmin(m.sleepH, m.sleepScore)}>
            {stageDay && (
              <>
                <StackBar radius={t.barRadius + 2} parts={stages.filter(([, x]) => x).map(([label, x], i) => ({ label, value: x!.value, color: stageColors[i], tip: { title: `${label} sleep, ${fmtDay(stageDay)}`, rows: [{ label: 'Minutes', value: fmt(x!.value) }] } }))} />
                <ul className="dash-legend">{stages.filter(([, x]) => x).map(([label, x], i) => <li key={label}><i style={{ background: stageColors[i] }} />{label} <b>{fmtDur(x!.value * 60)}</b></li>)}</ul>
              </>
            )}
          </Card>
        )}
        {sleepPts.length > 1 && (
          <Card i={n()} title="Sleep, last 7 nights" span={2} big={<CountUp value={mean(sleepPts.map((x) => x[1])) ?? 0} dp={1} />} unit="h average" sources={[metricSrc(d, m.sleepH)]} garmin={usesGarmin(m.sleepH)}>
            <Bars radius={t.barRadius} bars={sleepPts.map(([k, v]) => ({ key: k, label: new Date(parseDay(k)).toLocaleDateString('en-GB', { weekday: 'short' }), value: v, color: t.ink, tip: { title: `Night to ${fmtDay(k)}`, rows: [{ label: 'Asleep', value: `${fmt(v, 1)} h` }] } }))} />
          </Card>
        )}
        {m.hrv?.series && m.hrv.series.length > 1 && (
          <Card i={n()} title="HRV against baseline" span={2} big={<CountUp value={m.hrv.value} />} unit="ms last night" sources={[metricSrc(d, m.hrv)]} garmin={usesGarmin(m.hrv)}
            tag={hrvBase ? { text: `Baseline ${fmt(hrvBase)} ms`, status: m.hrv.value >= hrvBase * 0.9 ? 'good' : m.hrv.value >= hrvBase * 0.75 ? 'warn' : 'bad' } : undefined}>
            <LineChart xMax={now} series={hrvSeries} lineWidth={t.chartLine} grid={t.grid} />
          </Card>
        )}
        {m.rhr?.series && m.rhr.series.length > 1 && (
          <Card i={n()} title="Resting heart rate" span={2} big={<CountUp value={m.rhr.value} />} unit="bpm" sources={[metricSrc(d, m.rhr)]} garmin={usesGarmin(m.rhr)}
            tag={rhrBase ? { text: `Usual ${fmt(rhrBase)} bpm`, status: m.rhr.value <= rhrBase + 3 ? 'good' : 'warn' } : undefined}>
            <LineChart xMax={now} series={[{ label: 'Resting HR', color: t.ink, points: pts(m.rhr, 90, now), unit: 'bpm' }]} lineWidth={t.chartLine} grid={t.grid} refLine={rhrBase ? { y: rhrBase, label: `Usual ${fmt(rhrBase)}`, color: t.accent2 } : undefined} />
          </Card>
        )}
        {bp && m.bpSys && m.bpDia && (
          <Card i={n()} title="Blood pressure" span={2} big={`${fmt(m.bpSys.value)}/${fmt(m.bpDia.value)}`} unit="mmHg" tag={{ text: bp.label, status: bp.status }} sources={[metricSrc(d, m.bpSys), `last reading ${agoText(ageDays(m.bpSys, now))}`]}>
            <LineChart xMax={now} series={[{ label: 'Systolic', color: t.ink, points: pts(m.bpSys, 90, now), unit: 'mmHg' }, { label: 'Diastolic', color: t.accent2, points: pts(m.bpDia, 90, now), unit: 'mmHg' }]} lineWidth={t.chartLine} grid={t.grid}
              refLine={{ y: 135, label: '135 home limit', color: STATUS.bad }} />
            <p className="dash-note">NHS home-reading guide: 135/85 or above is high. If your readings stay there, book a check with your GP.</p>
          </Card>
        )}
        {m.stress && (
          <Card i={n()} title="Stress" big={<CountUp value={m.stress.value} />} unit="average" sources={[metricSrc(d, m.stress)]} garmin tag={{ text: m.stress.value <= 25 ? 'Low' : m.stress.value <= 50 ? 'Medium' : 'High', status: m.stress.value <= 25 ? 'good' : m.stress.value <= 50 ? 'warn' : 'bad' }}>
            <LineChart xMax={now} height={90} series={[{ label: 'Stress', color: t.ink, points: pts(m.stress, 30, now) }]} lineWidth={t.chartLine} grid={t.grid} />
          </Card>
        )}
        {(m.spo2 || m.resp) && (
          <Card i={n()} title="Overnight vitals" sources={[...new Set([m.spo2, m.resp].filter(Boolean).map((x) => metricSrc(d, x)))]} garmin={usesGarmin(m.spo2, m.resp)}>
            <dl className="dash-tiles">
              {m.spo2 && <div><dt>Blood oxygen</dt><dd><CountUp value={m.spo2.value} /><small>%</small></dd></div>}
              {m.resp && <div><dt>Breathing rate</dt><dd><CountUp value={m.resp.value} /><small>per min</small></dd></div>}
            </dl>
          </Card>
        )}
      </div>
    </>
  );
}

// ---------- Workouts ----------
function Workouts({ d, t, now, list, date }: SP) {
  const n = counter();
  const recent = list.filter((s) => s.t > now - 14 * DAY);
  const weeks = weekly(list, now, 12);
  const split = sportSplit(list, now, 90);
  const lifts = list.filter((s) => s.sport === 'strength').slice(0, 8);
  const mins14 = recent.reduce((a, s) => a + s.durationS / 60, 0);
  const hasLoad = weeks.some((w) => w.load > 0);
  const colors = [t.ink, t.accent2, t.dark ? 'rgba(255,255,255,.45)' : '#9AA7AB', t.dark ? 'rgba(255,255,255,.25)' : '#D3CEC4', t.accent];
  const m = d.metrics;
  const anyGarmin = list.some((s) => s.source === 'garmin');
  const srcs = [...new Set(list.map((s) => (s.source === 'garmin' ? garminSrc(d) : 'Pulse app')))];
  return (
    <>
      <Headline date={date} first={`${recent.length} ${recent.length === 1 ? 'session' : 'sessions'} in the last 2 weeks.`} second={`${Math.round(mins14)} minutes in all.`}
        facts={[list[0] ? `Last: ${list[0].name}, ${fmtDay(list[0].t)}` : 'No sessions yet', `${weeks.at(-1)?.sessions ?? 0} this week`, m.vo2 ? `VO2 max ${fmt(m.vo2.value)}` : '']} />
      <div className="dash-grid">
        <Card i={n()} title="Last 2 weeks" span={2} rows={2} big={<CountUp value={recent.length} />} unit="sessions" sources={srcs.length ? srcs : ['Pulse app']} garmin={recent.some((s) => s.source === 'garmin')}>
          {recent.length ? (
            <table className="dash-table">
              <thead><tr><th>Day</th><th>Session</th><th>Time</th><th>Distance</th><th>HR</th></tr></thead>
              <tbody>{recent.map((s) => <tr key={s.t}><td>{fmtDay(s.t)}</td><td>{s.name}<small>{s.source === 'garmin' ? 'Garmin' : 'Pulse'}</small></td><td>{fmtDur(s.durationS)}</td><td>{fmtKm(s.distanceM)}</td><td>{s.avgHr ?? ''}</td></tr>)}</tbody>
            </table>
          ) : <p className="dash-note">No sessions recorded in the last 14 days.</p>}
        </Card>
        <Card i={n()} title="Minutes per week" span={2} big={<CountUp value={weeks.at(-1)?.minutes ?? 0} />} unit="min this week" sources={srcs} garmin={anyGarmin}>
          <Bars radius={t.barRadius} labelEvery={3} bars={weeks.map((w) => ({ key: w.week, label: new Date(parseDay(w.week)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), value: w.minutes, color: t.ink, tip: { title: `Week of ${fmtDay(w.week)}`, rows: [{ label: 'Sessions', value: String(w.sessions) }, { label: 'Minutes', value: String(w.minutes) }] } }))} />
        </Card>
        {hasLoad && (
          <Card i={n()} title="Training load" span={2} big={<CountUp value={weeks.at(-1)?.load ?? 0} />} unit="this week" sources={[garminSrc(d)]} garmin tag={{ text: '12 weeks' }}>
            <Bars radius={t.barRadius} labelEvery={3} bars={weeks.map((w) => ({ key: w.week, label: new Date(parseDay(w.week)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), value: w.load, color: t.accent2, tip: { title: `Week of ${fmtDay(w.week)}`, rows: [{ label: 'Garmin training load', value: String(w.load) }] } }))} />
          </Card>
        )}
        {split.length > 0 && (
          <Card i={n()} title="Sport split" tag={{ text: '90 days' }} sources={srcs} garmin={anyGarmin}>
            <div className="dash-donut-wrap">
              <Donut track={t.grid} slices={split.map((s, i) => ({ label: s.label, value: s.minutes, color: colors[i % colors.length], tip: { title: s.label, rows: [{ label: 'Minutes, 90 days', value: String(s.minutes) }] } }))} />
            </div>
            <ul className="dash-legend">{split.map((s, i) => <li key={s.sport}><i style={{ background: colors[i % colors.length] }} />{s.label} <b>{fmtDur(s.minutes * 60)}</b></li>)}</ul>
          </Card>
        )}
        {(m.vo2 || m.ftp || m.fitnessAge) && (
          <Card i={n()} title="Fitness" big={m.vo2 ? <CountUp value={m.vo2.value} /> : undefined} unit={m.vo2 ? 'VO2 max' : undefined} sources={[garminSrc(d)]} garmin>
            <dl className="dash-dl">
              {m.fitnessAge && <><dt>Fitness age</dt><dd>{fmt(m.fitnessAge.value)}</dd></>}
              {m.ftp && <><dt>Cycling FTP</dt><dd>{fmt(m.ftp.value)} W</dd></>}
            </dl>
            {m.vo2?.series && m.vo2.series.length > 1 && <LineChart height={70} series={[{ label: 'VO2 max', color: t.ink, points: pts(m.vo2, 90, now) }]} lineWidth={t.chartLine} grid={t.grid} />}
          </Card>
        )}
        {lifts.length > 0 && (
          <Card i={n()} title="Lifts" span={2} big={<CountUp value={lifts.length} />} unit="recent strength sessions" sources={['Pulse app']}>
            <table className="dash-table"><tbody>{lifts.map((s) => <tr key={s.t}><td>{fmtDay(s.t)}</td><td>{s.name.replace(/^Free:\s*/, '')}</td><td>{fmtDur(s.durationS)}</td><td>{s.volumeKg ? `${Math.round(s.volumeKg)} kg moved` : ''}</td></tr>)}</tbody></table>
          </Card>
        )}
      </div>
    </>
  );
}

// ---------- Nutrition ----------
function Nutrition({ d, t, now, date }: SP) {
  const n = counter();
  const tg = d.prefs.targets ?? {};
  const today = d.food.find((f) => f.day === dayKey(now));
  const logged = d.food.filter((f) => f.entries > 0);
  const avg = (k: 'kcal' | 'protein') => (logged.length ? mean(logged.map((f) => f[k])) : undefined);
  const macro = [['kcal', 'Calories', 'kcal'], ['protein', 'Protein', 'g'], ['carbs', 'Carbs', 'g'], ['fat', 'Fat', 'g']] as const;
  const first = today?.entries ? `You've had ${fmt(today.kcal)} kcal today.` : 'Nothing logged today yet.';
  const second = today?.entries && tg.protein ? `${fmt(today.protein)} g of ${tg.protein} g protein.` : tg.kcal ? `Your target is ${fmt(tg.kcal)} kcal.` : '';
  const dayBars = (k: 'kcal' | 'protein', unit: string): Bar[] => d.food.map((f) => ({ key: f.day, label: new Date(parseDay(f.day)).toLocaleDateString('en-GB', { weekday: 'short' }), value: f[k], color: t.ink, dim: f.entries === 0, tip: { title: fmtDay(f.day), rows: f.entries ? [{ label: k === 'kcal' ? 'Calories' : 'Protein', value: `${fmt(f[k])} ${unit}` }, { label: 'Items logged', value: String(f.entries) }] : [{ label: 'Logged', value: 'nothing' }] } }));
  return (
    <>
      <Headline date={date} first={first} second={second} facts={[`${logged.length} of 7 days logged`, avg('kcal') !== undefined ? `${fmt(avg('kcal'))} kcal average` : '', avg('protein') !== undefined ? `${fmt(avg('protein'))} g protein average` : '']} />
      <div className="dash-grid">
        {d.prefs.targets && (
          <Card i={n()} title="Today against your targets" span={2} tag={{ text: today?.entries ? `${today.entries} items` : 'Nothing logged', status: today?.entries ? undefined : 'warn' }} sources={['Food log', 'targets you set']}>
            <div className="dash-macros">
              {macro.filter(([k]) => tg[k]).map(([k, label, unit], i) => {
                const v = today?.[k] ?? 0;
                return (
                  <div key={k}>
                    <Ring value={v} max={tg[k]!} color={i === 0 ? t.accent : t.ink} track={t.grid} size={108} width={9} tip={{ title: `${label} today`, rows: [{ label: 'Logged', value: `${fmt(v)} ${unit}` }, { label: 'Target', value: `${fmt(tg[k])} ${unit}` }] }}>
                      <b className="dash-ring-num small"><CountUp value={v} /></b><span>of {fmt(tg[k])}</span>
                    </Ring>
                    <p>{label}</p>
                  </div>
                );
              })}
            </div>
          </Card>
        )}
        <Card i={n()} title="Protein, last 7 days" span={2} big={avg('protein') !== undefined ? <CountUp value={avg('protein')!} /> : '–'} unit="g average on logged days" sources={['Food log']}>
          <Bars radius={t.barRadius} bars={dayBars('protein', 'g')} target={tg.protein ? { value: tg.protein, label: `${tg.protein} g`, color: t.accent2 } : undefined} />
        </Card>
        <Card i={n()} title="Calories, last 7 days" span={2} big={avg('kcal') !== undefined ? <CountUp value={avg('kcal')!} /> : '–'} unit="kcal average on logged days" sources={['Food log']}>
          <Bars radius={t.barRadius} bars={dayBars('kcal', 'kcal')} target={tg.kcal ? { value: tg.kcal, label: `${fmt(tg.kcal)} kcal`, color: t.accent2 } : undefined} />
        </Card>
        <Card i={n()} title="How to log food" span={2} sources={['Pulse app']}>
          <p className="dash-note">Scan a barcode, take a photo of your plate and let the app read it, or type it in. Everything you log shows up here straight away.</p>
          <div className="dash-actions left">
            <a className="dash-btn" href="#/food">Log food</a>
            <a className="dash-btn ghost" href="#/scan">Scan a barcode</a>
          </div>
        </Card>
      </div>
    </>
  );
}

// ---------- 5K plan ----------
function Plan({ d, t, now, list, date }: SP) {
  const n = counter();
  const goal = d.prefs.goal;
  const tip = useTip();
  const ph = goal ? phases(goal.date, now) : [];
  const cur = phaseAt(ph, now);
  const doneIds = new Set(plan5kDone());
  const done = PLAN_5K.filter((s) => doneIds.has(s.id)).length;
  const next = PLAN_5K.filter((s) => !doneIds.has(s.id));
  const ws = parseDay(thisWeek(list, now)[0].day);
  const days = [...d.prefs.trainingDays].map((x) => (x + 6) % 7).sort((a, b) => a - b);
  let k = 0;
  const week = days.map((i) => {
    const t0 = ws + i * DAY;
    const did = list.filter((s) => s.t >= t0 && s.t < t0 + DAY);
    const phase = phaseAt(ph, t0);
    const before = t0 < (ph[0]?.from ?? 0);
    const planned = phase?.name === 'Walk to 5K' ? next[k++]?.name : phase?.text ?? `Optional easy walk. The plan starts ${fmtDay(ph[0]?.from ?? now)}`;
    const status: Status | undefined = did.length ? 'good' : t0 + DAY < now && !before ? 'bad' : undefined;
    return { t0, did, planned, status, before };
  });
  const longestRun = list.filter((s) => s.sport === 'run').reduce((a, s) => Math.max(a, s.distanceM ?? 0), 0);
  const start = ph[0]?.from ?? now, end = goal ? parseDay(goal.date) : now + DAY;
  const pos = (x: number) => `${Math.max(0, Math.min(100, ((x - start) / (end - start)) * 100))}%`;
  const months: number[] = [];
  for (let m = new Date(start); m.getTime() <= end; m.setMonth(m.getMonth() + 1, 1)) months.push(new Date(m.getFullYear(), m.getMonth(), 1).getTime());
  const zones = d.person.thresholdKmh ? paceZones(d.person.thresholdKmh) : null;
  const speeds = [['Walk', 5.5], ['Brisk walk', 6], ['Jog', 8]] as const;
  if (!goal) return <Headline date={date} first="No race or goal date yet." second="Add one in your goals." facts={[]} />;
  const dleft = daysUntil(goal.date, now);
  return (
    <>
      <Headline date={date} first={`${dleft} days to your 5K.`} second={cur ? `Now: ${cur.name.toLowerCase()}.` : now < start ? `Starts ${fmtDay(start)}.` : 'Race month.'}
        facts={[`${d.prefs.trainingDays.map((x) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x]).sort((a, b) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(a) - ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(b)).join(', ')}`, `Walk to 5K: ${done} of ${PLAN_5K.length} done`, `Goal ${fmtDay(goal.date)}`]} />
      <div className="dash-grid">
        <Card i={n()} title={goal.title} span={4} tag={{ text: 'Suggested phases' }} sources={['Your goal', 'Walk to 5K plan in the app']}>
          <div className="dash-timeline" onMouseLeave={() => tip.hide()}>
            {ph.map((p, i) => (
              <div key={p.name} className={`dash-phase ${cur?.name === p.name ? 'now' : ''}`} style={{ left: pos(p.from), width: `calc(${pos(p.to)} - ${pos(p.from)} - 4px)`, animationDelay: `${200 + i * 120}ms`, background: i % 2 ? t.accent2 : t.ink }}
                onMouseMove={(e) => tip.show(e.clientX, e.clientY, { title: p.name, rows: [{ label: 'From', value: fmtDay(p.from) }, { label: 'To', value: fmtDay(p.to - DAY) }, { label: 'What', value: p.text }] })}>
                <span>{p.name}</span>
              </div>
            ))}
            {now >= start && <div className="dash-today" style={{ left: pos(now) }}><span>Today</span></div>}
            <div className="dash-flag" style={{ left: '100%' }}><span>5K</span></div>
          </div>
          <div className="dash-months">{months.map((m) => <span key={m} style={{ left: pos(m) }}>{new Date(m).toLocaleDateString('en-GB', { month: 'short' })}</span>)}</div>
        </Card>
        <Card i={n()} title="This week" span={2} rows={2} tag={{ text: `${week.filter((w) => w.did.length).length} of ${week.length} done` }} sources={['Your training days', 'Pulse app', ...(list.some((s) => s.source === 'garmin') ? [garminSrc(d)] : [])]} garmin={week.some((w) => w.did.some((s) => s.source === 'garmin'))}>
          <ul className="dash-week">
            {week.map((w) => (
              <li key={w.t0}>
                <b>{new Date(w.t0).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}</b>
                <span>{w.did.length ? w.did.map((s) => `${s.name} (${fmtDur(s.durationS)})`).join(', ') : w.planned}</span>
                <em className={`dash-pill ${w.status ?? ''}`}>{w.did.length ? 'Done' : w.status === 'bad' ? 'Missed' : w.before ? (w.t0 + DAY < now ? 'Before plan' : 'Optional') : 'Planned'}</em>
              </li>
            ))}
          </ul>
          {next.length > 0 && (
            <div className="dash-next">
              <h4>Next in Walk to 5K</h4>
              <ul className="dash-notes">{next.slice(0, 3).map((x) => <li key={x.id}><b>{x.name.replace('5K plan · ', '')}</b><span>{x.description.split('. Five minutes')[0]}.</span></li>)}</ul>
            </div>
          )}
        </Card>
        <Card i={n()} title="Walk to 5K" tag={{ text: `${PLAN_5K.length} sessions` }} sources={['Walk to 5K plan, this browser']}>
          <Ring value={done} max={PLAN_5K.length} color={t.accent} track={t.grid} size={112} width={9} tip={{ title: 'Walk to 5K plan', rows: [{ label: 'Done', value: String(done) }, { label: 'Next', value: next[0]?.name ?? 'Finished' }] }}>
            <b className="dash-ring-num"><CountUp value={done} /></b><span>of {PLAN_5K.length}</span>
          </Ring>
          <div className="dash-actions left"><a className="dash-btn" href="#/run" onClick={() => localStorage.setItem('run.workout', 'p5k-next')}>Start next run</a></div>
        </Card>
        {longestRun > 0 && (
          <Card i={n()} title="Longest run" big={<CountUp value={longestRun / 1000} dp={2} />} unit="km" tag={{ text: `${Math.round((longestRun / 5000) * 100)}% of 5K` }} sources={['Pulse app', ...(list.some((s) => s.source === 'garmin' && s.sport === 'run') ? [garminSrc(d)] : [])]} garmin={list.some((s) => s.source === 'garmin' && s.sport === 'run' && s.distanceM === longestRun)}>
            <Bars height={60} radius={t.barRadius} bars={[{ key: 'run', label: 'You', value: longestRun / 1000, color: t.ink, tip: { title: 'Longest run', rows: [{ label: 'Distance', value: fmtKm(longestRun) }] } }, { key: 'goal', label: '5K', value: 5, color: t.accent2, tip: { title: 'Goal', rows: [{ label: 'Distance', value: '5.00 km' }] } }]} />
          </Card>
        )}
        <Card i={n()} title={zones ? 'Your run zones' : 'Plan speeds'} span={2} sources={[zones ? 'Your run threshold in the app' : 'Walk to 5K plan']} tag={zones ? { text: `Threshold ${d.person.thresholdKmh} km/h` } : { text: 'Treadmill' }}>
          <table className="dash-table">
            <thead><tr><th>{zones ? 'Zone' : 'Effort'}</th><th>Speed</th><th>Pace</th>{zones && <th>Feel</th>}</tr></thead>
            <tbody>
              {zones ? zones.map((z) => <tr key={z.n}><td>{z.n}. {z.name}</td><td>{z.lo}–{z.hi} km/h</td><td>{kmhToPace(z.hi)}–{kmhToPace(z.lo)} /km</td><td>{z.feel}</td></tr>)
                : speeds.map(([l, s]) => <tr key={l}><td>{l}</td><td>{s} km/h</td><td>{kmhToPace(s)} /km</td></tr>)}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}

// ---------- Coach's memory ----------
function Memory({ d, t, now, list, date }: SP) {
  const n = counter();
  const p = d.prefs;
  const nodes: CloudNode[] = useMemo(() => {
    const out: CloudNode[] = [];
    if (p.goal) out.push({ id: 'goal', label: p.goal.title, kind: 'plan' });
    p.notes.forEach((x, i) => out.push({ id: `n${i}`, label: x.text, kind: x.kind, links: x.kind === 'plan' && p.goal ? ['goal'] : [] }));
    p.checklist.forEach((c) => out.push({ id: `c${c.id}`, label: `Daily: ${c.label}`, kind: 'note' }));
    if (p.targets?.kcal) out.push({ id: 'food', label: `Target ${p.targets.kcal} kcal a day`, kind: 'note' });
    list.slice(0, 12).forEach((s, i) => out.push({ id: `w${i}`, label: `${s.name}, ${fmtDay(s.t)}`, kind: 'workout', links: s.sport === 'run' || s.sport === 'walk' ? ['goal'] : [] }));
    const m = d.metrics;
    if (m.vo2) out.push({ id: 'vo2', label: `VO2 max ${fmt(m.vo2.value)}`, kind: 'note' });
    if (d.person.heightCm) out.push({ id: 'h', label: `Height ${Math.round(d.person.heightCm)} cm`, kind: 'note' });
    return out;
  }, [d, p, list]);
  const colors = useMemo(() => ({ workout: t.dark ? 'rgba(255,255,255,.75)' : t.muted, note: t.accent2, plan: t.accent }), [t]);
  const facts = Object.entries(d.metrics).filter(([, m]) => m) as [string, Metric][];
  const bySource = new Map<string, { n: number; latest: number }>();
  for (const [, m] of facts) { const s = metricSrc(d, m); const a = ageDays(m, now) ?? 999; const cur = bySource.get(s); bySource.set(s, { n: (cur?.n ?? 0) + 1, latest: Math.min(cur?.latest ?? 999, a) }); }
  return (
    <>
      <Headline date={date} first={`Your coach knows ${nodes.length} things about you.`} second={p.goal ? `Goal: ${p.goal.title}.` : ''}
        facts={[`${list.length} sessions on record`, `${bySource.size} data sources`, p.targets?.protein ? `${p.targets.protein} g protein a day` : '']} />
      <div className="dash-grid">
        <Card i={n()} title="Memory" span={3} rows={2} sources={['Your answers', 'Pulse app', ...(list.some((s) => s.source === 'garmin') ? [garminSrc(d)] : [])]} garmin={list.some((s) => s.source === 'garmin')}>
          <Cloud nodes={nodes} colors={colors} text={t.text} line={t.muted} height={380} />
          <ul className="dash-legend">{(['plan', 'note', 'workout'] as const).map((k) => <li key={k}><i style={{ background: colors[k] }} />{k === 'plan' ? 'Plans' : k === 'note' ? 'Notes' : 'Workouts'}</li>)}</ul>
        </Card>
        <Card i={n()} title="Goals and rules" rows={2} sources={['Your answers']}>
          <ul className="dash-notes">
            {p.goal && <li><b>{p.goal.title}</b><span>{p.goal.detail}</span></li>}
            {p.notes.map((x, i) => <li key={i}><span>{x.text}</span></li>)}
          </ul>
        </Card>
        <Card i={n()} title="Where your numbers come from" span={4} sources={[...bySource.keys()]} garmin={[...bySource.keys()].some((s) => s.includes('Garmin'))}>
          <table className="dash-table">
            <thead><tr><th>Source</th><th>Readings used</th><th>Newest</th></tr></thead>
            <tbody>{[...bySource.entries()].map(([s, v]) => <tr key={s}><td>{s}</td><td>{v.n}</td><td>{v.latest === 999 ? '' : agoText(v.latest)}</td></tr>)}</tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
