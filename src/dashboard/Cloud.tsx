// "My coach's memory": notes as a slowly turning 3D cloud of dots, linked by thin lines and
// coloured by kind. Hovering a dot slows the spin, lights it and its links up and shows its label.
import { useEffect, useRef } from 'react';
import { reducedMotion } from './charts';

export interface CloudNode { id: string; label: string; kind: 'workout' | 'note' | 'plan'; links?: string[] }

/** Points spread evenly over a sphere (Fibonacci lattice). */
function sphere(n: number) {
  const out: [number, number, number][] = [];
  const g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = n === 1 ? 0 : 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * g;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
}

export function Cloud({ nodes, colors, text, line, height = 420 }: { nodes: CloudNode[]; colors: Record<CloudNode['kind'], string>; text: string; line: string; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext('2d')!;
    const pts = sphere(nodes.length);
    const index = new Map(nodes.map((n, i) => [n.id, i]));
    // Links: the ones given, plus each node to its nearest neighbour of the same kind.
    const links = new Set<string>();
    nodes.forEach((n, i) => {
      for (const l of n.links ?? []) { const j = index.get(l); if (j !== undefined && j !== i) links.add([i, j].sort((a, b) => a - b).join('-')); }
      let best = -1, bd = Infinity;
      nodes.forEach((m, j) => { if (j === i || m.kind !== n.kind) return; const d = pts[i].reduce((a, v, k) => a + (v - pts[j][k]) ** 2, 0); if (d < bd) { bd = d; best = j; } });
      if (best >= 0) links.add([i, best].sort((a, b) => a - b).join('-'));
    });
    const pairs = [...links].map((s) => s.split('-').map(Number) as [number, number]);
    let angle = 0, tilt = 0.35, hover = -1, speed = reducedMotion() ? 0 : 0.0022, raf = 0, mouse: [number, number] | null = null;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let W = 0, H = 0;
    const size = () => { W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
    size();
    const ro = new ResizeObserver(size); ro.observe(cv);
    const project = (p: [number, number, number]) => {
      const [x, y, z] = p;
      const x1 = x * Math.cos(angle) + z * Math.sin(angle), z1 = -x * Math.sin(angle) + z * Math.cos(angle);
      const y2 = y * Math.cos(tilt) - z1 * Math.sin(tilt), z2 = y * Math.sin(tilt) + z1 * Math.cos(tilt);
      const R = Math.min(W, H) * 0.42, f = 2.6 / (2.6 + z2);
      return { x: W / 2 + x1 * R * f, y: H / 2 + y2 * R * f, z: z2, f };
    };
    const draw = () => {
      const target = hover >= 0 ? 0.0004 : reducedMotion() ? 0 : 0.0022;
      speed += (target - speed) * 0.08; angle += speed;
      const P = pts.map(project);
      if (mouse) {
        let best = -1, bd = 14 * 14;
        P.forEach((p, i) => { const d = (p.x - mouse![0]) ** 2 + (p.y - mouse![1]) ** 2; if (d < bd) { bd = d; best = i; } });
        hover = best; cv.style.cursor = best >= 0 ? 'pointer' : 'default';
      }
      ctx.clearRect(0, 0, W, H);
      ctx.lineWidth = 1;
      for (const [a, b] of pairs) {
        const lit = hover === a || hover === b;
        ctx.strokeStyle = lit ? colors[nodes[hover].kind] : line;
        ctx.globalAlpha = lit ? 0.9 : 0.35 * ((P[a].f + P[b].f) / 2);
        ctx.beginPath(); ctx.moveTo(P[a].x, P[a].y); ctx.lineTo(P[b].x, P[b].y); ctx.stroke();
      }
      const order = P.map((p, i) => [p.z, i]).sort((a, b) => b[0] - a[0]);
      for (const [, i] of order) {
        const p = P[i], lit = i === hover || pairs.some(([a, b]) => (a === hover && b === i) || (b === hover && a === i));
        ctx.globalAlpha = hover >= 0 && !lit ? 0.3 : 0.55 + 0.45 * (1 - (p.z + 1) / 2);
        ctx.fillStyle = colors[nodes[i].kind];
        ctx.beginPath(); ctx.arc(p.x, p.y, (i === hover ? 8 : 5.5) * p.f, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (hover >= 0) {
        const p = P[hover], label = nodes[hover].label;
        ctx.font = '600 13px Manrope, system-ui, sans-serif';
        const tw = Math.min(W - 16, ctx.measureText(label).width + 16);
        const x = Math.max(8, Math.min(W - tw - 8, p.x - tw / 2)), y = p.y - 34 < 4 ? p.y + 14 : p.y - 34;
        ctx.fillStyle = text; ctx.globalAlpha = 0.92; ctx.beginPath(); ctx.roundRect(x, y, tw, 24, 12); ctx.fill();
        ctx.globalAlpha = 1; ctx.fillStyle = getComputedStyle(cv).getPropertyValue('--dash-card-solid') || '#fff';
        ctx.fillText(label, x + 8, y + 16, tw - 16);
      }
      raf = requestAnimationFrame(draw);
    };
    const onMove = (e: MouseEvent) => { const r = cv.getBoundingClientRect(); mouse = [e.clientX - r.left, e.clientY - r.top]; };
    const onLeave = () => { mouse = null; hover = -1; };
    cv.addEventListener('mousemove', onMove); cv.addEventListener('mouseleave', onLeave);
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); cv.removeEventListener('mousemove', onMove); cv.removeEventListener('mouseleave', onLeave); };
  }, [nodes, colors, text, line]);
  return <canvas ref={ref} className="dash-cloud" style={{ height }} aria-label={`Coach's memory: ${nodes.map((n) => n.label).join('; ')}`} />;
}
