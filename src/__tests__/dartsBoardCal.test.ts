// Board-point calibration: click the bull and wire crossings in each camera's picture, no darts needed.
import { describe, expect, it } from 'vitest';
import { render, makeProjector, type SimCam, type SimDart } from '../darts/sim/render';
import { findTip, type CamSetup } from '../darts/detect';
import { boardPointAt, calibrateFromBoard, locate, projectUV } from '../darts/camModel';
import { BOARD_POINTS, scoreAt, turned } from '../darts/board';

const ring = (deg: number, el: number, roll: number, lens = 0.12, R = 480): SimCam => {
  const a = (deg * Math.PI) / 180, e = (el * Math.PI) / 180;
  return { pos: [Math.sin(a) * R * Math.cos(e), Math.cos(a) * R * Math.cos(e), R * Math.sin(e)], roll, dist: lens };
};
let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const WHOLE: CamSetup = { surfaceY: 0.99, band: 0.98, up: true };
const cams = [ring(0, 45, Math.PI), ring(-125, 40, 0.1), ring(125, 50, -0.1)];
/** Board points as a person would click them: within about a pixel. */
const clicks = (c: SimCam, noise: number) => BOARD_POINTS.map((b) => { const q = makeProjector(c)([b.x, b.y, 0])!; return { x: b.x, y: b.y, u: q[0] + (rnd() - 0.5) * 2 * noise, v: q[1] + (rnd() - 0.5) * 2 * noise }; });

describe('board-point calibration', () => {
  it('recovers a camera exactly from perfect clicks, lens bend included', () => {
    for (const c of cams) {
      const r = calibrateFromBoard(clicks(c, 0), 640, 480);
      expect(r.rmsPx).toBeLessThan(0.6);
      // Anywhere on the board, not just at the clicked points.
      for (let n = 0; n < 30; n++) {
        const a = rnd() * 6.28, rr = rnd() * 170, x = Math.sin(a) * rr, y = Math.cos(a) * rr;
        const t = makeProjector(c)([x, y, 0])!, q = projectUV(r.params, x, y)!;
        expect(Math.hypot(q[0] - t[0], q[1] - t[1])).toBeLessThan(1.2);
        const back = boardPointAt(r.params, t[0], t[1])!;
        expect(Math.hypot(back.x - x, back.y - y)).toBeLessThan(2);
      }
    }
  });

  it('scores darts on rendered pictures after clicking board points', () => {
    const fitted = cams.map((c) => calibrateFromBoard(clicks(c, 1), 640, 480));
    const empties = cams.map((c) => render(c, [], 4, 1));
    let right = 0, total = 0; const each: number[] = [];
    for (let n = 0; n < 25; n++) {
      const a = rnd() * 6.28, r = Math.sqrt(rnd()) * 165;
      const d: SimDart = { x: Math.sin(a) * r, y: Math.cos(a) * r, tiltX: (rnd() - 0.5) * 0.3, tiltY: 0.05 + rnd() * 0.2, spin: rnd() * 6 };
      const seen = cams.flatMap((c, k) => { const t = findTip(empties[k], render(c, [d], 4, n + 2), WHOLE); return t ? [{ params: fitted[k].params, u: t.u, v: t.v }] : []; });
      const p = locate(seen); if (!p) continue;
      total++; each.push(Math.hypot(p.x - d.x, p.y - d.y)); if (process.env.DBG_DARTS) process.stderr.write(`d ${d.x.toFixed(0)},${d.y.toFixed(0)} p ${p.x.toFixed(0)},${p.y.toFixed(0)} n ${seen.length} tips ${seen.map((s) => s.u.toFixed(0) + "," + s.v.toFixed(0)).join(" ")} true ${cams.map((c) => makeProjector(c)([d.x, d.y, 0])!.map((z) => z.toFixed(0)).join(",")).join(" ")}\n`);
      if (scoreAt(p.x, p.y).label === scoreAt(d.x, d.y).label) right++;
    }
    each.sort((x, y) => x - y);
    process.stderr.write(`board points: fits ${fitted.map((f) => f.rmsPx.toFixed(1)).join('/')} px, ${right}/${total} right, median ${each[each.length >> 1].toFixed(1)} mm\n`);
    expect(total).toBeGreaterThanOrEqual(23);
    expect(each[each.length >> 1]).toBeLessThan(2.5);
    expect(right / total).toBeGreaterThan(0.85);
  }, 60000);

  it('points clicked one wire anticlockwise score one segment out, and turning them fixes it', () => {
    const c = cams[0];
    // Each point clicked on the wire one segment anticlockwise of the one asked for.
    const clicked = BOARD_POINTS.map((b) => { const w = turned(b, -1), q = makeProjector(c)([w.x, w.y, 0])!; return { u: q[0], v: q[1] }; });
    const fitWith = (turn: number) => calibrateFromBoard(BOARD_POINTS.map((b, i) => ({ ...turned(b, turn), ...clicked[i] })), 640, 480).params;
    const dart = { x: 60, y: -3 }, t = makeProjector(c)([dart.x, dart.y, 0])!; // in the 6
    expect(scoreAt(dart.x, dart.y).label).toBe('S6');
    const wrong = boardPointAt(fitWith(0), t[0], t[1])!, right = boardPointAt(fitWith(-1), t[0], t[1])!;
    expect(scoreAt(wrong.x, wrong.y).label).toBe('S10'); // what Russell saw: one segment clockwise
    expect(Math.hypot(right.x - dart.x, right.y - dart.y)).toBeLessThan(1);
  });

  it('points clicked half a segment round (mid-segment) are fixed by turning half a segment', () => {
    const c = cams[1];
    const clicked = BOARD_POINTS.map((b) => { const w = turned(b, 0.5), q = makeProjector(c)([w.x, w.y, 0])!; return { u: q[0], v: q[1] }; });
    const fit = calibrateFromBoard(BOARD_POINTS.map((b, i) => ({ ...turned(b, 0.5), ...clicked[i] })), 640, 480).params;
    for (const d of [{ x: 60, y: -3 }, { x: -40, y: 120 }, { x: 10, y: -150 }]) {
      const t = makeProjector(c)([d.x, d.y, 0])!, p = boardPointAt(fit, t[0], t[1])!;
      expect(Math.hypot(p.x - d.x, p.y - d.y)).toBeLessThan(1);
    }
  });
});
