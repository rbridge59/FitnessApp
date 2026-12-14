import { useState } from 'react';

const fmtDate = (t: number, withTime: boolean) => new Date(t).toLocaleString('en-GB', withTime ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });

/** Single-series line chart with a crosshair tooltip. */
export function LineChart({ points, unit, height = 260, colour = '#4c8dff', format = (v: number) => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString() : String(Math.round(v * 10) / 10)) }: { points: [number, number][]; unit: string; height?: number; colour?: string; format?: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 800, H = height, padL = 52, padR = 14, padT = 14, padB = 28;
  if (points.length < 2) return <p className="muted">Not enough readings in this period yet.</p>;
  const t0 = points[0][0], t1 = points[points.length - 1][0];
  let lo = Math.min(...points.map((p) => p[1])), hi = Math.max(...points.map((p) => p[1]));
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
  const x = (t: number) => padL + ((t - t0) / Math.max(1, t1 - t0)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
  const ticks = Array.from({ length: 4 }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / 4);
  const spanDays = (t1 - t0) / 86400_000;
  const xt = Array.from({ length: 5 }, (_, i) => t0 + ((t1 - t0) * i) / 4);
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
    let best = 0, bd = Infinity; points.forEach((p, i) => { const dd = Math.abs(x(p[0]) - px); if (dd < bd) { bd = dd; best = i; } });
    setHover(best);
  };
  const h = hover !== null ? points[hover] : null;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label={`Line chart of ${points.length} readings`}>
        {ticks.map((v) => <g key={v}><line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="#262a35" /><text x={padL - 8} y={y(v) + 4} textAnchor="end" fontSize={12} fill="#8b93a3">{format(v)}</text></g>)}
        {xt.map((t, i) => <text key={t} x={x(t)} y={H - 8} textAnchor={i === 0 ? 'start' : i === xt.length - 1 ? 'end' : 'middle'} fontSize={12} fill="#8b93a3">{fmtDate(t, spanDays < 2)}</text>)}
        <path d={d} fill="none" stroke={colour} strokeWidth={2} strokeLinejoin="round" />
        {points.length <= 60 && points.map((p, i) => <circle key={i} cx={x(p[0])} cy={y(p[1])} r={3} fill={colour} />)}
        {h && <g><line x1={x(h[0])} x2={x(h[0])} y1={padT} y2={H - padB} stroke="#8b93a3" strokeDasharray="3 3" /><circle cx={x(h[0])} cy={y(h[1])} r={5} fill={colour} stroke="#181b22" strokeWidth={2} /></g>}
      </svg>
      {h && <div className="chart-tip" style={{ left: `${(x(h[0]) / W) * 100}%` }}><b>{format(h[1])} {unit}</b><br />{fmtDate(h[0], true)}</div>}
    </div>
  );
}

export function Sparkline({ points }: { points: [number, number][] }) {
  if (points.length < 2) return null;
  const W = 120, H = 30, lo = Math.min(...points.map((p) => p[1])), hi = Math.max(...points.map((p) => p[1])) || 1;
  const t0 = points[0][0], t1 = points[points.length - 1][0];
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${(((p[0] - t0) / Math.max(1, t1 - t0)) * W).toFixed(1)},${(H - 2 - ((p[1] - lo) / Math.max(1e-9, hi - lo)) * (H - 4)).toFixed(1)}`).join('');
  return <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="spark" aria-hidden><path d={d} fill="none" stroke="#4c8dff" strokeWidth={2} /></svg>;
}
