import { describe, expect, it } from 'vitest';
import { COAST, coastRoute, inland, river, RIVER, shoreZ, zoneAt } from '../sim/coast';
import { elevationAt, gradeAt } from '../sim/route';
import { loadWorldRoute, MAP_ROUTES, WORLD_ROUTES } from '../sim/worldRoutes';
import { buildRoad, heightAt, nearest, roadPlace } from '../ui/world/terrain';

describe('British coast route', () => {
  const route = coastRoute(), road = buildRoad(route);

  it('is a loop of about 8.4 km with a real climb and sensible gradients', () => {
    expect(route.lengthM).toBeGreaterThan(8300); expect(route.lengthM).toBeLessThan(8550);
    const eles = Array.from({ length: 840 }, (_, i) => elevationAt(route, i * 10)), grades = eles.map((_, i) => gradeAt(route, i * 10));
    expect(Math.max(...eles) - Math.min(...eles)).toBeGreaterThan(50);
    expect(Math.max(...grades.map(Math.abs))).toBeLessThan(12);
  });

  it('joins up at the start line without a gap or a step', () => {
    const a = roadPlace(road, 0).pos, b = roadPlace(road, route.lengthM).pos;
    expect(a.distanceTo(b)).toBeLessThan(0.1);
    for (let i = 1; i < road.n; i++) expect(Math.hypot(road.xs[i] - road.xs[i - 1], road.zs[i] - road.zs[i - 1])).toBeLessThan(8);
  });

  it('keeps the road on dry land, with the ground just below the tarmac', () => {
    for (let i = 0; i < road.n; i += 3) {
      const d = i * road.step, x = road.xs[i], z = road.zs[i];
      expect(road.ys[i]).toBeGreaterThan(2); expect(inland(x, z)).toBeGreaterThan(5);
      if (COAST.bridges.some((b) => Math.abs(b.d - d) < 90)) continue;
      expect(heightAt(road, x, z).h).toBeLessThan(road.ys[i]); expect(heightAt(road, x, z).h).toBeGreaterThan(road.ys[i] - 1);
    }
  });

  it('has the sea beyond the shore and the river passing under both bridges', () => {
    for (let x = -400; x < 3200; x += 150) expect(heightAt(road, x, shoreZ(x) + 120).h).toBeLessThan(-3);
    for (const b of COAST.bridges) { const p = roadPlace(road, b.d).pos, w = river(p.x, p.z); expect(w.dist).toBeLessThan(8); expect(p.y - w.level).toBeGreaterThan(1.5); }
    for (const p of RIVER.slice(1, -1)) expect(heightAt(road, p.x, p.z).h).toBeLessThan(p.level);
  });

  it('names the scenery all the way round, across the start line too', () => {
    expect(zoneAt(100)).toBe('village'); expect(zoneAt(COAST.lengthM - 100)).toBe('village'); expect(zoneAt(600)).toBe('beach'); expect(zoneAt(2300)).toBe('cliffs'); expect(zoneAt(4400)).toBe('woods');
    expect(zoneAt(600 + COAST.lengthM)).toBe('beach');
  });

  it('is offered first, needs no server, and stays out of the rowing list', async () => {
    expect(WORLD_ROUTES[0].id).toBe('british-coast'); expect(MAP_ROUTES.some((r) => r.id === 'british-coast')).toBe(false);
    expect((await loadWorldRoute('british-coast')).world).toBe('coast');
  });

  it('finds the nearest bit of road', () => {
    const p = roadPlace(road, 3000).pos, n = nearest(road, p.x, p.z);
    expect(n.dist).toBeLessThan(2.1); expect(Math.abs(n.i * road.step - 3000)).toBeLessThan(5);
  });
});
