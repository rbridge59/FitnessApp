// End-to-end check on synthetic camera pictures: a rendered board and 3D darts, seen by cameras placed
// like a real rig (above or around the board, looking down at it, wide-angle lenses), through tip finding,
// calibration and scoring.
import { describe, expect, it } from 'vitest';
import { render, makeProjector, type SimCam, type SimDart } from '../darts/sim/render';
import { findTip, type CamSetup } from '../darts/detect';
import { calibrateCamera, locate } from '../darts/camModel';
import { CAL_MARKS, positionOf, scoreAt } from '../darts/board';

const ring = (deg: number, el: number, roll: number, lens = 0.12, R = 480, upHint?: [number, number, number]): SimCam => {
  const a = (deg * Math.PI) / 180, e = (el * Math.PI) / 180;
  return { pos: [Math.sin(a) * R * Math.cos(e), Math.cos(a) * R * Math.cos(e), R * Math.sin(e)], roll, dist: lens, upHint };
};
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const dartAt = (x: number, y: number): SimDart => ({ x, y, tiltX: (rnd() - 0.5) * 0.3, tiltY: 0.05 + rnd() * 0.2, spin: rnd() * 6 });
const WHOLE: CamSetup = { surfaceY: 0.99, band: 0.98, up: true };
// A slightly different exposure in every frame, plus sensor noise.
let LIGHT: [number, number, number] | undefined;
const shot = (c: SimCam, darts: SimDart[]) => { const g = render(c, darts, 4, Math.floor(rnd() * 1e6), LIGHT); const k = Math.round((rnd() - 0.5) * 8); for (let i = 0; i < g.data.length; i++) g.data[i] = Math.max(0, Math.min(255, g.data[i] + k)); return g; };

describe('darts on synthetic camera pictures', () => {
  const rigs: Record<string, SimCam[]> = {
    'cameras looking down at the board (like Russell\'s)': [ring(0, 45, Math.PI), ring(-125, 40, 0.1), ring(125, 50, -0.1)],
    'cameras close enough that flights go out of the picture': [ring(0, 45, Math.PI, 0.15, 330), ring(-125, 40, 0.1, 0.15, 330), ring(125, 50, -0.1, 0.15, 330)],
    'side-on cameras round the board': [ring(10, 8, 0, 0.05, 420, [0, 0, 1]), ring(-115, 8, 0.03, 0.05, 420, [0, 0, 1]), ring(130, 8, -0.03, 0.05, 420, [0, 0, 1])],
  };
  const cases = [...Object.entries(rigs).map(([n, c]) => [n, c, undefined] as const)];
  for (const [name, cams, light] of cases) {
    it(`finds tips, calibrates and scores: ${name}`, () => {
      LIGHT = light ? [...light] as [number, number, number] : undefined;
      const empties = cams.map((c) => shot(c, []));
      const tipOf = (k: number, d: SimDart) => findTip(empties[k], shot(cams[k], [d]), WHOLE);
      // Tip finding alone.
      const errs: number[] = [];
      for (let n = 0; n < 15; n++) {
        const a = rnd() * 6.28, r = rnd() * 165, d = dartAt(Math.sin(a) * r, Math.cos(a) * r);
        cams.forEach((c, k) => { const t = tipOf(k, d); const tr = makeProjector(c)([d.x, d.y, 0])!; if (t) errs.push(Math.abs(t.u - tr[0])); });
      }
      errs.sort((p, q) => p - q);
      expect(errs[errs.length >> 1]).toBeLessThan(1.5);
      expect(errs[Math.floor(errs.length * 0.9)]).toBeLessThan(4);
      // Calibration with darts pushed in roughly (within 2 mm) at the marks.
      const params = cams.map(() => [] as { x: number; y: number; u: number; v: number }[]);
      for (const m of CAL_MARKS) {
        const p = positionOf(m.segment, m.ring), d = dartAt(p.x + (rnd() - 0.5) * 3, p.y + (rnd() - 0.5) * 3);
        cams.forEach((_, k) => { const t = tipOf(k, d); if (t) params[k].push({ ...p, u: t.u, v: t.v }); });
      }
      const fitted = params.map((pts) => calibrateCamera(pts, 640, 480));
      // Scoring new darts.
      let right = 0, total = 0, mm = 0; const each: number[] = [];
      for (let n = 0; n < 25; n++) {
        const a = rnd() * 6.28, r = Math.sqrt(rnd()) * 165, d = dartAt(Math.sin(a) * r, Math.cos(a) * r);
        const seen = cams.flatMap((_, k) => { const t = tipOf(k, d); return t ? [{ params: fitted[k].params, u: t.u, v: t.v }] : []; });
        const p = locate(seen); if (!p) continue;
        if (process.env.DBG_DARTS) process.stderr.write(`  d ${d.x.toFixed(0)},${d.y.toFixed(0)} err ${Math.hypot(p.x - d.x, p.y - d.y).toFixed(1)} n ${seen.length} P ${p.x.toFixed(1)},${p.y.toFixed(1)} kinds ${fitted.map((f) => (f.params.h ? 'g' + (f.params.dk ?? '') : 's')).join(',')}\n`);
        total++; mm += Math.hypot(p.x - d.x, p.y - d.y); each.push(Math.hypot(p.x - d.x, p.y - d.y));
        if (scoreAt(p.x, p.y).label === scoreAt(d.x, d.y).label) right++;
      }
      process.stderr.write(`${name}: tip median ${errs[errs.length >> 1].toFixed(2)} px, fits ${fitted.map((f) => f.rmsPx.toFixed(1)).join('/')} px, ${right}/${total} right, ${(mm / total).toFixed(1)} mm\n`);
      expect(total).toBeGreaterThanOrEqual(23);
      each.sort((a, b) => a - b);
      expect(each[each.length >> 1]).toBeLessThan(name.includes('close') ? 5 : 2.5);
      expect(right / total).toBeGreaterThan(name.includes('close') ? 0.75 : 0.85);
    }, 60000);
  }
});
