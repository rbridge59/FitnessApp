// A small animated figure showing the movement: two key poses, eased back and forth.
// Points are in a 100 × 100 box, figure facing right (side view) or facing you (front view).
import { useEffect, useRef, useState } from 'react';
import type { Pattern } from './exercises';

type Pt = [number, number];
/** Head, shoulder, elbow, hand, hip, knee, ankle; optional second arm/leg (front view, lunges). */
interface Pose { H: Pt; S: Pt; E: Pt; W: Pt; P: Pt; K: Pt; A: Pt; E2?: Pt; W2?: Pt; K2?: Pt; A2?: Pt }
interface Demo { a: Pose; b: Pose; props?: ('bench' | 'db' | 'db2' | 'mat' | 'step')[]; holdMs?: number; bench?: [number, number, number] }

const STAND: Pose = { H: [50, 12], S: [50, 24], E: [50, 38], W: [50, 51], P: [50, 52], K: [50, 72], A: [50, 91] };
const FRONT: Pose = { H: [50, 12], S: [50, 24], E: [42, 37], W: [40, 50], E2: [58, 37], W2: [60, 50], P: [50, 52], K: [46, 72], A: [45, 91], K2: [54, 72], A2: [55, 91] };
const PUSH_TOP: Pose = { H: [81, 61], S: [72, 66], E: [72, 78], W: [72, 90], P: [46, 76], K: [27, 82], A: [8, 88] };

export const DEMOS: Record<Pattern, Demo> = {
  squat: { a: { ...STAND, E: [54, 34], W: [57, 27] }, b: { H: [57, 38], S: [52, 47], E: [58, 56], W: [61, 49], P: [33, 67], K: [56, 70], A: [50, 91] }, props: ['db'] },
  hinge: { a: STAND, b: { H: [76, 35], S: [67, 39], E: [67, 52], W: [67, 64], P: [43, 52], K: [47, 72], A: [50, 91] }, props: ['db'] },
  lunge: { a: { ...STAND, K2: [50, 72], A2: [50, 91] }, b: { H: [48, 27], S: [48, 38], E: [48, 52], W: [48, 64], P: [48, 66], K: [65, 71], A: [63, 91], K2: [40, 87], A2: [24, 91] } },
  stepup: { a: { ...STAND, P: [44, 52], H: [46, 12], S: [45, 24], E: [45, 38], W: [45, 51], K: [62, 62], A: [62, 79], K2: [44, 72], A2: [44, 91] }, b: { H: [62, 2], S: [62, 13], E: [62, 27], W: [62, 40], P: [62, 41], K: [62, 60], A: [62, 79], K2: [56, 62], A2: [50, 76] }, props: ['step'] },
  pushup: { a: PUSH_TOP, b: { H: [81, 77], S: [72, 82], E: [61, 84], W: [72, 90], P: [46, 85], K: [27, 87], A: [8, 89] } },
  bench: { a: { H: [72, 64], S: [62, 69], E: [62, 56], W: [62, 44], P: [36, 69], K: [18, 66], A: [14, 91] }, b: { H: [72, 64], S: [62, 69], E: [54, 72], W: [60, 60], P: [36, 69], K: [18, 66], A: [14, 91] }, props: ['bench', 'db'], bench: [20, 74, 58] },
  press: { a: { ...STAND, E: [57, 33], W: [55, 23] }, b: { ...STAND, E: [53, 11], W: [52, -1] }, props: ['db'] },
  row: { a: { H: [76, 38], S: [66, 42], E: [66, 54], W: [66, 66], P: [40, 52], K: [44, 72], A: [44, 91], E2: [80, 54], W2: [82, 66] }, b: { H: [76, 38], S: [66, 42], E: [56, 36], W: [61, 48], P: [40, 52], K: [44, 72], A: [44, 91], E2: [80, 54], W2: [82, 66] }, props: ['bench', 'db'], bench: [70, 66, 26] },
  curl: { a: STAND, b: { ...STAND, W: [58, 29] }, props: ['db'] },
  raise: { a: FRONT, b: { ...FRONT, E: [38, 25], W: [27, 24], E2: [62, 25], W2: [73, 24] }, props: ['db', 'db2'] },
  shrug: { a: FRONT, b: { ...FRONT, H: [50, 10], S: [50, 20], E: [42, 33], W: [40, 46], E2: [58, 33], W2: [60, 46] }, props: ['db', 'db2'] },
  jacks: { a: { ...FRONT, E: [45, 38], W: [44, 51], E2: [55, 38], W2: [56, 51], K: [48, 72], A: [48, 91], K2: [52, 72], A2: [52, 91] }, b: { ...FRONT, E: [40, 14], W: [34, 2], E2: [60, 14], W2: [66, 2], K: [42, 72], A: [34, 91], K2: [58, 72], A2: [66, 91] } },
  plank: { a: { H: [81, 71], S: [71, 76], E: [71, 90], W: [83, 90], P: [45, 80], K: [26, 84], A: [7, 88] }, b: { H: [81, 70], S: [71, 75], E: [71, 90], W: [83, 90], P: [45, 78], K: [26, 83], A: [7, 88] }, props: ['mat'], holdMs: 2600 },
  bridge: { a: { H: [86, 85], S: [76, 86], E: [66, 88], W: [56, 89], P: [52, 86], K: [38, 70], A: [30, 91] }, b: { H: [86, 85], S: [76, 84], E: [66, 88], W: [56, 89], P: [53, 69], K: [37, 66], A: [30, 91] }, props: ['mat'] },
  deadbug: { a: { H: [82, 85], S: [72, 86], E: [72, 74], W: [72, 62], P: [48, 86], K: [48, 68], A: [32, 68] }, b: { H: [82, 85], S: [72, 86], E: [82, 76], W: [92, 70], P: [48, 86], K: [32, 80], A: [16, 82] }, props: ['mat'] },
  dip: { a: { H: [52, 26], S: [52, 37], E: [42, 46], W: [38, 56], P: [52, 62], K: [72, 64], A: [86, 91] }, b: { H: [52, 38], S: [52, 49], E: [38, 48], W: [38, 56], P: [52, 74], K: [72, 72], A: [86, 91] }, props: ['bench'], bench: [14, 56, 26] },
  calf: { a: STAND, b: { H: [50, 6], S: [50, 18], E: [50, 32], W: [50, 45], P: [50, 46], K: [50, 66], A: [50, 85] } },
};

