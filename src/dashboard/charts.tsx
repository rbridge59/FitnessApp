// Small SVG charts for the dashboard. Every mark has a hover readout; everything animates in
// (lines draw left to right, bars grow, rings sweep, numbers count up) unless reduced motion is on.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** False on the first frame, then true: CSS transitions run from the "off" state to the real one. */
export function useReveal(delayMs = 0) {
  const [on, setOn] = useState(reducedMotion());
  useEffect(() => {
    if (reducedMotion()) return;
    let raf = 0; const t = setTimeout(() => { raf = requestAnimationFrame(() => setOn(true)); }, delayMs);
    return () => { clearTimeout(t); cancelAnimationFrame(raf); };
  }, [delayMs]);
  return on;
}

/** Width of an element, kept up to date. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

// ---------- Tooltip ----------
export interface TipContent { title: string; rows: { label: string; value: string; color?: string }[] }
interface TipApi { show: (x: number, y: number, c: TipContent) => void; hide: () => void }
const TipCtx = createContext<TipApi>({ show: () => {}, hide: () => {} });
export const useTip = () => useContext(TipCtx);

export function TipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<{ x: number; y: number; c: TipContent } | null>(null);
  const api = useRef<TipApi>({ show: (x, y, c) => setTip({ x, y, c }), hide: () => setTip(null) }).current;
  const flip = tip && tip.x > window.innerWidth - 220;
  return (
    <TipCtx.Provider value={api}>
      {children}
      {tip && (
        <div className="dash-tip" role="status" style={{ left: flip ? tip.x - 14 : tip.x + 14, top: tip.y + 14, transform: flip ? 'translateX(-100%)' : undefined }}>
          <div className="dash-tip-title">{tip.c.title}</div>
          {tip.c.rows.map((r) => <div key={r.label} className="dash-tip-row">{r.color && <i style={{ background: r.color }} />}<span>{r.label}</span><b>{r.value}</b></div>)}
        </div>
      )}
    </TipCtx.Provider>
  );
}

// ---------- Count up ----------
export function CountUp({ value, dp = 0, ms = 900 }: { value: number; dp?: number; ms?: number }) {
  const [v, setV] = useState(reducedMotion() ? value : 0);
  useEffect(() => {
    if (reducedMotion()) { setV(value); return; }
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, (t - t0) / ms); setV(value * (1 - Math.pow(1 - k, 3))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{v.toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp })}</>;
}

// ---------- Line chart ----------
export interface LineSeries { label: string; color: string; points: [number, number][]; unit?: string; dp?: number; dashed?: boolean }
const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

export function LineChart({ series, height = 140, lineWidth = 2, grid = 'rgba(0,0,0,.08)', band, refLine, yPad = 0.1, xMax }: {
  series: LineSeries[]; xMax?: number; height?: number; lineWidth?: number; grid?: string;
  band?: { lo: number; hi: number; color: string }; refLine?: { y: number; label: string; color: string }; yPad?: number;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const on = useReveal(80);
  const tip = useTip();
  const [hx, setHx] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points);
  if (!all.length) return null;
  const xs = all.map((p) => p[0]), ys = [...all.map((p) => p[1]), ...(refLine ? [refLine.y] : []), ...(band ? [band.lo, band.hi] : [])];
  const x0 = Math.min(...xs), x1 = Math.max(...xs, xMax ?? -Infinity);
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = (y1 - y0 || Math.abs(y1) || 1) * yPad; y0 -= pad; y1 += pad;
  const L = 4, R = 4, T = 8, B = 18, W = Math.max(60, w), H = height;
  const X = (t: number) => L + (x1 === x0 ? (W - L - R) / 2 : ((t - x0) / (x1 - x0)) * (W - L - R));
  const Y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const path = (pts: [number, number][]) => pts.map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  const uniq = [...new Set(xs)].sort((a, b) => a - b);
  const move = (e: React.MouseEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    const t = uniq.reduce((best, x) => (Math.abs(X(x) - px) < Math.abs(X(best) - px) ? x : best), uniq[0]);
    setHx(t);
    tip.show(e.clientX, e.clientY, { title: fmtDate(t), rows: series.map((s) => { const p = s.points.find((q) => q[0] === t); return { label: s.label, value: p ? `${p[1].toLocaleString('en-GB', { maximumFractionDigits: s.dp ?? 1 })}${s.unit ? ` ${s.unit}` : ''}` : 'no reading', color: s.color }; }) });
  };
  const ticks = [x0, x1].filter((v, i, a) => a.indexOf(v) === i);
  return (
    <div ref={ref} className="dash-chart">
      {w > 0 && (
        <svg width={W} height={H} onMouseMove={move} onMouseLeave={() => { setHx(null); tip.hide(); }} role="img" aria-label={series.map((s) => s.label).join(', ')}>
          {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={L} x2={W - R} y1={T + f * (H - T - B)} y2={T + f * (H - T - B)} stroke={grid} strokeWidth={1} />)}
          {band && <rect x={L} width={W - L - R} y={Y(band.hi)} height={Math.max(1, Y(band.lo) - Y(band.hi))} fill={band.color} opacity={0.12} />}
          {refLine && <g><line x1={L} x2={W - R} y1={Y(refLine.y)} y2={Y(refLine.y)} stroke={refLine.color} strokeDasharray="4 4" strokeWidth={1} /><text x={W - R} y={Y(refLine.y) - 4} textAnchor="end" className="dash-axis" fill={refLine.color}>{refLine.label}</text></g>}
          {series.map((s) => (
            <g key={s.label}>
              {s.dashed
                ? <path d={path(s.points)} fill="none" stroke={s.color} strokeWidth={Math.max(1, lineWidth - 0.5)} strokeDasharray="5 4" opacity={on ? 0.85 : 0} style={{ transition: 'opacity .8s' }} />
                : <path d={path(s.points)} fill="none" stroke={s.color} strokeWidth={lineWidth} strokeLinejoin="round" strokeLinecap="round" pathLength={1}
                    strokeDasharray={1} strokeDashoffset={on ? 0 : 1} style={{ transition: 'stroke-dashoffset 1.1s cubic-bezier(.2,.7,.2,1)' }} />}
              {s.points.length === 1 && <circle cx={X(s.points[0][0])} cy={Y(s.points[0][1])} r={3.5} fill={s.color} />}
            </g>
          ))}
          {hx !== null && (
            <g pointerEvents="none">
              <line x1={X(hx)} x2={X(hx)} y1={T} y2={H - B} stroke={grid} strokeWidth={1.5} />
              {series.map((s) => { const p = s.points.find((q) => q[0] === hx); return p ? <circle key={s.label} cx={X(p[0])} cy={Y(p[1])} r={4} fill={s.color} stroke="var(--dash-card-solid)" strokeWidth={2} /> : null; })}
            </g>
          )}
          {ticks.map((t, i) => <text key={t} x={i === 0 ? L : W - R} y={H - 4} textAnchor={i === 0 ? 'start' : 'end'} className="dash-axis">{new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text>)}
        </svg>
      )}
    </div>
  );
}

// ---------- Bars ----------
export interface Bar { key: string; label: string; value: number; color: string; tip: TipContent; dim?: boolean }
export function Bars({ bars, height = 120, radius = 4, target, gap = 6, labelEvery = 1 }: { bars: Bar[]; height?: number; radius?: number; target?: { value: number; label: string; color: string }; gap?: number; labelEvery?: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const on = useReveal(80);
  const tip = useTip();
  if (!bars.length) return null;
  const max = Math.max(...bars.map((b) => b.value), target?.value ?? 0) || 1;
  const B = 16, T = 6, W = Math.max(60, w), H = height, bw = Math.max(2, (W - gap * (bars.length - 1)) / bars.length);
  const Y = (v: number) => T + (1 - v / max) * (H - T - B);
  return (
    <div ref={ref} className="dash-chart">
      {w > 0 && (
        <svg width={W} height={H} onMouseLeave={() => tip.hide()}>
          {target && <g><line x1={0} x2={W} y1={Y(target.value)} y2={Y(target.value)} stroke={target.color} strokeDasharray="4 4" /><text x={W} y={Y(target.value) - 4} textAnchor="end" className="dash-axis" fill={target.color}>{target.label}</text></g>}
          {bars.map((b, i) => {
            const x = i * (bw + gap), h = Math.max(b.value > 0 ? 2 : 0, H - B - Y(b.value));
            return (
              <g key={b.key} onMouseMove={(e) => tip.show(e.clientX, e.clientY, b.tip)}>
                <rect x={x} y={T} width={bw} height={H - B - T} fill="transparent" />
                <rect x={x} y={H - B - h} width={bw} height={h} rx={Math.min(radius, bw / 2)} fill={b.color} opacity={b.dim ? 0.35 : 1}
                  style={{ transformOrigin: `${x + bw / 2}px ${H - B}px`, transform: on ? 'scaleY(1)' : 'scaleY(0)', transition: `transform .7s cubic-bezier(.2,.7,.2,1) ${i * 30}ms` }} />
                {(i % labelEvery === 0 || i === bars.length - 1) && <text x={x + bw / 2} y={H - 3} textAnchor="middle" className="dash-axis">{b.label}</text>}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

// ---------- Ring ----------
export function Ring({ value, max, color, track, size = 120, width = 10, tip: content, children }: { value: number; max: number; color: string; track: string; size?: number; width?: number; tip: TipContent; children?: ReactNode }) {
  const on = useReveal(80);
  const tip = useTip();
  const r = (size - width) / 2, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, value / (max || 1)));
  return (
    <div className="dash-ring" style={{ width: size, height: size }} onMouseMove={(e) => tip.show(e.clientX, e.clientY, content)} onMouseLeave={() => tip.hide()}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={width} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={on ? c * (1 - f) : c} transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 1.2s cubic-bezier(.2,.7,.2,1)' }} />
      </svg>
      <div className="dash-ring-in">{children}</div>
    </div>
  );
}

// ---------- Donut ----------
export function Donut({ slices, size = 140, width = 18, track }: { slices: { label: string; value: number; color: string; tip: TipContent }[]; size?: number; width?: number; track: string }) {
  const on = useReveal(80);
  const tip = useTip();
  const total = slices.reduce((a, s) => a + s.value, 0) || 1;
  const r = (size - width) / 2, c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} onMouseLeave={() => tip.hide()} className="dash-donut">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={width} />
      {slices.map((s) => {
        const len = (s.value / total) * c, start = acc; acc += len;
        return (
          <circle key={s.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={s.color} strokeWidth={width}
            strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={on ? -start : c} transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dashoffset 1s cubic-bezier(.2,.7,.2,1)', cursor: 'default' }} onMouseMove={(e) => tip.show(e.clientX, e.clientY, s.tip)} />
        );
      })}
    </svg>
  );
}

// ---------- Horizontal stacked bar (sleep stages) ----------
export function StackBar({ parts, height = 16, radius = 6 }: { parts: { label: string; value: number; color: string; tip: TipContent }[]; height?: number; radius?: number }) {
  const on = useReveal(80);
  const tip = useTip();
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return (
    <div className="dash-stack" style={{ height, borderRadius: radius }} onMouseLeave={() => tip.hide()}>
      {parts.map((p, i) => (
        <span key={p.label} style={{ width: on ? `${(p.value / total) * 100}%` : '0%', background: p.color, transition: `width .9s cubic-bezier(.2,.7,.2,1) ${i * 60}ms` }}
          onMouseMove={(e) => tip.show(e.clientX, e.clientY, p.tip)} />
      ))}
    </div>
  );
}
