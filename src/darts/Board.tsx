import { R, SEGMENTS, scoreAt, type Hit } from './board';

const S = 1; // mm per SVG unit
const arc = (r0: number, r1: number, a0: number, a1: number) => {
  const p = (r: number, a: number) => `${(Math.sin(a) * r * S).toFixed(2)} ${(-Math.cos(a) * r * S).toFixed(2)}`;
  return `M${p(r0, a0)} L${p(r1, a0)} A${r1} ${r1} 0 0 1 ${p(r1, a1)} L${p(r0, a1)} A${r0} ${r0} 0 0 0 ${p(r0, a0)}Z`;
};

export interface Marker { x: number; y: number; label?: string; colour?: string }

/** A clickable dartboard. Clicking reports the board position (mm) and its score. */
export function DartBoard({ markers = [], highlight, onPick, size = 420 }: { markers?: Marker[]; highlight?: string; onPick?: (h: Hit, x: number, y: number) => void; size?: number }) {
  const click = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onPick) return;
    const svg = e.currentTarget, pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    const x = p.x / S, y = -p.y / S;
    onPick(scoreAt(x, y), x, y);
  };
  const cells: React.ReactNode[] = [];
  SEGMENTS.forEach((seg, i) => {
    const a0 = ((i * 18 - 9) * Math.PI) / 180, a1 = ((i * 18 + 9) * Math.PI) / 180;
    const dark = i % 2 === 0;
    const rings: [number, number, string, string][] = [
      [R.outerBull, R.tripleIn, dark ? '#1b1b1b' : '#efe3c2', `S${seg}`],
      [R.tripleIn, R.tripleOut, dark ? '#d3302b' : '#1f8f4a', `T${seg}`],
      [R.tripleOut, R.doubleIn, dark ? '#1b1b1b' : '#efe3c2', `S${seg}`],
      [R.doubleIn, R.doubleOut, dark ? '#d3302b' : '#1f8f4a', `D${seg}`],
    ];
    rings.forEach(([r0, r1, fill, label], k) => cells.push(<path key={`${i}-${k}`} d={arc(r0, r1, a0, a1)} fill={fill} stroke="#bfbfbf" strokeWidth={0.5} className={highlight === label ? 'hl' : ''} />));
    const am = (i * 18 * Math.PI) / 180;
    cells.push(<text key={`n${i}`} x={Math.sin(am) * 190} y={-Math.cos(am) * 190 + 7} textAnchor="middle" fontSize={20} fill="#e6e9ef" fontWeight={600}>{seg}</text>);
  });
  return (
    <svg viewBox="-215 -215 430 430" width={size} height={size} onClick={click} className="dartboard" style={{ cursor: onPick ? 'crosshair' : 'default', maxWidth: '100%' }}>
      <circle r={214} fill="#101114" />
      <circle r={R.doubleOut + 1} fill="#222" />
      {cells}
      <circle r={R.outerBull} fill="#1f8f4a" stroke="#bfbfbf" strokeWidth={0.5} className={highlight === '25' ? 'hl' : ''} />
      <circle r={R.bull} fill="#d3302b" stroke="#bfbfbf" strokeWidth={0.5} className={highlight === 'Bull' ? 'hl' : ''} />
      {markers.map((m, i) => (
        <g key={i} transform={`translate(${m.x * S} ${-m.y * S})`}>
          <circle r={6} fill={m.colour ?? '#2b6fff'} stroke="#fff" strokeWidth={2} />
          {m.label && <text y={-10} textAnchor="middle" fontSize={14} fill="#fff" stroke="#000" strokeWidth={3} paintOrder="stroke">{m.label}</text>}
        </g>
      ))}
    </svg>
  );
}
