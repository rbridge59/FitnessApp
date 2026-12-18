import { describe, expect, it } from 'vitest';
import { scoreAt, positionOf, makeHit, CAL_MARKS } from '../darts/board';
import { calibrateCamera, intersect, project, ray, rayAt, type CamParams } from '../darts/camModel';
import { findTip, type Gray } from '../darts/detect';
import { checkout, cricketThrow, newCricket, newX01, x01Average, x01Throw, atcThrow, newAtc } from '../darts/games';

describe('board', () => {
  it('scores rings and segments', () => {
    expect(scoreAt(0, 0).label).toBe('Bull');
    expect(scoreAt(0, 10).label).toBe('25');
    expect(scoreAt(0, 103).label).toBe('T20');
    expect(scoreAt(0, 166).label).toBe('D20');
    expect(scoreAt(0, 60).label).toBe('S20');
    expect(scoreAt(166, 0).label).toBe('D6');
    expect(scoreAt(-103, 0).label).toBe('T11');
    expect(scoreAt(0, -166).label).toBe('D3');
    expect(scoreAt(0, 200).label).toBe('Miss');
    for (const [seg, ring] of [[19, 'triple'], [5, 'double'], [14, 'single']] as const) {
      const p = positionOf(seg, ring); expect(scoreAt(p.x, p.y)).toEqual(makeHit(seg, ring));
    }
  });
});

describe('camera calibration and triangulation', () => {
  const truth: CamParams[] = [
    { cx: 0, cy: 420, phi: -Math.PI / 2 + 0.05, f: 560, u0: 318 },
    { cx: 390, cy: -230, phi: Math.atan2(230, -390) - 0.03, f: 600, u0: 322 },
    { cx: -380, cy: -250, phi: Math.atan2(250, 380) + 0.02, f: 580, u0: 315 },
  ];
  const marks = CAL_MARKS.map((m) => [m.segment, m.ring] as const);
  it('recovers cameras and scores darts within a few mm', () => {
    const fitted = truth.map((c) => calibrateCamera(marks.map(([s, r]) => { const p = positionOf(s, r); return { ...p, u: project(c, p.x, p.y) + (Math.random() - 0.5) * 0.6 }; }), 640));
    for (const f of fitted) expect(f.rmsPx).toBeLessThan(1);
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * 170, x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      const rays = truth.map((c, i) => ray(fitted[i].params, project(c, x, y)));
      const p = intersect(rays)!;
      expect(Math.hypot(p.x - x, p.y - y)).toBeLessThan(2);
    }
  });
  it('copes with a wide-angle lens and one badly seen calibration dart', () => {
    const lens = truth.map((c) => ({ ...c, k: -0.12 }));
    const fitted = lens.map((c, ci) => calibrateCamera(marks.map(([s, r], i) => { const p = positionOf(s, r); return { ...p, u: project(c, p.x, p.y) + (ci === 0 && i === 4 ? 40 : 0) }; }), 640));
    expect(fitted[0].dropped).toEqual([4]);
    let wrong = 0;
    for (let k = 0; k < 60; k++) {
      const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * 170, x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      const p = intersect(lens.map((c, i) => ray(fitted[i].params, project(c, x, y))))!;
      if (Math.hypot(p.x - x, p.y - y) > 3) wrong++;
    }
    expect(wrong).toBeLessThan(3);
  });
});

describe('cameras in front of the board at an angle', () => {
  // Pinhole cameras out in front of the board, looking at it, a little rolled: only the pixel column is used.
  const pinhole = (pos: [number, number, number], roll: number, f = 500, u0 = 320) => {
    const [px, py, pz] = pos, n = Math.hypot(px, py, pz);
    const fwd = [-px / n, -py / n, -pz / n];
    let right = [fwd[1] * 1 - fwd[2] * 0, fwd[2] * 0 - fwd[0] * 1, 0]; // fwd x z-up-ish
    const rn = Math.hypot(...right) || 1; right = right.map((v) => v / rn);
    const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
    const r2 = right.map((v, i) => Math.cos(roll) * v + Math.sin(roll) * up[i]);
    return (x: number, y: number) => {
      const d = [x - px, y - py, -pz];
      const zc = d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2];
      return u0 + (f * (d[0] * r2[0] + d[1] * r2[1] + d[2] * r2[2])) / zc;
    };
  };
  it('calibrates and scores within a few mm', () => {
    const cams = [pinhole([-250, 150, 450], 0.1), pinhole([250, 150, 450], -0.08), pinhole([0, -300, 400], 0.05)];
    const fitted = cams.map((c) => calibrateCamera(CAL_MARKS.map((m) => { const p = positionOf(m.segment, m.ring); return { ...p, u: c(p.x, p.y) + (Math.random() - 0.5) * 0.6 }; }), 640));
    for (const f of fitted) expect(f.rmsPx).toBeLessThan(1);
    let wrong = 0;
    for (let k = 0; k < 60; k++) {
      const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * 170, x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      const p = intersect(cams.map((c, i) => ray(fitted[i].params, c(x, y))))!;
      if (Math.hypot(p.x - x, p.y - y) > 3) wrong++;
    }
    expect(wrong).toBeLessThan(3);
  });
  it('allows for a wide-angle lens bend when the tip rows are known', () => {
    // Cameras looking down at the board from above-front, through a barrel-distorting lens.
    const cam = (pos: [number, number, number], aim: [number, number]) => {
      const [px, py, pz] = pos, d0 = [aim[0] - px, aim[1] - py, -pz], n = Math.hypot(...d0), fwd = d0.map((v) => v / n);
      let right = [fwd[1], -fwd[0], 0]; const rn = Math.hypot(...right); right = right.map((v) => v / rn);
      const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
      return (x: number, y: number) => {
        const d = [x - px, y - py, -pz], zc = d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2];
        const xn = (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / zc, yn = -(d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / zc;
        const r2 = xn * xn + yn * yn, b = 1 - 0.8 * r2; // barrel
        return { u: 320 + 330 * xn * b, v: 240 + 330 * yn * b };
      };
    };
    const cams = [cam([-300, 250, 350], [0, 0]), cam([300, 250, 350], [0, 0]), cam([0, -380, 300], [0, 0])];
    const fitted = cams.map((c) => calibrateCamera(CAL_MARKS.map((m) => { const p = positionOf(m.segment, m.ring); const q = c(p.x, p.y); return { ...p, u: q.u, v: q.v }; }), 640, 480));
    let errSum = 0;
    for (let k = 0; k < 60; k++) {
      const a = (k / 60) * 6.28, rr = 20 + (k % 6) * 30, x = Math.cos(a) * rr, y = Math.sin(a) * rr;
      const p = intersect(cams.map((c, i) => { const q = c(x, y); return rayAt(fitted[i].params, q.u, q.v); }))!;
      errSum += Math.hypot(p.x - x, p.y - y);
    }
    expect(errSum / 60).toBeLessThan(1.2);
    expect(fitted.every((f) => (f.params.dk ?? 0) > 0.3)).toBe(true);
  });
});

