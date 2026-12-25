// Automatic calibration: find the board from its red and green rings in a colour picture, no clicking.
import { describe, expect, it } from 'vitest';
import { renderRGB, makeProjector, type SimCam } from '../darts/sim/render';
import { autoCalibrate, orient, twentyFromTap, twentyFromOld } from '../darts/autoCal';
import { projectUV } from '../darts/camModel';

const ring = (deg: number, el: number, roll: number, lens = 0.12, R = 480): SimCam => {
  const a = (deg * Math.PI) / 180, e = (el * Math.PI) / 180;
  return { pos: [Math.sin(a) * R * Math.cos(e), Math.cos(a) * R * Math.cos(e), R * Math.sin(e)], roll, dist: lens };
};
// Cameras on an LED ring round the board, one upside down, plus a steep one.
const cams = [ring(0, 45, Math.PI), ring(-125, 40, 0.1), ring(125, 50, -0.1), ring(200, 32, 0.4, 0.05)];

/** Largest picture error (px) between the fit and the true camera, over the whole board. */
function worst(c: SimCam, p: Parameters<typeof projectUV>[0]) {
  let w = 0;
  for (let r = 0; r <= 170; r += 17) for (let a = 0; a < 360; a += 10) {
    const x = Math.sin((a * Math.PI) / 180) * r, y = Math.cos((a * Math.PI) / 180) * r;
    const t = makeProjector(c)([x, y, 0])!, q = projectUV(p, x, y)!;
    w = Math.max(w, Math.hypot(q[0] - t[0], q[1] - t[1]));
  }
  return w;
}

describe('automatic board calibration', () => {
  it('finds the board on every camera and only needs to be told which segment is the 20', () => {
    for (const c of cams) {
      const img = renderRGB(c, 6, 3);
      const cal = autoCalibrate(img);
      // Tap the middle of the real 20 segment.
      const tap = makeProjector(c)([0, 135, 0])!;
      const s = twentyFromTap(cal, tap[0], tap[1]);
      expect(s).not.toBeNull();
      const done = orient(cal, s!, img.w, img.h);
      const w = worst(c, done.params);
      process.stderr.write(`auto: ${cal.pts.length} points, ${cal.wires} wires, fit ${done.rmsPx.toFixed(2)} px, worst ${w.toFixed(2)} px\n`);
      expect(done.pts.length).toBeGreaterThan(60);
      expect(w).toBeLessThan(1.5);
      // Next time, the old calibration says where the 20 is: no tap.
      expect(twentyFromOld(autoCalibrate(img), done.params)).toBe(s);
    }
  }, 120000);

  it('copes with a dull, noisy, soft webcam picture', () => {
    const c = cams[1], img = renderRGB(c, 18, 5);
    // Washed-out colours (as under a bright LED ring) and a soft lens: mix towards grey, then blur.
    const { w, h, data } = img, out = new Uint8ClampedArray(data.length);
    for (let i = 0; i < data.length; i += 4) { const m = (data[i] + data[i + 1] + data[i + 2]) / 3; for (let k = 0; k < 3; k++) data[i + k] = data[i + k] * 0.55 + m * 0.45 + 20; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) {
      let t = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) { t += data[(yy * w + xx) * 4 + k]; n++; } }
      out[(y * w + x) * 4 + k] = t / n;
    }
    const cal = autoCalibrate({ w, h, data: out });
    const tap = makeProjector(c)([0, 135, 0])!, done = orient(cal, twentyFromTap(cal, tap[0], tap[1])!, w, h);
    const wv = worst(c, done.params);
    process.stderr.write(`auto (dull): ${cal.pts.length} points, fit ${done.rmsPx.toFixed(2)} px, worst ${wv.toFixed(2)} px\n`);
    expect(wv).toBeLessThan(2);
  }, 60000);

  it('says so when there is no board', () => {
    const img = { w: 64, h: 48, data: new Uint8ClampedArray(64 * 48 * 4).fill(90) };
    expect(() => autoCalibrate(img)).toThrow(/red and green/);
  });
});
