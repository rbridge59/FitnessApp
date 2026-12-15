import { findPlanned } from '../plan/weekPlan';
import { STAMINA_BIKE } from '../sim/stamina';
import { useEffect, useMemo, useState } from 'react';
import { BIKE_WORKOUTS, workoutLength, zoneFor, type BikeWorkout, type TargetNow } from '../sim/bikeWorkouts';
import { computeBadges } from '../sim/badges';
import { fetchWorkouts, type WorkoutSummary } from '../activity';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Bar chart of a workout's intervals with the current position marked. */
export function WorkoutChart({ w, t }: { w: BikeWorkout; t: number }) {
  const total = workoutLength(w);
  if (!total) return null;
  const W = 1000, H = 70;
  let x = 0;
  return (
    <svg className="wo-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Workout intervals">
      {w.intervals.map((iv, i) => {
        const wpx = (iv.seconds / total) * W;
        const h1 = Math.min(1, iv.pct / 180) * H, h2 = Math.min(1, (iv.pctEnd ?? iv.pct) / 180) * H;
        const el = <polygon key={i} className={`z${zoneFor((iv.pct + (iv.pctEnd ?? iv.pct)) / 2).n}`} points={`${x + 1},${H} ${x + 1},${H - h1} ${x + wpx - 1},${H - h2} ${x + wpx - 1},${H}`} />;
        x += wpx;
        return el;
      })}
      <line x1={(Math.min(t, total) / total) * W} x2={(Math.min(t, total) / total) * W} y1={0} y2={H} className="profile-marker" />
    </svg>
  );
}

/** Big in-ride numbers for the current interval. */
export function WorkoutHud({ w, target, power, erg, t, ftp }: { w: BikeWorkout; target: TargetNow; power: number; erg: boolean; t: number; ftp: number }) {
  const z = zoneFor((target.watts / ftp) * 100);
  const off = power - target.watts;
  const cls = Math.abs(off) <= Math.max(10, target.watts * 0.05) ? 'on' : off < 0 ? 'low' : 'high';
  return (
    <section className="wo-hud">
      <div className="wo-now">
        <span className="label">{target.interval.label} · Z{z.n} {z.name}</span>
        <span className={`wo-target ${cls}`}>{target.watts}<small> W target</small></span>
        <span className="muted">{erg ? 'ERG: the trainer holds this power for you.' : 'Match the target with your gears.'}</span>
      </div>
      <div className="wo-time"><span className="label">Interval left</span><span className="value">{mmss(target.remaining)}</span></div>
      <div className="wo-time"><span className="label">Next</span><span className="value small">{target.next ? `${target.next.label} ${w.ramp ? `${target.watts + 20} W` : `${Math.round((ftp * target.next.pct) / 100)} W`}` : 'Finish'}</span></div>
      {!w.ramp && <WorkoutChart w={w} t={t} />}
    </section>
  );
}