describe('tip detection', () => {
  it('finds a slanted dart where it meets the surface line', () => {
    const w = 160, h = 90, ref: Gray = { w, h, data: new Uint8Array(w * h).fill(100) };
    const cur: Gray = { w, h, data: ref.data.slice() };
    const sy = 60; // dart from (80,60) up to (95,20)
    for (let t = 0; t <= 1; t += 0.01) { const x = Math.round(80 + 15 * t), y = Math.round(60 - 40 * t); for (const o of [-1, 0, 1]) cur.data[y * w + x + o] = 20; }
    const tip = findTip(ref, cur, { surfaceY: sy / h, band: 0.5, up: true })!;
    expect(Math.abs(tip.u - 80)).toBeLessThan(2);
  });
  it('is not pulled sideways by a big flight, and uses the visible tip when the surface line is a bit off', () => {
    const w = 320, h = 180, ref: Gray = { w, h, data: new Uint8Array(w * h).fill(100) };
    const cur: Gray = { w, h, data: ref.data.slice() };
    // Tip at (150,130), barrel slanting up-right to (170,60), a wide flight off to one side at the top.
    for (let y = 60; y <= 130; y++) { const x = Math.round(150 + (20 * (130 - y)) / 70); for (const o of [-1, 0, 1]) cur.data[y * w + x + o] = 30; }
    for (let y = 40; y <= 62; y++) for (let x = 170; x <= 200; x++) cur.data[y * w + x] = 220;
    const tip = findTip(ref, cur, { surfaceY: 140 / h, band: 0.7, up: true })!;
    expect(Math.abs(tip.u - 150)).toBeLessThan(1.5); // the visible tip: the line is too far below it to stretch to
    const tip2 = findTip(ref, cur, { surfaceY: 120 / h, band: 0.7, up: true })!; // line set too high
    expect(Math.abs(tip2.u - 150)).toBeLessThan(2);
  });
});

describe('games', () => {
  it('x01 scores, busts and checks out on a double', () => {
    let g = newX01([{ name: 'A' }, { name: 'B' }], { start: 301, doubleOut: true, doubleIn: false });
    for (const l of ['T20', 'T20', 'T20']) g = x01Throw(g, scoreAt(...xy(l)));
    expect(g.remaining[0]).toBe(121); expect(g.current).toBe(1);
    g = x01Throw(g, scoreAt(0, 60)); g = x01Throw(g, scoreAt(0, 60)); g = x01Throw(g, scoreAt(0, 60));
    for (const l of ['T20', 'T20']) g = x01Throw(g, scoreAt(...xy(l))); // leaves 1 on double out -> bust
    expect(g.remaining[0]).toBe(121); expect(g.turns.at(-1)!.bust).toBe(true);
    g = x01Throw(g, scoreAt(0, 60)); g = x01Throw(g, scoreAt(0, 60)); g = x01Throw(g, scoreAt(0, 60));
    for (const l of ['T20', 'T11', 'D14']) g = x01Throw(g, scoreAt(...xy(l)));
    expect(g.winner).toBe(0);
    expect(Math.round(x01Average(g, 0))).toBe(113); // 301 points from 8 darts
  });
  it('suggests checkouts', () => {
    expect(checkout(170)).toEqual(['T20', 'T20', 'Bull']);
    expect(checkout(40)).toEqual(['D20']);
    expect(checkout(169)).toBeNull();
    expect(checkout(2)).toEqual(['D1']);
  });
  it('cricket marks and points', () => {
    let g = newCricket([{ name: 'A' }, { name: 'B' }]);
    g = cricketThrow(g, makeHit(20, 'triple')); g = cricketThrow(g, makeHit(20, 'triple'));
    expect(g.marks[0][0]).toBe(3); expect(g.points[0]).toBe(60);
  });
  it('around the clock advances', () => {
    let g = newAtc([{ name: 'A' }]);
    g = atcThrow(g, makeHit(1, 'single')); g = atcThrow(g, makeHit(2, 'double'));
    expect(g.target[0]).toBe(3);
  });
});

function xy(label: string): [number, number] {
  const ring = label[0] === 'T' ? 'triple' : label[0] === 'D' ? 'double' : 'single';
  const p = positionOf(+label.slice(1), ring);
  return [p.x, p.y];
}
