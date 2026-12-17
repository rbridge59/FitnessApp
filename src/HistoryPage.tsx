// History: every saved Bike and Treadmill session, with the second-by-second data where it was saved.
import { useEffect, useMemo, useState } from 'react';
import { deleteWorkout, fetchStream, fetchWorkouts, saveWorkout, unpackStream, type WorkoutSummary } from './activity';
import { OutdoorDetail } from './outdoor/OutdoorDetail';
import { ImportPanel } from './outdoor/ImportPanel';
import { sportIcon } from './outdoor/track';
import { encodeActivity, type Sample } from './fit/exportFit';
import { garminUpload, stravaUpload } from './strava';
import { ScorePanel } from './ui/ScorePanel';
import { localWprime, wbalSeries } from './sim/wbal';
import { localZones } from './coach/zonesStore';
import { fmtPace as fmtPaceKm } from './outdoor/track';

type Filter = 'all' | 'bike' | 'run' | 'outdoor';
const fmtDur = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const fmtDate = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const icon = (k: string, w?: WorkoutSummary) => (w?.outdoor ? sportIcon(w.outdoor) : k === 'bike' ? '🚴' : k === 'run' ? '🏃' : '💪');
export { fmtDur, fmtDate };

export function HistoryPage() {
  const [list, setList] = useState<WorkoutSummary[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<WorkoutSummary | null>(null);
  useEffect(() => { fetchWorkouts(true).then((r) => setList(r.workouts), (e) => setError((e as Error).message)); }, []);

  const [importing, setImporting] = useState(false);
  const shown = (list ?? []).filter((w) => (filter === 'all' ? w.kind !== 'strength' : filter === 'outdoor' ? !!w.outdoor : w.kind === filter && !w.outdoor));
  const totals = useMemo(() => ({
    n: shown.length, km: shown.reduce((a, w) => a + w.distanceM, 0) / 1000, h: shown.reduce((a, w) => a + w.durationS, 0) / 3600, kcal: shown.reduce((a, w) => a + (w.kcal ?? 0), 0),
  }), [shown]);

  if (open) return <SessionDetail w={open} onBack={() => setOpen(null)} onDeleted={() => { setList((l) => (l ?? []).filter((x) => x.start !== open.start)); setOpen(null); }} onChanged={(n) => { setList((l) => (l ?? []).map((x) => (x.start === n.start ? n : x))); setOpen(n); }} />;
  const added = (w: WorkoutSummary) => { saveWorkout(w); const { samples: _s, ...sum } = w; void _s; setList((l) => [{ ...sum, hasStream: true }, ...(l ?? []).filter((x) => x.start !== w.start)].sort((a, b) => b.start.localeCompare(a.start))); setImporting(false); setFilter('outdoor'); };
  return (
    <div className="history">
      <h1>History</h1>
      <div className="adjust">
        {(['all', 'outdoor', 'bike', 'run'] as Filter[]).map((f) => <button key={f} className={filter === f ? '' : 'secondary'} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'outdoor' ? '📍 Outdoor' : f === 'bike' ? '🚴 Bike' : '🏃 Treadmill'}</button>)}
        <button className="secondary" style={{ marginLeft: 'auto' }} onClick={() => setImporting((v) => !v)}>{importing ? 'Close import' : '⬇️ Import a walk, run or ride'}</button>
      </div>
      {importing && <ImportPanel have={list ?? []} onAdded={added} />}
      {error && <p className="warn">{error === 'Wrong or missing app key' ? 'Enter your app key in Settings to see your history.' : error}</p>}
      {list === null && !error && <p className="muted">Loading…</p>}
      {list && (
        <>
          <p className="muted">{totals.n} sessions · {totals.km.toFixed(1)} km · {totals.h.toFixed(1)} hours · {Math.round(totals.kcal).toLocaleString()} kcal</p>
          <table className="hist-table">
            <thead><tr><th></th><th>When</th><th>Session</th><th>Time</th><th>Distance</th><th>kcal</th><th>Avg HR</th><th>Power / steps</th><th>Plan score</th></tr></thead>
            <tbody>
              {shown.map((w) => (
                <tr key={w.start} onClick={() => setOpen(w)}>
                  <td>{icon(w.kind, w)}</td><td>{fmtDate(w.start)}</td><td>{w.name}</td><td>{fmtDur(w.durationS)}</td>
                  <td>{(w.distanceM / 1000).toFixed(2)} km</td><td>{w.kcal ?? '–'}</td><td>{w.avgHr ?? '–'}</td>
                  <td>{w.kind === 'bike' ? (w.avgPower ? `${w.avgPower} W` : w.outdoor ? `${w.avgSpeedKmh} km/h` : '–') : (w.steps ? w.steps.toLocaleString() : '–')}</td>
                  <td>{w.score ? `${w.score.overall}%` : '–'}</td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={9} className="muted">No sessions yet. Finished rides, runs and outdoor walks are saved here automatically.</td></tr>}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

export function SessionDetail({ w, onBack, onDeleted, onChanged, backLabel = '← All sessions' }: { w: WorkoutSummary; onBack: () => void; onDeleted: () => void; onChanged?: (w: WorkoutSummary) => void; backLabel?: string }) {
  const [samples, setSamples] = useState<Sample[] | null>(null);
  const [msg, setMsg] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => { if (w.samples?.length) { setSamples(w.samples); return; } fetchStream(w.start).then((p) => setSamples(unpackStream(p)), () => setSamples([])); }, [w.start, w.samples]);
  const sport = w.outdoor === 'walk' ? 'walking' : w.kind === 'bike' ? 'cycling' : 'running';
  const fit = () => encodeActivity(samples!, sport, !!w.outdoor);
  const indoor = w.outdoor ? '' : w.kind === 'run' ? ' (treadmill)' : '';
  const download = () => {
    const url = URL.createObjectURL(new Blob([fit() as BlobPart], { type: 'application/vnd.ant.fit' }));
    const a = document.createElement('a'); a.href = url; a.download = `${w.kind}-${w.start.slice(0, 16).replace(/[:T]/g, '-')}.fit`; a.click(); URL.revokeObjectURL(url);
  };
  const upload = async () => {
    setMsg('Uploading to Strava…'); setLink(null);
    try { const r = await stravaUpload(fit(), `${w.name}${indoor}`); setMsg(r.url ? 'Uploaded to Strava.' : 'Uploaded; Strava is still processing it.'); setLink(r.url); }
    catch (e) { setMsg((e as Error).message); }
  };
  const toGarmin = async () => {
    setMsg('Uploading to Garmin Connect…'); setLink(null);
    try { const r = await garminUpload(fit(), `${w.name}${indoor}`); setMsg(r.duplicate ? r.status : 'Uploaded to Garmin Connect. It will reach Strava from there.'); setLink(r.url); }
    catch (e) { setMsg((e as Error).message); }
  };
  const remove = async () => { if (!confirm('Delete this session from your history?')) return; try { await deleteWorkout(w.start); onDeleted(); } catch (e) { setMsg((e as Error).message); } };
  const stats: [string, string][] = [
    ['Time', fmtDur(w.durationS)], ['Distance', `${(w.distanceM / 1000).toFixed(2)} km`], ['Avg speed', `${w.avgSpeedKmh} km/h`],
    ...(w.outdoor && w.outdoor !== 'ride' ? [['Avg pace', w.distanceM > 0 ? `${fmtPaceKm(w.durationS / (w.distanceM / 1000))} /km` : '–'] as [string, string]] : []),
    ['Calories', w.kcal ? `${w.kcal} kcal` : '–'], ['Avg / max HR', w.avgHr ? `${w.avgHr} / ${w.maxHr ?? '–'} bpm` : '–'],
    ...(w.kind === 'bike' ? (w.outdoor && !w.avgPower ? [] : [['Avg / max power', w.avgPower ? `${w.avgPower} / ${w.maxPower ?? '–'} W` : '–'] as [string, string]]) : [['Steps', w.steps ? w.steps.toLocaleString() : '–'] as [string, string]]),
    ...(w.avgCadence ? [['Cadence', `${w.avgCadence} ${w.kind === 'bike' ? 'rpm' : 'steps/min'}`] as [string, string]] : []),
    ['Climb', `${w.climbM ?? 0} m${w.descentM !== undefined ? ` up · ${w.descentM} m down` : ''}`],
  ];
  const has = (k: keyof Sample) => !!samples?.some((s) => s[k] !== undefined && s[k] !== 0);
  return (
    <div className="history">
      <button className="secondary" onClick={onBack}>{backLabel}</button>
      <h1>{icon(w.kind, w)} {w.name}</h1>
      <p className="muted">{fmtDate(w.start)}{w.source === 'watch' ? ' · recorded on your Apple Watch' : w.source === 'garmin' ? ' · from your Garmin' : w.source === 'file' ? ' · imported file' : w.source === 'phone' ? ' · recorded on your phone' : ''}</p>
      <div className="hist-stats">{stats.map(([k, v]) => <div key={k} className="metric"><span className="label">{k}</span><span className="value">{v}</span></div>)}</div>
      <ScorePanel score={w.score} title="Score against the plan" />
      {samples === null ? <p className="muted">Loading the detailed data…</p> : samples.length === 0 ? (
        <p className="muted">Only the summary was saved for this session (it was recorded before history saving was added), so there's no chart or file.</p>
      ) : (
        <>
          {samples.some((s) => s.lat !== undefined) && <OutdoorDetail w={w} samples={samples} hover={hover} onSamples={(s, n) => { setSamples(s); onChanged?.(n); }} />}
          {w.outdoor && w.outdoor !== 'ride'
            ? <Chart samples={samples} label="Pace" unit="/km" get={(s) => (s.speed > 0.5 ? Math.min(1200, 1000 / s.speed) : undefined)} fmt={fmtPaceKm} colour="#3b82f6" hover={hover} onHover={setHover} invert fromMin />
            : <Chart samples={samples} label="Speed" unit="km/h" get={(s) => s.speed * 3.6} digits={1} colour="#3b82f6" hover={hover} onHover={setHover} />}
          {w.outdoor && <Chart samples={samples} label="Elevation" unit="m" get={(s) => s.altitude} colour="#a3a3a3" hover={hover} onHover={setHover} fromMin />}
          {has('power') && <Chart samples={samples} label="Power" unit="W" get={(s) => s.power} colour="#f59e0b" hover={hover} onHover={setHover} />}
          {w.kind === 'bike' && has('power') && <WbalChart samples={samples} />}
          {has('heartRate') && <Chart samples={samples} label="Heart rate" unit="bpm" get={(s) => s.heartRate} colour="#ef4444" hover={hover} onHover={setHover} fromMin />}
          {has('cadence') && <Chart samples={samples} label="Cadence" unit={w.kind === 'bike' ? 'rpm' : 'steps/min'} get={(s) => s.cadence} colour="#8b5cf6" hover={hover} onHover={setHover} />}
          {has('steps') && <Chart samples={samples} label="Steps" unit="" get={(s) => s.steps} colour="#14b8a6" hover={hover} onHover={setHover} />}
          <div className="adjust">
            <button onClick={download}>Download .FIT</button>
            <button onClick={toGarmin}>Upload to Garmin</button>
            <button className="secondary" onClick={upload}>Upload to Strava</button>
          </div>
        </>
      )}
      {msg && <p className={link ? '' : 'muted'}>{msg} {link && <a href={link} target="_blank" rel="noreferrer">Open activity</a>}</p>}
      <p><button className="secondary" onClick={remove}>Delete this session</button></p>
    </div>
  );
}

/** One metric over time, with a hover readout. */
function Chart({ samples, label, unit, get, colour, digits = 0, hover: hoverIn, onHover, fmt, invert, fromMin }: {
  samples: Sample[]; label: string; unit: string; get: (s: Sample) => number | undefined; colour: string; digits?: number;
  /** Shared hover (so the map and the other charts follow). */ hover?: number | null; onHover?: (i: number | null) => void;
  fmt?: (v: number) => string; /** Lower is better (pace): draw upside down. */ invert?: boolean; /** Scale from the lowest value, not 0. */ fromMin?: boolean;
}) {
  const [own, setOwn] = useState<number | null>(null);
  const hover = onHover ? hoverIn ?? null : own;
  const setHover = onHover ?? setOwn;
  const show = (v: number) => (fmt ? fmt(v) : v.toFixed(digits));
  const W = 900, H = 120, P = 4;
  const t0 = samples[0].time.getTime(), tN = samples[samples.length - 1].time.getTime() || t0 + 1;
  const vals = samples.map(get);
  const nums = vals.filter((v): v is number => v !== undefined);
  let lo = 0, hi = Math.max(1, ...nums) * 1.08;
  if (fromMin && nums.length) { const mn = Math.min(...nums), mx = Math.max(...nums), pad = Math.max(1, (mx - mn) * 0.08); lo = mn - pad; hi = mx + pad; }
  const x = (i: number) => P + ((samples[i].time.getTime() - t0) / (tN - t0)) * (W - 2 * P);
  const y = (v: number) => { const f = (v - lo) / (hi - lo); return invert ? P + f * (H - 2 * P) : H - P - f * (H - 2 * P); };
  let d = '';
  vals.forEach((v, i) => { if (v === undefined) return; d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; });
  const avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
  const hv = hover !== null ? vals[hover] : undefined;
  return (
    <div className="hist-chart">
      <div className="hist-chart-head"><strong>{label}</strong> <span className="muted">avg {show(avg)} {unit}</span>
        {hover !== null && samples[hover] && <span className="hist-read">{fmtDur(Math.round((samples[hover].time.getTime() - t0) / 1000))} · {(samples[hover].distance / 1000).toFixed(2)} km · {hv === undefined ? '–' : show(hv)} {unit}</span>}</div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => setHover(indexAt(samples, e.currentTarget, e.clientX))}
        onTouchMove={(e) => setHover(indexAt(samples, e.currentTarget, e.touches[0].clientX))}>
        <line x1={P} x2={W - P} y1={y(avg)} y2={y(avg)} className="hist-avg" />
        <path d={d} fill="none" stroke={colour} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {hover !== null && samples[hover] && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="hist-cross" vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}

/** W′ balance through the ride, from the power data (CP = your current FTP). */
function WbalChart({ samples }: { samples: Sample[] }) {
  const w0 = localWprime(), cp = localZones().ftp;
  const series = wbalSeries(samples.map((s) => s.power), cp, w0);
  const min = Math.min(...series);
  const idx = new Map(samples.map((s, i) => [s, i]));
  return <Chart samples={samples} label={`W′ balance (lowest ${Math.round((min / w0) * 100)}%, FTP ${cp} W, W′ ${(w0 / 1000).toFixed(1)} kJ)`} unit="kJ" get={(s) => Math.max(0, series[idx.get(s) ?? 0]) / 1000} digits={1} colour="#22c55e" />;
}

/** Sample nearest in time to a horizontal position on a chart. */
function indexAt(samples: Sample[], el: Element, clientX: number): number {
  const r = el.getBoundingClientRect();
  const f = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  const t0 = samples[0].time.getTime(), t = t0 + f * (samples[samples.length - 1].time.getTime() - t0);
  let lo = 0, hi = samples.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (samples[mid].time.getTime() < t) lo = mid + 1; else hi = mid; }
  return lo;
}
