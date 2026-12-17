// Bring in walks, runs and rides recorded on a watch: straight from Garmin Connect, or from a .FIT / .GPX file.
import { useEffect, useState } from 'react';
import type { WorkoutSummary } from '../activity';
import { perSecond, readActivityFile, readFit } from './importFile';
import { garminActivities, garminActivityFit, summariseOutdoor, type GarminActivity } from './save';
import { outdoorKcalPerMin, sportIcon, type OutdoorSport } from './track';
import { localWeightKg } from '../sim/calories';

const near = (a: string, list: WorkoutSummary[]) => list.some((w) => Math.abs(new Date(w.start).getTime() - new Date(a).getTime()) < 90_000);
const sportOfType = (t: string): OutdoorSport | null => (/cycl|bik|ride/i.test(t) ? 'ride' : /walk|hik/i.test(t) ? 'walk' : /run/i.test(t) ? 'run' : null);

/** Estimate calories when the file didn't carry them. */
function estimateKcal(sport: OutdoorSport, s: { time: Date; speed: number; altitude: number; distance: number }[]) {
  const kg = localWeightKg();
  let k = 0;
  for (let i = 1; i < s.length; i++) {
    const dt = (s[i].time.getTime() - s[i - 1].time.getTime()) / 1000;
    if (dt <= 0 || dt > 30) continue;
    const dd = s[i].distance - s[i - 1].distance;
    const grade = dd > 0.5 ? ((s[i].altitude - s[i - 1].altitude) / dd) * 100 : 0;
    k += (outdoorKcalPerMin(sport, s[i].speed, Math.max(-10, Math.min(15, grade)), kg) * dt) / 60;
  }
  return k;
}

export function ImportPanel({ have, onAdded }: { have: WorkoutSummary[]; onAdded: (w: WorkoutSummary) => void }) {
  const [list, setList] = useState<GarminActivity[] | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  useEffect(() => {
    setList(null);
    garminActivities(page * 30).then((a) => setList(a.filter((x) => sportOfType(x.type))), (e) => { setList([]); setMsg((e as Error).message); });
  }, [page]);

  const fromGarmin = async (a: GarminActivity) => {
    setBusy(a.id); setMsg('');
    try {
      const r = await readFit(await garminActivityFit(a.id));
      const sport = sportOfType(a.type) ?? r.sport;
      const samples = perSecond(r.samples);
      const w = summariseOutdoor(sport, samples, { name: a.name, kcal: r.kcal ?? estimateKcal(sport, samples), source: 'garmin' });
      if (!w) throw new Error('That activity is too short to import');
      onAdded(w);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  };

  const fromFile = async (f: File | undefined) => {
    if (!f) return;
    setMsg('Reading the file…');
    try {
      const r = await readActivityFile(f);
      const samples = perSecond(r.samples);
      const w = summariseOutdoor(r.sport, samples, { name: r.name, kcal: r.kcal ?? estimateKcal(r.sport, samples), source: 'file' });
      if (!w) throw new Error('That recording is too short to import');
      setMsg(''); onAdded(w);
    } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <div className="card import-panel">
      <h3>Import a walk, run or ride</h3>
      <p className="muted">Recorded it on your Garmin? Import it with everything the watch measured (heart rate, cadence, steps, height, GPS) and see it on the map stage by stage.</p>
      <label className="secondary file-btn">📄 Choose a .FIT or .GPX file<input type="file" accept=".fit,.gpx,application/gpx+xml,application/vnd.ant.fit" hidden onChange={(e) => fromFile(e.target.files?.[0])} /></label>
      {msg && <p className="warn-text">{msg}</p>}
      <h4>From Garmin Connect</h4>
      {list === null ? <p className="muted">Loading your Garmin activities…</p> : !list.length ? <p className="muted">No outdoor walks, runs or rides found{msg ? '' : ' on this page'}.</p> : (
        <table className="hist-table">
          <tbody>
            {list.map((a) => {
              const done = a.start ? near(a.start, have) : false;
              return (
                <tr key={a.id}>
                  <td>{sportIcon(sportOfType(a.type) ?? undefined)}</td>
                  <td>{a.name}</td>
                  <td>{a.start ? new Date(a.start).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</td>
                  <td>{(a.distanceM / 1000).toFixed(2)} km</td>
                  <td>{a.avgHr ? `${Math.round(a.avgHr)} bpm` : ''}</td>
                  <td>{done ? <span className="muted">In history</span> : <button disabled={busy !== null} onClick={() => fromGarmin(a)}>{busy === a.id ? 'Importing…' : 'Import'}</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="adjust">
        {page > 0 && <button className="secondary" onClick={() => setPage(page - 1)}>← Newer</button>}
        {list !== null && <button className="secondary" onClick={() => setPage(page + 1)}>Older →</button>}
      </div>
    </div>
  );
}
