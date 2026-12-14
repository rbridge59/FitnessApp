import { describe, expect, it } from 'vitest';
import { packStream, summarise, unpackStream } from '../activity';
import type { Sample } from '../fit/exportFit';

describe('session streams', () => {
  const t0 = Date.UTC(2026, 11, 14, 18, 0, 0);
  const s: Sample[] = Array.from({ length: 120 }, (_, i) => ({ time: new Date(t0 + i * 1000), distance: i * 2.5, speed: 2.5, altitude: 0, heartRate: 120 + (i % 5), ...(i % 2 ? {} : { power: 200 }) }));
  it('packs and unpacks without losing data', () => {
    const p = packStream(s);
    expect(p.cad).toBeUndefined();
    const back = unpackStream(JSON.parse(JSON.stringify(p)));
    expect(back).toHaveLength(120);
    expect(back[3]).toMatchObject({ distance: 7.5, speed: 2.5, heartRate: 123, power: undefined });
    expect(back[4].power).toBe(200);
    expect(back[119].time.getTime()).toBe(t0 + 119000);
  });
  it('summary carries the samples for saving', () => {
    const w = summarise('run', 'Test', s)!;
    expect(w.samples).toHaveLength(120);
    expect(w.distanceM).toBe(298);
  });
});
