import { afterEach, describe, expect, it, vi } from 'vitest';
import { DartEngine, type EngineEvent } from '../darts/engine';
import type { Gray } from '../darts/detect';
import type { CamFeed } from '../darts/cameras';

const W = 160, H = 90;
const board = (): Gray => ({ w: W, h: H, data: new Uint8Array(W * H).fill(100) });
const withDart = (g: Gray, x0: number): Gray => { const d = { ...g, data: g.data.slice() }; for (let y = 25; y <= 55; y++) for (const o of [-1, 0, 1]) d.data[y * W + x0 + o] = 20; return d; };

describe('dart engine', () => {
  afterEach(() => vi.useRealTimers());
  it('scores a thrown dart, ignores a pulled one, and spots the board being cleared', () => {
    vi.useFakeTimers();
    let frame = board();
    const feeds = [0, 1].map(() => ({ grab: () => frame }) as unknown as CamFeed);
    const e = new DartEngine(feeds.map((feed) => ({ feed, setup: { surfaceY: 55 / H, band: 0.5, up: true } })));
    const events: EngineEvent['type'][] = [];
    e.onEvent = (ev) => { if (ev.type !== 'motion') events.push(ev.type); };
    e.resetReference();
    const tick = () => (e as unknown as { tick(): void }).tick();
    const settle = () => { tick(); vi.advanceTimersByTime(500); tick(); tick(); };
    frame = withDart(frame, 60); settle();
    frame = withDart(frame, 100); settle();
    expect(events).toEqual(['dart', 'dart']);
    frame = withDart(board(), 100); settle(); // first dart pulled out
    expect(events.at(-1)).toBe('removed');
    frame = board(); settle(); // second dart pulled out: board empty
    expect(events.at(-1)).toBe('takeout');
    expect(events.filter((x) => x === 'dart').length).toBe(2);
  });

  it('in calibration, measures again once the hand has gone', () => {
    vi.useFakeTimers();
    let frame = board();
    const feeds = [0, 1].map(() => ({ grab: () => frame }) as unknown as CamFeed);
    const e = new DartEngine(feeds.map((feed) => ({ feed, setup: { surfaceY: 55 / H, band: 0.5, up: true } })));
    e.calibrating = true;
    const got: EngineEvent[] = [];
    e.onEvent = (ev) => { if (ev.type !== 'motion') got.push(ev); };
    e.resetReference();
    const tick = () => (e as unknown as { tick(): void }).tick();
    const settle = () => { tick(); vi.advanceTimersByTime(500); tick(); tick(); };
    // Dart at x=60 with a hand (a blob) still holding it, off to the right.
    const hand = withDart(board(), 60); for (let y = 25; y <= 40; y++) for (let x = 62; x < 80; x++) hand.data[y * W + x] = 200;
    frame = hand; settle();
    frame = withDart(board(), 60); settle();
    const darts = got.filter((g) => g.type === 'dart') as Extract<EngineEvent, { type: 'dart' }>[];
    expect(darts.length).toBe(2);
    expect(Math.abs(darts[1].tips[0]! - 60)).toBeLessThan(1);
    frame = board(); settle();
    expect(got.at(-1)!.type).toBe('takeout');
  });
});
