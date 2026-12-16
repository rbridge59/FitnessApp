// History: every saved Bike and Treadmill session, with the second-by-second data where it was saved.
import { useEffect, useMemo, useState } from 'react';
import { deleteWorkout, fetchStream, fetchWorkouts, unpackStream, type WorkoutSummary } from './activity';
import { encodeActivity, type Sample } from './fit/exportFit';
import { garminUpload, stravaUpload } from './strava';
import { ScorePanel } from './ui/ScorePanel';
import { localWprime, wbalSeries } from './sim/wbal';
import { localZones } from './coach/zonesStore';

type Filter = 'all' | 'bike' | 'run';
const fmtDur = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const fmtDate = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const icon = (k: string) => (k === 'bike' ? '🚴' : k === 'run' ? '🏃' : '💪');

export function HistoryPage() {
  const [list, setList] = useState<WorkoutSummary[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<WorkoutSummary | null>(null);
  useEffect(() => { fetchWorkouts(true).then((r) => setList(r.workouts), (e) => setError((e as Error).message)); }, []);

  const shown = (list ?? []).filter((w) => (filter === 'all' ? w.kind !== 'strength' : w.kind === filter));
  const totals = useMemo(() => ({
    n: shown.length, km: shown.reduce((a, w) => a + w.distanceM, 0) / 1000, h: shown.reduce((a, w) => a + w.durationS, 0) / 3600, kcal: shown.reduce((a, w) => a + (w.kcal ?? 0), 0),
  }), [shown]);

  if (open) return <Detail w={open} onBack={() => setOpen(null)} onDeleted={() => { setList((l) => (l ?? []).filter((x) => x.start !== open.start)); setOpen(null); }} />;
  return (
    <div className="history">
      <h1>History</h1>
      <div className="adjust">
        {(['all', 'bike', 'run'] as Filter[]).map((f) => <button key={f} className={filter === f ? '' : 'secondary'} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'bike' ? '🚴 Bike' : '🏃 Treadmill'}</button>)}
      </div>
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
                  <td>{icon(w.kind)}</td><td>{fmtDate(w.start)}</td><td>{w.name}</td><td>{fmtDur(w.durationS)}</td>
                  <td>{(w.distanceM / 1000).toFixed(2)} km</td><td>{w.kcal ?? '–'}</td><td>{w.avgHr ?? '–'}</td>
                  <td>{w.kind === 'bike' ? (w.avgPower ? `${w.avgPower} W` : '–') : (w.steps ? w.steps.toLocaleString() : '–')}</td>
                  <td>{w.score ? `${w.score.overall}%` : '–'}</td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={9} className="muted">No sessions yet. Finished rides and runs are saved here automatically.</td></tr>}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

function Detail({ w, onBack, onDeleted }: { w: WorkoutSummary; onBack: () => void; onDeleted: () => void }) {
  const [samples, setSamples] = useState<Sample[] | null>(null);
  const [msg, setMsg] = useState('');
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => { fetchStream(w.start).then((p) => setSamples(unpackStream(p)), () => setSamples([])); }, [w.start]);
  const sport = w.kind === 'bike' ? 'cycling' : 'running';
  const fit = () => encodeActivity(samples!, sport);
  const download = () => {
    const url = URL.createObjectURL(new Blob([fit() as BlobPart], { type: 'application/vnd.ant.fit' }));
    const a = document.createElement('a'); a.href = url; a.download = `${w.kind}-${w.start.slice(0, 16).replace(/[:T]/g, '-')}.fit`; a.click(); URL.revokeObjectURL(url);
  };
  const upload = async () => {
    setMsg('Uploading to Strava…'); setLink(null);
    try { const r = await stravaUpload(fit(), `${w.name}${w.kind === 'run' ? ' (treadmill)' : ''}`); setMsg(r.url ? 'Uploaded to Strava.' : 'Uploaded; Strava is still processing it.'); setLink(r.url); }
    catch (e) { setMsg((e as Error).message); }
  };
  const toGarmin = async () => {
    setMsg('Uploading to Garmin Connect…'); setLink(null);
    try { const r = await garminUpload(fit(), `${w.name}${w.kind === 'run' ? ' (treadmill)' : ''}`); setMsg(r.duplicate ? r.status : 'Uploaded to Garmin Connect. It will reach Strava from there.'); setLink(r.url); }
    catch (e) { setMsg((e as Error).message); }
  };
  const remove = async () => { if (!confirm('Delete this session from your history?')) return; try { await deleteWorkout(w.start); onDeleted(); } catch (e) { setMsg((e as Error).message); } };
  const stats: [string, string][] = [
    ['Time', fmtDur(w.durationS)], ['Distance', `${(w.distanceM / 1000).toFixed(2)} km`], ['Avg speed', `${w.avgSpeedKmh} km/h`],
    ['Calories', w.kcal ? `${w.kcal} kcal` : '–'], ['Avg / max HR', w.avgHr ? `${w.avgHr} / ${w.maxHr ?? '–'} bpm` : '–'],
    ...(w.kind === 'bike' ? [['Avg / max power', w.avgPower ? `${w.avgPower} / ${w.maxPower ?? '–'} W` : '–'] as [string, string]] : [['Steps', w.steps ? w.steps.toLocaleString() : '–'] as [string, string]]),
    ['Climb', `${w.climbM ?? 0} m`],
  ];
  const has = (k: keyof Sample) => !!samples?.some((s) => s[k] !== undefined && s[k] !== 0);
  return (
    <div className="history">
      <button className="secondary" onClick={onBack}>← All sessions</button>
      <h1>{icon(w.kind)} {w.name}</h1>
      <p className="muted">{fmtDate(w.start)}</p>
      <div className="hist-stats">{stats.map(([k, v]) => <div key={k} className="metric"><span className="label">{k}</span><span className="value">{v}</span></div>)}</div>
      <ScorePanel score={w.score} title="Score against the plan" />
      {samples === null ? <p className="muted">Loading the detailed data…</p> : samples.length === 0 ? (
        <p className="muted">Only the summary was saved for this session (it was recorded before history saving was added), so there's no chart or file.</p>
      ) : (
        <>
          <Chart samples={samples} label="Speed" unit="km/h" get={(s) => s.speed * 3.6} digits={1} colour="#3b82f6" />
          {has('power') && <Chart samples={samples} label="Power" unit="W" get={(s) => s.power} colour="#f59e0b" />}
          {w.kind === 'bike' && has('power') && <WbalChart samples={samples} />}
          {has('heartRate') && <Chart samples={samples} label="Heart rate" unit="bpm" get={(s) => s.heartRate} colour="#ef4444" />}
          {has('cadence') && <Chart samples={samples} label="Cadence" unit="rpm" get={(s) => s.cadence} colour="#8b5cf6" />}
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
function Chart({ samples, label, unit, get, colour, digits = 0 }: { samples: Sample[]; label: string; unit: string; get: (s: Sample) => number | undefined; colour: string; digits?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 900, H = 120, P = 4;
  const t0 = samples[0].time.getTime(), tN = samples[samples.length - 1].time.getTime() || t0 + 1;
  const vals = samples.map(get);
  const nums = vals.filter((v): v is number => v !== undefined);
  const lo = 0, hi = Math.max(1, ...nums) * 1.08;
  const x = (i: number) => P + ((samples[i].time.getTime() - t0) / (tN - t0)) * (W - 2 * P);
  const y = (v: number) => H - P - ((v - lo) / (hi - lo)) * (H - 2 * P);
  let d = '';
  vals.forEach((v, i) => { if (v === undefined) return; d += `${d ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; });
  const avg = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
  const hv = hover !== null ? vals[hover] : undefined;
  return (
    <div className="hist-chart">
      <div className="hist-chart-head"><strong>{label}</strong> <span className="muted">avg {avg.toFixed(digits)} {unit}</span>
        {hover !== null && <span className="hist-read">{fmtDur(Math.round((samples[hover].time.getTime() - t0) / 1000))} · {hv === undefined ? '–' : hv.toFixed(digits)} {unit}</span>}</div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const f = (e.clientX - r.left) / r.width; setHover(Math.max(0, Math.min(samples.length - 1, Math.round(f * (samples.length - 1))))); }}>
        <line x1={P} x2={W - P} y1={y(avg)} y2={y(avg)} className="hist-avg" />
        <path d={d} fill="none" stroke={colour} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="hist-cross" vectorEffect="non-scaling-stroke" />}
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
