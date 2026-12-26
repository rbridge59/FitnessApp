import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THAMES, thamesRoute } from '../sim/thames';
import { laneRoom } from '../sim/thamesLanes';
import { loadWorldRoute, ROW_ROUTES } from '../sim/worldRoutes';
import { readCity } from '../ui/world/ultra/city';
import { strokeAt } from '../ui/world/ultra/people';
import { MOORING_CLEAR, moorings, offLine, wet } from '../ui/world/ultra/london';
import { buildRoad, roadPlace } from '../ui/world/terrain';

describe('Thames rowing route', () => {
  const route = thamesRoute(), road = buildRoad(route);

  it('is a flat 10 km loop that joins up', () => {
    expect(route.lengthM).toBe(10000); expect(route.ascentM).toBe(0);
    expect(roadPlace(road, 0).pos.distanceTo(roadPlace(road, 10000).pos)).toBeLessThan(0.1);
  });

  it('stays in the river, well clear of the banks and every bridge pier', () => {
    for (let d = 0; d < 10000; d += 25) {
      const { pos } = roadPlace(road, d); expect(wet(pos.x, pos.z, 30)).toBe(true);
      for (const b of THAMES.bridges) for (const p of b.piers) expect(Math.hypot(p.x - pos.x, p.z - pos.z)).toBeGreaterThan(12);
    }
  });

  it('keeps moored boats and floating piers out of every rowing lane', () => {
    const boats = moorings(); expect(boats.length).toBeGreaterThan(15);
    for (const b of boats) expect(offLine(b.x, b.z)).toBeGreaterThanOrEqual(MOORING_CLEAR);
    for (const o of THAMES.piers) for (const q of o) expect(offLine(q.x, q.z)).toBeGreaterThan(15); // outer lane plus an oar
  });

  it('keeps the oars of boats in the outer lanes off every bridge pier', () => {
    // How far each bridge's piers reach along the bridge and across it, as drawn in london.ts.
    const along: Record<string, number> = { lambeth: 1.8, westminster: 1.6, waterloo: 2.2, blackfriars: 2.1, blackfriars_rail: 2.1, southwark: 2, london: 3.25, tower: 10.4, hungerford: 2.3, cannon_street: 1.9, millennium: 4.7 }, across: Record<string, number> = { tower: 23, hungerford: 5, blackfriars_rail: 18 };
    for (const b of THAMES.bridges) {
      const L = Math.hypot(b.right.x - b.left.x, b.right.z - b.left.z), ux = (b.right.x - b.left.x) / L, uz = (b.right.z - b.left.z) / L;
      THAMES.line.forEach((p, i) => { for (const q of b.piers) {
        const rx = p.x - q.x, rz = p.z - q.z, gap = Math.hypot(Math.max(0, Math.abs(rx * ux + rz * uz) - along[b.key]), Math.max(0, Math.abs(rz * ux - rx * uz) - (across[b.key] ?? b.width / 2 + 2)));
        expect(gap, `${b.key} at ${i * 10} m`).toBeGreaterThan(laneRoom(i * 10) + 2.7);
      } });
    }
  });

  it('goes under every bridge from Westminster to Tower Bridge twice, in order', () => {
    const under = THAMES.bridges.filter((b) => b.key !== 'lambeth'); expect(under).toHaveLength(10);
    const down = under.map((b) => b.passedAt[0]), up = under.map((b) => b.passedAt[1]);
    expect(down).toEqual([...down].sort((a, b) => a - b)); expect(up).toEqual([...up].sort((a, b) => b - a));
  });

  it('is first in the rowing list and loads without the server', async () => {
    expect(ROW_ROUTES[0].id).toBe('thames-london'); expect((await loadWorldRoute('thames-london')).world).toBe('thames');
  });

  it('has a readable city file', () => {
    const f = readFileSync('public/models/london.bin'), city = readCity(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer);
    expect(city.solids.length).toBeGreaterThan(5000); expect(city.trees.length).toBeGreaterThan(1000); expect(Math.max(...city.solids.map((s) => s.top))).toBeGreaterThan(300);
    for (const s of city.solids) { expect(s.style).toBeLessThan(6); expect(s.roof).toBeLessThan(8); expect(s.rings[0].length).toBeGreaterThan(2); }
  });

  it('rows legs, back, then arms, with the blade in the water only on the drive', () => {
    const a = strokeAt(0.15); expect(a.legs).toBeGreaterThan(a.back); expect(a.back).toBeGreaterThanOrEqual(a.arms); expect(a.lift).toBeLessThan(0.05); expect(strokeAt(0.7).lift).toBeGreaterThan(0.9);
    // Nothing jumps from one moment to the next, including from the end of a stroke to the start of the next.
    for (let i = 0; i < 400; i++) { const p = strokeAt(i / 400), q = strokeAt(((i + 1) % 400) / 400); for (const k of ['legs', 'back', 'arms', 'feather', 'lift'] as const) expect(Math.abs(p[k] - q[k])).toBeLessThan(0.2); }
  });
});
