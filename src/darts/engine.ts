// Watches all cameras and turns changes into dart events.
import { changed, findTip, restoredFraction, type CamSetup, type Gray } from './detect';
import { boardPointAt, locate, type CamParams } from './camModel';
import type { CamFeed } from './cameras';

export interface EngineCam { feed: CamFeed; setup: CamSetup; params?: CamParams }
export type EngineEvent =
  | { type: 'dart'; x?: number; y?: number; spread?: number; tips: (number | null)[]; rows?: (number | null)[]; each?: ({ x: number; y: number } | null)[] }
  | { type: 'takeout' }
  | { type: 'removed' }
  | { type: 'motion'; moving: boolean };

export class DartEngine {
  private ref: (Gray | null)[] = [];
  private empty: (Gray | null)[] = []; // the board with no darts in it
  private prev: (Gray | null)[] = [];
  private lastMotion = 0;
  private settled = true;
  private timer = 0;
  onEvent: (e: EngineEvent) => void = () => {};
  /** Live diagnostics for the setup screen. */
  lastTips: (number | null)[] = [];
  lastRows: (number | null)[] = [];
  /**
   * Calibration mode: one dart at a time, always measured against the empty board, and measured again
   * every time things go still (so a hand that was still holding the dart is replaced by a clean view).
   */
  calibrating = false;
  cams: EngineCam[];
  constructor(cams: EngineCam[]) { this.cams = cams; }

  start(fps = 10) { this.stop(); this.resetReference(); this.timer = window.setInterval(() => this.tick(), 1000 / fps); }
  stop() { clearInterval(this.timer); }
  /** Call when the board is empty: everything is compared against this. */
  resetReference() { this.ref = this.cams.map((c) => c.feed.grab()); this.empty = [...this.ref]; this.prev = [...this.ref]; }

  private band(c: EngineCam, g: Gray) {
    const sy = c.setup.surfaceY * g.h, bh = c.setup.band * g.h;
    return c.setup.up ? [Math.round(sy - bh), Math.round(sy + 2)] : [Math.round(sy - 2), Math.round(sy + bh)];
  }

  private tick() {
    const now = performance.now();
    const cur = this.cams.map((c) => c.feed.grab());
    let motion = 0;
    cur.forEach((g, i) => {
      const p = this.prev[i]; if (!g || !p || p.w !== g.w || p.h !== g.h) return;
      const [y0, y1] = this.band(this.cams[i], g);
      motion = Math.max(motion, changed(p, g, 30, y0, y1) / (g.w * Math.max(1, y1 - y0)));
    });
    this.prev = cur;
    if (motion > 0.0015) {
      if (this.settled) this.onEvent({ type: 'motion', moving: true });
      this.lastMotion = now; this.settled = false; return;
    }
    if (this.settled || now - this.lastMotion < 400) return;
    this.settled = true;
    this.onEvent({ type: 'motion', moving: false });

    if (this.calibrating) { this.calibrationTick(cur); return; }
    // Things have stopped moving: compare with the reference (the board before this dart).
    const frac = cur.map((g, i) => {
      const r = this.ref[i]; if (!g || !r || r.w !== g.w) return 0;
      const [y0, y1] = this.band(this.cams[i], g);
      return changed(r, g, 30, y0, y1) / (g.w * Math.max(1, y1 - y0));
    });
    if (frac.some((f) => f > 0.15)) { this.ref = cur; this.empty = cur; this.onEvent({ type: 'takeout' }); return; } // big change: assume darts pulled and board clear

    // Was a dart pulled out (changed pixels went back to the empty board) rather than thrown in?
    let ch = 0, back = 0, stillDarts = 0;
    cur.forEach((g, i) => {
      const r = this.ref[i], e = this.empty[i]; if (!g || !r || !e || r.w !== g.w || e.w !== g.w) return;
      const [y0, y1] = this.band(this.cams[i], g);
      const f = restoredFraction(e, r, g, y0, y1); ch += f.changed; back += f.restored;
      stillDarts += changed(e, g, 30, y0, y1);
    });
    if (ch > 0 && back / ch > 0.6) {
      this.ref = cur;
      const bandPx = cur.reduce((a, g, i) => (g ? a + g.w * Math.max(1, (() => { const [y0, y1] = this.band(this.cams[i], g); return y1 - y0; })()) : a), 0);
      if (stillDarts / Math.max(1, bandPx) < 0.004) { this.empty = cur; this.onEvent({ type: 'takeout' }); } // all darts out
      else this.onEvent({ type: 'removed' });
      return;
    }
    const found = cur.map((g, i) => { const r = this.ref[i]; return g && r && r.w === g.w ? findTip(r, g, this.cams[i].setup) : null; });
    const tips = found.map((t) => t?.u ?? null);
    this.lastTips = tips; this.lastRows = found.map((t) => t?.v ?? null);
    const seen = tips.filter((t) => t !== null).length;
    if (seen === 0) { this.ref = cur; return; } // tiny change (light flicker): adapt
    // Every camera that saw the tip and is calibrated: locate() crosses their lines, or with board-point
    // calibration lets each camera place the dart, and leaves out one that disagrees (e.g. blocked by an earlier dart).
    const seenBy = tips.flatMap((u, i) => (u !== null && this.cams[i].params ? [{ params: this.cams[i].params!, u, v: found[i]?.v }] : []));
    let p = locate(seenBy);
    // Only one camera saw it: a camera calibrated from board points can place the dart by itself.
    if (!p && seenBy.length === 1 && seenBy[0].v !== null && seenBy[0].v !== undefined) {
      const q = boardPointAt(seenBy[0].params, seenBy[0].u, seenBy[0].v);
      if (q) p = { ...q, spread: 0 };
    }
    this.ref = cur;
    // Where each camera alone puts the dart (board-point calibration only), for the "what the cameras saw" view.
    const rows = found.map((t) => t?.v ?? null);
    const each = tips.map((u, i) => { const c = this.cams[i].params, v = rows[i]; return u !== null && c && v !== null ? boardPointAt(c, u, v) : null; });
    this.onEvent({ type: 'dart', tips, rows, each, x: p?.x, y: p?.y, spread: p?.spread });
  }

  private calibrationTick(cur: (Gray | null)[]) {
    this.ref = cur;
    const frac = cur.map((g, i) => {
      const e = this.empty[i]; if (!g || !e || e.w !== g.w) return 0;
      const [y0, y1] = this.band(this.cams[i], g);
      return changed(e, g, 30, y0, y1) / (g.w * Math.max(1, y1 - y0));
    });
    if (frac.every((f) => f < 0.0015)) { this.onEvent({ type: 'takeout' }); return; } // board empty again
    if (frac.some((f) => f > 0.12)) return; // someone is still in front of a camera: wait
    const found = cur.map((g, i) => { const e = this.empty[i]; return g && e && e.w === g.w ? findTip(e, g, this.cams[i].setup) : null; });
    const tips = found.map((t) => t?.u ?? null), rows = found.map((t) => t?.v ?? null);
    this.lastTips = tips; this.lastRows = rows;
    if (tips.every((t) => t === null)) return;
    this.onEvent({ type: 'dart', tips, rows });
  }
}
