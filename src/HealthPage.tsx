import { useCallback, useEffect, useMemo, useState } from 'react';
import { dailyLast, formatValue, healthHistory, healthStates, isNum, METRICS, resolveMetrics, type Metric, type Sensor, type Series } from './health/api';
import { LineChart, Sparkline } from './health/Chart';
import { getAppKey, setAppKey } from './strava';
import { BodyPodSection } from './health/WeighIn';
import { fetchLive, fetchWorkouts, type LiveSnapshot, type WorkoutSummary } from './activity';
import { TodayView } from './health/Today';
import { RecoveryView, SleepView, StrainView } from './health/Scores';
import { FoodView } from './health/Food';
import { api, type Insights } from './api';
import { shareWorkout } from './health/share';
import { currentUser } from './auth';

const hms = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60); return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(x).padStart(2, '0')}`; };
const pace = (kmh: number) => (kmh < 1 ? '–' : `${Math.floor(60 / kmh)}:${String(Math.round((60 / kmh % 1) * 60)).padStart(2, '0')}`);

function LivePanel() {
  const [live, setLive] = useState<LiveSnapshot | null>(null);
  useEffect(() => {
    let stop = false;
    const tick = () => fetchLive().then((r) => { if (!stop) setLive(r.live); }, () => {});
    tick();
    const id = setInterval(tick, 2000);
    return () => { stop = true; clearInterval(id); };
  }, []);
  if (!live) return null;
  if (live.kind === 'strength') return (
    <div className="panel live-panel">
      <div className="live-head"><span className="live-dot" />{live.state === 'paused' ? 'Paused' : 'Live'}: Trainer · {live.name}</div>
      <div className="metrics">
        <div className="metric"><span className="label">Time</span><span className="value">{hms(live.elapsedS)}</span></div>
        <div className="metric"><span className="label">Exercise</span><span className="value">{live.exercise ?? '–'}</span></div>
        <div className="metric"><span className="label">Reps</span><span className="value">{live.reps ?? 0}{live.target ? <small> / {live.target}</small> : null}</span></div>
        <div className="metric"><span className="label">Form</span><span className="value">{live.formPct ?? '–'} <small>%</small></span></div>
      </div>
    </div>
  );
  const bike = live.kind === 'bike';
  const tiles: [string, string, string][] = [
    ['Time', hms(live.elapsedS), ''],
    ['Distance', (live.distanceM / 1000).toFixed(2), 'km'],
    bike ? ['Power', String(live.power ?? 0), 'W'] : ['Pace', pace(live.speedKmh), '/km'],
    ['Speed', live.speedKmh.toFixed(1), 'km/h'],
    ['Heart rate', live.hr ? String(live.hr) : '–', 'bpm'],
    bike ? ['Cadence', String(live.cadence ?? 0), 'rpm'] : ['Incline', (live.inclinePct ?? 0).toFixed(1), '%'],
    bike ? ['Gradient', `${(live.gradePct ?? 0).toFixed(1)}`, '%'] : ['', '', ''],
  ];
  return (
    <div className="panel live-panel">
      <div className="live-head"><span className="live-dot" />{live.state === 'paused' ? 'Paused' : 'Live'}: {bike ? 'Bike' : 'Treadmill'} · {live.name}</div>
      <div className="metrics">{tiles.filter((t) => t[0]).map(([l, v, u]) => <div key={l} className="metric"><span className="label">{l}</span><span className="value">{v} <small>{u}</small></span></div>)}</div>
    </div>
  );
}

function Workouts() {
  const [list, setList] = useState<WorkoutSummary[] | null>(null);
  useEffect(() => { fetchWorkouts().then((r) => setList(r.workouts), () => setList([])); }, []);
  if (!list || !list.length) return null;
  const weekAgo = Date.now() - 7 * 86400_000;
  const wk = list.filter((w) => Date.parse(w.start) > weekAgo);
  return (
    <section>
      <h3 className="group-title">Indoor workouts</h3>
      <div className="health-cards">
        <div className="health-card"><span className="label">This week</span><span className="value">{wk.length} <small>sessions</small></span></div>
        <div className="health-card"><span className="label">Time this week</span><span className="value">{hms(wk.reduce((a, w) => a + w.durationS, 0))}</span></div>
        <div className="health-card"><span className="label">Distance this week</span><span className="value">{(wk.reduce((a, w) => a + w.distanceM, 0) / 1000).toFixed(1)} <small>km</small></span></div>
      </div>
      <table className="steps workouts"><thead><tr><th></th><th>When</th><th>Workout</th><th>Time</th><th>Distance</th><th>Avg</th><th>Heart rate</th><th>Power</th><th></th></tr></thead><tbody>
        {list.slice(0, 20).map((w) => (
          <tr key={w.start}>
            <td>{w.kind === 'bike' ? '🚴' : w.kind === 'strength' ? '💪' : '🏃'}</td>
            <td>{new Date(w.start).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
            <td>{w.name}</td><td>{hms(w.durationS)}</td><td>{w.kind === 'strength' ? `${w.reps ?? 0} reps` : `${(w.distanceM / 1000).toFixed(2)} km`}</td>
            <td>{w.kind === 'strength' ? `${w.formPct ?? '–'}% form${w.volumeKg ? ` · ${w.volumeKg} kg lifted` : ''}` : w.kind === 'run' ? `${pace(w.avgSpeedKmh)} /km` : `${w.avgSpeedKmh} km/h`}</td>
            <td>{w.avgHr ? `${w.avgHr} avg · ${w.maxHr} max` : '–'}</td>
            <td>{w.avgPower ? `${w.avgPower} W avg` : '–'}</td>
            <td><button className="secondary" title="Share" onClick={() => shareWorkout(w)}>Share</button></td>
          </tr>
        ))}
      </tbody></table>
    </section>
  );
}

type Tab = 'today' | 'recovery' | 'strain' | 'sleep' | 'food' | 'data';
const TABS: [Tab, string][] = [['today', 'Today'], ['recovery', 'Recovery'], ['strain', 'Strain'], ['sleep', 'Sleep'], ['food', 'Food'], ['data', 'Body & data']];

const SOURCE_NAMES = { garmin: 'Garmin', withings: 'Withings', apple: 'Apple Health' } as const;
const GROUPS = ['Activity', 'Heart', 'Sleep', 'Recovery', 'Body'] as const;
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

export function HealthPage() {
  const [key, setKey] = useState(getAppKey());
  const [sensors, setSensors] = useState<Sensor[] | null>(null);
  const [configured, setConfigured] = useState(true);
  const [error, setError] = useState('');
  const [week, setWeek] = useState<Series>({});
  const [selected, setSelected] = useState<{ sensor: Sensor; metric?: Metric } | null>(null);
  const [days, setDays] = useState(30);
  const [detail, setDetail] = useState<[number, number][] | null>(null);
  const [filter, setFilter] = useState('');
  const [tab, setTab] = useState<Tab>(() => { const t = localStorage.getItem('health.tab') as Tab; return TABS.some(([k]) => k === t) ? t : 'today'; });
  const [insights, setInsights] = useState<Insights | null>(null);
  const [insightsErr, setInsightsErr] = useState('');
  useEffect(() => { localStorage.setItem('health.tab', tab); window.scrollTo({ top: 0 }); }, [tab]);
  const loadInsights = useCallback(() => api<Insights>('/api/insights').then((r) => { setInsights(r); setInsightsErr(''); }, (e) => setInsightsErr((e as Error).message)), []);
  useEffect(() => { if (key) loadInsights(); }, [key, loadInsights]);
  useEffect(() => { const f = (e: Event) => setTab((e as CustomEvent).detail as Tab); window.addEventListener('health-tab', f); return () => window.removeEventListener('health-tab', f); }, []);
  const kcalTarget = insights?.calorieTarget;

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await healthStates();
      setConfigured(r.configured); setSensors(r.sensors);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { if (key) load(); }, [key, load]);
  useEffect(() => { const id = setInterval(() => { if (getAppKey()) load(); }, 5 * 60_000); return () => clearInterval(id); }, [load]);

  const headline = useMemo(() => (sensors ? resolveMetrics(sensors) : []), [sensors]);

  // 7-day sparklines for the headline cards.
  useEffect(() => {
    if (!headline.length) return;
    healthHistory(headline.map((h) => h.sensor.id), 7).then(setWeek).catch(() => {});
  }, [headline]);

  // Big chart for the selected sensor.
  useEffect(() => {
    if (!selected) return;
    setDetail(null);
    healthHistory([selected.sensor.id], days).then((s) => setDetail(s[selected.sensor.id] ?? [])).catch((e) => setError((e as Error).message));
  }, [selected, days]);

  if (!key) return (
    <>
      <header><h1>Health</h1></header>
      <div className="panel">
        <p>Your health data is private, so enter your app key (the same one as the Strava panel) to see it on this browser.</p>
        <form onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('k') as string; setAppKey(v); setKey(v); }}>
          <input name="k" type="password" placeholder="App key" /> <button>Unlock</button>
        </form>
      </div>
    </>
  );

  const sources = (['garmin', 'withings', 'apple'] as const).map((src) => {
    const list = (sensors ?? []).filter((s) => s.source === src);
    const latest = list.reduce((a, s) => (s.updated > a ? s.updated : a), '');
    return { src, count: list.length, latest };
  });
  const aboutSel = selected && (selected.metric ?? METRICS.find(() => false));
  const daily = selected?.metric && ['steps', 'active', 'intensity', 'sleepScore', 'sleep', 'deep', 'rhr', 'hrv', 'stress', 'recovery'].includes(selected.metric.key);
  const chartPoints = detail && (daily && days > 2 ? dailyLast(detail) : detail);

  return (
    <div className="hx">
      <header className="hx-header">
        <h1>Health</h1>
        <div className="devices">
          {sources.map((s) => <span key={s.src} className={`pill ${s.count ? 'on' : ''}`} title={s.latest ? `Updated ${ago(s.latest)}` : 'No data'}>{SOURCE_NAMES[s.src]}{s.latest ? ` · ${ago(s.latest)}` : ''}</span>)}
          <button className="secondary" onClick={load}>Refresh</button>
        </div>
      </header>
      {error && <p className="warn" onClick={() => setError('')}>{error}{/key/i.test(error) && <> <button className="secondary" onClick={() => { setAppKey(''); setKey(''); }}>Change key</button></>}</p>}
      {!configured && <p className="warn">No health data yet. Link your Garmin, Withings or Apple Health in <a href="#/settings">Settings → Your devices</a>{currentUser()?.role === 'admin' || !currentUser() ? ', or connect Home Assistant in Settings → Connections' : ''}.</p>}
      <nav className="hx-tabs" role="tablist">
        {TABS.map(([t, label]) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{label}</button>)}
      </nav>

      <LivePanel />

      {['today', 'recovery', 'strain', 'sleep'].includes(tab) && !insights && (insightsErr ? <p className="warn" onClick={loadInsights}>{insightsErr} (tap to retry)</p> : <p className="muted">Loading…</p>)}
      {tab === 'today' && insights && <TodayView data={insights} reload={loadInsights} sensors={sensors ?? []} go={setTab} />}
      {tab === 'recovery' && insights?.scores && <RecoveryView scores={insights.scores} headline={headline} sensors={sensors ?? []} />}
      {tab === 'strain' && insights?.scores && <StrainView scores={insights.scores} headline={headline}><Workouts /></StrainView>}
      {tab === 'sleep' && insights?.scores && <SleepView scores={insights.scores} headline={headline} />}
      {tab === 'food' && <div className="hx-food"><FoodView target={kcalTarget} /></div>}
      {tab === 'data' && <>
      {!sensors && !error && <p className="muted">Loading…</p>}

      {selected && (
        <div className="panel">
          <div className="detail-head">
            <div><h2>{selected.metric?.label ?? selected.sensor.name}</h2><span className="muted">{SOURCE_NAMES[selected.sensor.source]} · now {formatValue(aboutSel ?? undefined, selected.sensor)} {selected.sensor.unit}</span></div>
            <div className="adjust">
              {[1, 7, 30, 90, 365].map((d) => <button key={d} className={days === d ? '' : 'secondary'} onClick={() => setDays(d)}>{d === 1 ? '24 h' : d === 365 ? '1 year' : `${d} days`}</button>)}
              <button className="secondary" onClick={() => setSelected(null)}>Close</button>
            </div>
          </div>
          {chartPoints ? <LineChart points={chartPoints} unit={selected.sensor.unit} /> : <p className="muted">Loading history…</p>}
          {daily && days > 2 && <p className="muted">One point per day (the day's final reading).</p>}
        </div>
      )}

      {GROUPS.map((g) => {
        const cards = headline.filter((h) => h.metric.group === g);
        if (!cards.length) return null;
        return (
          <section key={g}>
            <h3 className="group-title">{g}</h3>
            <div className="health-cards">
              {cards.map(({ metric, sensor }) => {
                const pts = week[sensor.id] ? dailyLast(week[sensor.id]) : [];
                const sys = metric.key === 'bp' ? sensors?.find((s) => /diastolic/.test(s.id) && s.source === sensor.source && isNum(s)) : undefined;
                return (
                  <button key={metric.key} className={`health-card ${selected?.sensor.id === sensor.id ? 'sel' : ''}`} onClick={() => { setSelected({ sensor, metric }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                    <span className="label">{metric.label}</span>
                    <span className="value">{formatValue(metric, sensor)}{sys ? `/${Math.round(Number(sys.state))}` : ''} <small>{metric.fmt ? '' : sensor.unit}</small></span>
                    <Sparkline points={pts} />
                    <span className="muted small">{SOURCE_NAMES[sensor.source]} · {ago(sensor.updated)}</span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}

      <BodyPodSection />

      <Workouts />

      {sensors && sensors.length > 0 && (
        <details className="panel all-sensors">
          <summary>All health sensors ({sensors.length})</summary>
          <input placeholder="Search" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {(['garmin', 'withings', 'apple'] as const).map((src) => {
            const list = sensors.filter((s) => s.source === src && s.name.toLowerCase().includes(filter.toLowerCase()));
            if (!list.length) return null;
            return (
              <div key={src}>
                <h4>{SOURCE_NAMES[src]}</h4>
                <table className="steps"><tbody>
                  {list.map((s) => (
                    <tr key={s.id} className={isNum(s) ? 'clickable' : ''} onClick={() => isNum(s) && (setSelected({ sensor: s }), window.scrollTo({ top: 0, behavior: 'smooth' }))}>
                      <td>{s.name}</td><td>{formatValue(undefined, s)} {s.unit}</td><td className="muted">{ago(s.updated)}</td>
                    </tr>
                  ))}
                </tbody></table>
              </div>
            );
          })}
        </details>
      )}
      </>}
    </div>
  );
}
