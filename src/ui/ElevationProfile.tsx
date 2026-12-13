import { useMemo } from 'react';
import type { Route } from '../sim/route';

/** Elevation profile of the whole route with the rider's position marked. */
export function ElevationProfile({ route, distance, marks = [] }: { route: Route; distance: number; marks?: { d: number; cls: string; label?: string }[] }) {
  const W = 1000, H = 160;
  const { path, minE, maxE } = useMemo(() => {
    const eles = route.points.map((p) => p.ele);
    const minE = Math.min(...eles), maxE = Math.max(...eles, minE + 10);
    const step = Math.max(1, Math.floor(route.points.length / 500));
    const pts = route.points.filter((_, i) => i % step === 0);
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${((p.d / route.lengthM) * W).toFixed(1)},${(H - 10 - ((p.ele - minE) / (maxE - minE)) * (H - 30)).toFixed(1)}`).join(' ');
    return { path: `${path} L${W},${H} L0,${H} Z`, minE, maxE };
  }, [route]);
  const x = (Math.min(distance, route.lengthM) / route.lengthM) * W;
  return (
    <svg className="profile" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Route elevation profile">
      <path d={path} className="profile-fill" />
      {marks.map((m, i) => { const mx = (Math.min(Math.max(0, m.d), route.lengthM) / route.lengthM) * W; return <line key={i} x1={mx} x2={mx} y1={0} y2={H} className={`profile-other ${m.cls}`}><title>{m.label}</title></line>; })}
      <line x1={x} x2={x} y1={0} y2={H} className="profile-marker" />
      <text x={6} y={14} className="profile-label">{Math.round(maxE)} m</text>
      <text x={6} y={H - 4} className="profile-label">{Math.round(minE)} m</text>
    </svg>
  );
}