const ease = (t: number) => 0.5 - Math.cos(Math.PI * t) / 2;
const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function lerp(a: Pose, b: Pose, t: number): Pose {
  const out = {} as Pose;
  for (const k of Object.keys(a) as (keyof Pose)[]) out[k] = mix(a[k]!, (b[k] ?? a[k])!, t);
  return out;
}

export function ExerciseDemo({ pattern, size = 180, paused = false }: { pattern: Pattern; size?: number; paused?: boolean }) {
  const demo = DEMOS[pattern];
  const [t, setT] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    if (paused || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setT(0.5); return; }
    const period = demo.holdMs ?? 2400, start = performance.now();
    const tick = (now: number) => { const x = ((now - start) % period) / period; setT(ease(x < 0.5 ? x * 2 : 2 - x * 2)); raf.current = requestAnimationFrame(tick); };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [demo, paused]);
  const p = lerp(demo.a, demo.b, t);
  const line = (pts: (Pt | undefined)[]) => pts.filter(Boolean).map((q) => q!.join(',')).join(' ');
  const has = (x: string) => demo.props?.includes(x as never);
  const db = (q: Pt, key: string) => <g key={key} transform={`translate(${q[0]},${q[1]})`}><rect x={-5} y={-1.6} width={10} height={3.2} rx={1} className="xd-db" /><rect x={-6} y={-3} width={2.6} height={6} rx={0.8} className="xd-db" /><rect x={3.4} y={-3} width={2.6} height={6} rx={0.8} className="xd-db" /></g>;
  return (
    <svg className="xd" viewBox="0 -6 100 100" width={size} height={size} role="img" aria-label={`Animated demo: ${pattern}`}>
      <line x1={0} y1={92} x2={100} y2={92} className="xd-floor" />
      {has('mat') && <rect x={4} y={90} width={92} height={2.5} rx={1} className="xd-prop" />}
      {has('bench') && demo.bench && <g className="xd-prop"><rect x={demo.bench[0]} y={demo.bench[1]} width={demo.bench[2]} height={4} rx={1.5} /><rect x={demo.bench[0] + 4} y={demo.bench[1] + 4} width={3} height={92 - demo.bench[1] - 4} /><rect x={demo.bench[0] + demo.bench[2] - 7} y={demo.bench[1] + 4} width={3} height={92 - demo.bench[1] - 4} /></g>}
      {has('step') && <rect x={52} y={79.5} width={24} height={12.5} rx={1.5} className="xd-prop" />}
      {p.K2 && <polyline points={line([p.P, p.K2, p.A2])} className="xd-limb xd-back" />}
      {p.E2 && <polyline points={line([p.S, p.E2, p.W2])} className="xd-limb xd-back" />}
      <polyline points={line([p.P, p.K, p.A])} className="xd-limb" />
      <polyline points={line([p.S, p.P])} className="xd-limb xd-torso" />
      <polyline points={line([p.S, p.E, p.W])} className="xd-limb" />
      <circle cx={p.H[0]} cy={p.H[1]} r={5.5} className="xd-head" />
      {has('db') && db(p.W, 'w')}
      {has('db2') && p.W2 && db(p.W2, 'w2')}
    </svg>
  );
}