export function WorkoutPicker({ value, onChange, erg, setErg, ftp, setFtp, disabled }: { value: string; onChange: (id: string) => void; erg: boolean; setErg: (v: boolean) => void; ftp: number; setFtp: (n: number) => void; disabled: boolean }) {
  const w = BIKE_WORKOUTS.find((x) => x.id === value) ?? STAMINA_BIKE.find((x) => x.id === value);
  return (
    <section className="panel wo-pick">
      <label>Workout
        <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="">Free ride (follow the route's hills)</option>
          {BIKE_WORKOUTS.map((x) => <option key={x.id} value={x.id}>{x.name}{x.ramp ? '' : ` · ${Math.round(workoutLength(x) / 60)} min`}</option>)}
          {value.startsWith('wk-') && findPlanned(value)?.bike && <option value={value}>My week: {findPlanned(value)!.title}</option>}
          <optgroup label="Stamina 10 plan">{STAMINA_BIKE.map((x) => <option key={x.id} value={x.id}>{x.name.replace('Stamina · ', '')}</option>)}</optgroup>
        </select>
        {w && <small>{w.description}</small>}
      </label>
      <label>Your FTP (watts)
        <input type="number" min={50} max={600} value={ftp} disabled={disabled} onChange={(e) => setFtp(+e.target.value || 200)} />
        <small>Workout targets are a % of this. Do the ramp test to measure it.</small>
      </label>
      {w && <label className="check"><input type="checkbox" checked={erg} disabled={disabled} onChange={(e) => setErg(e.target.checked)} /> ERG mode (trainer sets the power; hills and gears are ignored)</label>}
      {w && <p className="muted small">During a workout the route repeats as laps, so you can ride for as long as the workout lasts.</p>}
    </section>
  );
}

export interface Racer { id: string; name: string; distance: number; cls: string }

/** Who is ahead and behind: you, your ghost and the pace partners. */
export function RaceBoard({ me, racers, ghostGap }: { me: number; racers: Racer[]; ghostGap: number | null }) {
  const all = [...racers, { id: 'me', name: 'You', distance: me, cls: 'me' }].sort((a, b) => b.distance - a.distance);
  return (
    <section className="race">
      {ghostGap !== null && <div className={`ghost-gap ${ghostGap >= 0 ? 'ahead' : 'behind'}`}>{ghostGap >= 0 ? 'Ahead of' : 'Behind'} your best by {Math.abs(Math.round(ghostGap))} s</div>}
      <ol>
        {all.map((r) => (
          <li key={r.id} className={r.cls}><span className="dot" />{r.name}<span className="gap">{r.id === 'me' ? '' : `${r.distance >= me ? '+' : '−'}${Math.abs(Math.round(r.distance - me))} m`}</span></li>
        ))}
      </ol>
    </section>
  );
}

export const PACE_PARTNERS = [
  { id: 'p20', wkg: 2.0, name: 'Steady Sam' },
  { id: 'p25', wkg: 2.5, name: 'Cruising Kit' },
  { id: 'p30', wkg: 3.0, name: 'Tempo Tess' },
  { id: 'p35', wkg: 3.5, name: 'Rapid Ray' },
  { id: 'p40', wkg: 4.0, name: 'Flying Flo' },
];

export function PartnersPicker({ on, setOn, riderKg, hasGhost, ghostOn, setGhostOn, ghostTime, disabled }: { on: string[]; setOn: (ids: string[]) => void; riderKg: number; hasGhost: boolean; ghostOn: boolean; setGhostOn: (v: boolean) => void; ghostTime?: number; disabled: boolean }) {
  return (
    <section className="panel partners">
      <strong>Ride with</strong>
      <label className="check"><input type="checkbox" checked={ghostOn && hasGhost} disabled={!hasGhost || disabled} onChange={(e) => setGhostOn(e.target.checked)} /> Your ghost {hasGhost ? `(best ${mmss(ghostTime ?? 0)})` : '(finish this route once to set one)'}</label>
      {PACE_PARTNERS.map((p) => (
        <label key={p.id} className="check"><input type="checkbox" checked={on.includes(p.id)} disabled={disabled} onChange={(e) => setOn(e.target.checked ? [...on, p.id] : on.filter((x) => x !== p.id))} /> {p.name}, {p.wkg.toFixed(1)} W/kg ({Math.round(p.wkg * riderKg)} W for you)</label>
      ))}
    </section>
  );
}

export function BadgesPanel({ refresh, ftpHistory }: { refresh: number; ftpHistory: number[] }) {
  const [ws, setWs] = useState<WorkoutSummary[] | null>(null);
  useEffect(() => { fetchWorkouts().then((r) => setWs(r?.workouts ?? []), () => setWs([])); }, [refresh]);
  const r = useMemo(() => computeBadges(ws ?? [], ftpHistory), [ws, ftpHistory]);
  if (!ws) return null;
  const prevXp = r.levelStartXp;
  const pct = Math.max(0, Math.min(100, ((r.xp - prevXp) / Math.max(1, r.nextLevelXp - prevXp)) * 100));
  return (
    <section className="panel badges">
      <div className="lvl"><strong>Level {r.level}</strong><span className="muted">{r.xp} XP · {r.nextLevelXp - r.xp} to level {r.level + 1}</span></div>
      <div className="bar"><i style={{ width: `${pct}%` }} /></div>
      <ul>
        {r.badges.map((b) => <li key={b.id} className={b.earned ? 'earned' : ''} title={b.text}><span className="medal">{b.earned ? '★' : '☆'}</span><b>{b.name}</b><small>{b.earned ? b.text : b.progress ?? b.text}</small></li>)}
      </ul>
    </section>
  );
}
