// Front and back body map, coloured by sets this week, recovery, or what's gone untrained.
import { useEffect, useMemo, useState } from 'react';
import type { Muscle } from '../library/exercises';
import { loadDb, type DbExercise } from '../library/bigdb';
import type { SessionLog } from './programme';
import { muscleStates, muscleSummary, type MuscleState } from './muscles';

type Mode = 'volume' | 'recovery' | 'untrained';
type Shape = { m: Muscle; d: string } | { m: Muscle; e: [number, number, number, number] };

// Ellipses are [cx, cy, rx, ry]. Front figure centred on x=50, back figure on x=150.
const FRONT: Shape[] = [
  { m: 'Shoulders', e: [33, 35, 7, 6] }, { m: 'Shoulders', e: [67, 35, 7, 6] },
  { m: 'Chest', e: [43, 42, 7.5, 6] }, { m: 'Chest', e: [57, 42, 7.5, 6] },
  { m: 'Biceps', e: [29, 52, 4, 8] }, { m: 'Biceps', e: [71, 52, 4, 8] },
  { m: 'Forearms', e: [26, 70, 3.5, 9] }, { m: 'Forearms', e: [74, 70, 3.5, 9] },
  { m: 'Core', d: 'M42 50 h16 a2 2 0 0 1 2 2 v22 a6 6 0 0 1 -6 6 h-8 a6 6 0 0 1 -6 -6 v-22 a2 2 0 0 1 2 -2z' },
  { m: 'Quads', e: [42.5, 101, 6.2, 16] }, { m: 'Quads', e: [57.5, 101, 6.2, 16] },
  { m: 'Adductors', e: [47.5, 94, 2.2, 9] }, { m: 'Adductors', e: [52.5, 94, 2.2, 9] },
  { m: 'Calves', e: [42, 133, 4, 11] }, { m: 'Calves', e: [58, 133, 4, 11] },
];
const BACK: Shape[] = [
  { m: 'Traps', d: 'M150 22 l13 11 l-7 6 h-12 l-7 -6z' },
  { m: 'Shoulders', e: [133, 36, 7, 6] }, { m: 'Shoulders', e: [167, 36, 7, 6] },
  { m: 'Back', e: [142, 50, 8, 12] }, { m: 'Back', e: [158, 50, 8, 12] },
  { m: 'Lower back', d: 'M144 63 h12 v12 a3 3 0 0 1 -3 3 h-6 a3 3 0 0 1 -3 -3z' },
  { m: 'Triceps', e: [129, 52, 4, 8] }, { m: 'Triceps', e: [171, 52, 4, 8] },
  { m: 'Forearms', e: [126, 70, 3.5, 9] }, { m: 'Forearms', e: [174, 70, 3.5, 9] },
  { m: 'Glutes', e: [144, 86, 7, 7] }, { m: 'Glutes', e: [156, 86, 7, 7] },
  { m: 'Hamstrings', e: [143.5, 105, 5.5, 13] }, { m: 'Hamstrings', e: [156.5, 105, 5.5, 13] },
  { m: 'Calves', e: [143, 132, 4.8, 10] }, { m: 'Calves', e: [157, 132, 4.8, 10] },
];

function Silhouette({ x }: { x: number }) {
  return (
    <g className="mm-body" transform={`translate(${x - 50},0)`}>
      <circle cx={50} cy={14} r={8} />
      <rect x={46} y={21} width={8} height={7} rx={2} />
      <rect x={35} y={28} width={30} height={58} rx={11} />
      <rect x={22} y={30} width={10} height={50} rx={5} transform="rotate(8 27 30)" />
      <rect x={68} y={30} width={10} height={50} rx={5} transform="rotate(-8 73 30)" />
      <rect x={36} y={82} width={13} height={66} rx={6} />
      <rect x={51} y={82} width={13} height={66} rx={6} />
    </g>
  );
}

function colour(s: MuscleState | undefined, mode: Mode): string {
  if (!s) return 'transparent';
  if (mode === 'volume') { const t = Math.min(1, s.sets7d / 20); return s.sets7d ? `hsl(205 90% ${72 - t * 32}% / ${0.35 + t * 0.65})` : 'rgba(255,255,255,0.06)'; }
  if (mode === 'recovery') return s.recovery >= 1 ? 'hsl(140 55% 45% / 0.55)' : `hsl(${Math.round(s.recovery * 120)} 80% 52% / 0.9)`;
  return s.hoursSince == null || s.hoursSince > 240 ? 'hsl(30 95% 55% / 0.9)' : 'rgba(255,255,255,0.06)';
}

export function MuscleMap({ logs }: { logs: SessionLog[] }) {
  const [db, setDb] = useState<DbExercise[] | null>(null);
  const [mode, setMode] = useState<Mode>('volume');
  const [sel, setSel] = useState<Muscle | null>(null);
  useEffect(() => { loadDb().then(setDb, () => setDb([])); }, []);
  const states = useMemo(() => muscleStates(logs, db), [logs, db]);
  const by = new Map(states.map((s) => [s.muscle, s]));
  const pick = sel ? by.get(sel) : undefined;
  const shape = (s: Shape, i: number) => {
    const p = { fill: colour(by.get(s.m), mode), className: `mm-part ${sel === s.m ? 'sel' : ''}`, onClick: () => setSel(sel === s.m ? null : s.m) };
    return 'e' in s ? <ellipse key={i} {...p} cx={s.e[0]} cy={s.e[1]} rx={s.e[2]} ry={s.e[3]}><title>{s.m}</title></ellipse> : <path key={i} {...p} d={s.d}><title>{s.m}</title></path>;
  };
  return (
    <div className="muscle-map">
      <div className="seg">
        {(['volume', 'recovery', 'untrained'] as Mode[]).map((m) => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m === 'volume' ? 'This week' : m === 'recovery' ? 'Recovering' : 'Untrained'}</button>)}
      </div>
      <svg viewBox="0 0 200 152" role="img" aria-label="Muscle map, front and back">
        <Silhouette x={50} /><Silhouette x={150} />
        {FRONT.map(shape)}{BACK.map((s, i) => shape(s, i + 100))}
        <text x={50} y={151} className="mm-label">Front</text><text x={150} y={151} className="mm-label">Back</text>
      </svg>
      <p className="small">{pick ? <><b>{pick.muscle}</b>: {pick.sets7d} sets in 7 days · {pick.hoursSince == null ? 'not trained yet' : `last trained ${pick.hoursSince < 48 ? `${Math.round(pick.hoursSince)} h` : `${Math.round(pick.hoursSince / 24)} days`} ago`}{pick.recovery < 1 ? ` · about ${Math.round(72 - (pick.hoursSince ?? 0))} h until fresh` : ''}</> : muscleSummary(states, mode)}</p>
      <p className="muted small">Tap a muscle for details. Main muscles count a full set, helpers half a set.</p>
    </div>
  );
}
