// Map and stage-by-stage table for a session with GPS: the route coloured by a vital, a marker that
// follows the charts, and a row per km (or 500 m, mile or 1,000 steps) with pace, heart rate, steps,
// cadence, climb and calories. Tap a row to see that stage on the map.
import { useMemo, useState } from 'react';
import type { Sample } from '../fit/exportFit';
import { updateWorkout, type WorkoutSummary } from '../activity';
import { RouteMap } from '../ui/RouteMap';
import { fillHeartRate, fmtPace, splits, SPLIT_LABEL, type SplitBy } from './track';
import { garminDayHr, summariseOutdoor } from './save';

type ColourBy = 'hr' | 'pace' | 'alt' | 'cad' | 'power' | 'plain';
const fmtDur = (s: number) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };

export function OutdoorDetail({ w, samples, hover, onSamples }: { w: WorkoutSummary; samples: Sample[]; hover: number | null; onSamples?: (s: Sample[], w: WorkoutSummary) => void }) {
  const hasHr = samples.some((s) => s.heartRate);
  const ride = w.outdoor === 'ride' || (!w.outdoor && w.kind === 'bike');
  const [by, setBy] = useState<ColourBy>(hasHr ? 'hr' : 'pace');
  const [splitBy, setSplitBy] = useState<SplitBy>(() => (localStorage.getItem('outdoor.splitBy') as SplitBy) || 'km');
  const [sel, setSel] = useState<number | null>(null);
  const [msg, setMsg] = useState('');

  const values = useMemo(() => samples.map((s) => {
    switch (by) {
      case 'hr': return s.heartRate;
      case 'pace': return s.speed > 0.3 ? s.speed : undefined; // faster = warmer colour
      case 'alt': return s.altitude;
      case 'cad': return s.cadence;
      case 'power': return s.power;
      default: return undefined;
    }
  }), [samples, by]);
  const stages = useMemo(() => splits(samples, splitBy), [samples, splitBy]);
  const labels = useMemo(() => stages.filter((s) => !s.partial).map((s) => ({ i: s.to, text: String(splitBy === 'half' ? s.n / 2 : s.n) })), [stages, splitBy]);
  const fastest = useMemo(() => { const full = stages.filter((s) => !s.partial && s.distanceM > 0); return full.length > 1 ? full.reduce((a, b) => (b.paceSPerKm < a.paceSPerKm ? b : a)).n : null; }, [stages]);

  const options: [ColourBy, string, boolean][] = [
    ['hr', '❤️ Heart rate', hasHr], ['pace', ride ? '⚡ Speed' : '⚡ Pace', true], ['alt', '⛰️ Height', true],
    ['cad', '🦶 Cadence', samples.some((s) => s.cadence)], ['power', '🔋 Power', samples.some((s) => s.power)], ['plain', 'Plain', true],
  ];

  const fillHr = async () => {
    setMsg('Getting heart rate from your Garmin…');
    try {
      const days = new Set([samples[0].time.toDateString(), samples[samples.length - 1].time.toDateString()]);
      const series = (await Promise.all([...days].map((d) => garminDayHr(new Date(d))))).flat();
      const copy = samples.map((s) => ({ ...s }));
      const n = fillHeartRate(copy, series);
      if (!n) { setMsg("Garmin has no heart rate for that time (was the watch on?). Try again later if it hasn't synced yet."); return; }
      const upd = summariseOutdoor(w.outdoor ?? (ride ? 'ride' : 'run'), copy, { name: w.name, kcal: w.kcal, movingS: w.durationS, climbM: w.climbM, descentM: w.descentM, source: w.source ?? 'phone' });
      if (!upd) return;
      updateWorkout(upd);
      onSamples?.(copy, { ...w, avgHr: upd.avgHr, maxHr: upd.maxHr });
      setBy('hr');
      setMsg(`Filled in heart rate from your Garmin's readings (every couple of minutes) for ${Math.round((n / copy.length) * 100)}% of the session.`);
    } catch (e) { setMsg((e as Error).message); }
  };

  const unit = splitBy === 'steps' ? 'Stage' : splitBy === 'mile' ? 'Mile' : 'Km';
  return (
    <div className="outdoor-detail">
      <div className="adjust">
        <span className="muted">Colour the route by</span>
        {options.filter((o) => o[2]).map(([id, label]) => <button key={id} className={by === id ? '' : 'secondary'} onClick={() => setBy(id)}>{label}</button>)}
      </div>
      <RouteMap points={samples} values={by === 'plain' ? undefined : values} marker={hover} highlight={sel !== null && stages[sel] ? [stages[sel].from, stages[sel].to] : null} labels={labels} />
      {by !== 'plain' && <div className="heat-legend"><span>{by === 'pace' ? 'slower' : 'lower'}</span><i /><span>{by === 'pace' ? 'faster' : 'higher'}</span></div>}
      {!hasHr && <p className="muted">No heart rate in this recording. <button className="secondary" onClick={fillHr}>Fill in from my Garmin watch</button></p>}
      {msg && <p className="muted">{msg}</p>}

      <div className="adjust">
        <strong>Stages</strong>
        <select value={splitBy} onChange={(e) => { const v = e.target.value as SplitBy; localStorage.setItem('outdoor.splitBy', v); setSplitBy(v); setSel(null); }}>
          {(Object.keys(SPLIT_LABEL) as SplitBy[]).filter((k) => k !== 'steps' || samples.some((s) => s.steps !== undefined)).map((k) => <option key={k} value={k}>{SPLIT_LABEL[k]}</option>)}
        </select>
        {sel !== null && <button className="secondary" onClick={() => setSel(null)}>Show whole route</button>}
      </div>
      <div className="table-scroll">
        <table className="hist-table splits-table">
          <thead><tr><th>{unit}</th><th>Time</th><th>{ride ? 'Speed' : 'Pace'}</th>{splitBy === 'steps' && <th>Distance</th>}<th>Avg / max HR</th>{!ride && <th>Steps</th>}<th>Cadence</th>{samples.some((s) => s.power) && <th>Power</th>}<th>Up / down</th></tr></thead>
          <tbody>
            {stages.map((s, i) => (
              <tr key={i} className={sel === i ? 'sel' : ''} onClick={() => setSel(sel === i ? null : i)}>
                <td>{s.label}{fastest === s.n && ' ⭐'}</td>
                <td>{fmtDur(s.durationS)}</td>
                <td>{ride ? `${s.speedKmh.toFixed(1)} km/h` : `${fmtPace(s.paceSPerKm)} /km`}<PaceBar s={s.paceSPerKm} all={stages.map((x) => x.paceSPerKm)} /></td>
                {splitBy === 'steps' && <td>{(s.distanceM / 1000).toFixed(2)} km</td>}
                <td>{s.avgHr ? `${s.avgHr} / ${s.maxHr}` : '–'}</td>
                {!ride && <td>{s.steps !== undefined ? s.steps.toLocaleString() : '–'}</td>}
                <td>{s.cadence ?? '–'}</td>
                {samples.some((x) => x.power) && <td>{s.power ? `${s.power} W` : '–'}</td>}
                <td>+{s.climbM} / −{s.descentM} m</td>
              </tr>
            ))}
            {!stages.length && <tr><td colSpan={9} className="muted">Too short for stages yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PaceBar({ s, all }: { s: number; all: number[] }) {
  const v = all.filter((x) => x > 0 && isFinite(x));
  if (v.length < 2 || !(s > 0)) return null;
  const lo = Math.min(...v), hi = Math.max(...v);
  const f = hi > lo ? 1 - (s - lo) / (hi - lo) : 1; // faster = longer bar
  return <span className="pace-bar" style={{ width: `${20 + f * 60}px` }} />;
}
