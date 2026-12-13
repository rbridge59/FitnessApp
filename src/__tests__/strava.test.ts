import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JS module
import { authorizeUrl, freshTokens, uploadFit } from '../../server/strava.mjs';

const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => body, text: async () => JSON.stringify(body) });

describe('strava', () => {
  it('builds an authorize URL with write scope', () => {
    const u = new URL(authorizeUrl({ clientId: '123', redirectUri: 'https://x/api/strava/callback', state: 's' }));
    expect(u.searchParams.get('scope')).toContain('activity:write');
    expect(u.searchParams.get('state')).toBe('s');
  });

  it('keeps valid tokens and refreshes expiring ones', async () => {
    const fetchFn = vi.fn(async () => json({ access_token: 'new', refresh_token: 'r2', expires_at: 99999 }));
    const t = { accessToken: 'old', refreshToken: 'r1', expiresAt: 10000, athlete: { id: 1, name: 'A' } };
    expect(await freshTokens(fetchFn, t, { clientId: 'c', clientSecret: 's' }, 1000)).toBe(t);
    const r = await freshTokens(fetchFn, t, { clientId: 'c', clientSecret: 's' }, 9900);
    expect(r.accessToken).toBe('new');
    expect(r.athlete.name).toBe('A');
  });

  it('uploads and waits for the activity id', async () => {
    const calls: string[] = [];
    const fetchFn = vi.fn(async (url: string) => {
      calls.push(url);
      return url.endsWith('/uploads') ? json({ id: 7, status: 'processing' }) : json({ id: 7, activity_id: 42, status: 'ready' });
    });
    const r = await uploadFit(fetchFn, 'tok', { fit: new Uint8Array([1, 2]), name: 'Ride', externalId: 'x' }, async () => {});
    expect(r.url).toBe('https://www.strava.com/activities/42');
    expect(calls).toHaveLength(2);
  });

  it('reports Strava processing errors', async () => {
    const fetchFn = vi.fn(async () => json({ id: 7, error: 'duplicate of activity 1' }));
    await expect(uploadFit(fetchFn, 'tok', { fit: new Uint8Array([1]), externalId: 'x' }, async () => {})).rejects.toThrow('duplicate');
  });
});

// @ts-expect-error plain JS module
import { brouterUrl, pointsFromBrouter } from '../../server/routing.mjs';
import routes from '../../server/routes.json';
describe('world routes', () => {
  it('builds a BRouter request with lon,lat pairs', () => {
    expect(brouterUrl([[-0.14, 51.5], [-0.12, 51.5]])).toContain('lonlats=-0.14,51.5|-0.12,51.5');
  });
  it('reads points with elevation from BRouter GeoJSON', () => {
    const pts = pointsFromBrouter({ features: [{ geometry: { coordinates: [[-0.1, 51.5, 20], [-0.11, 51.51, 25.5]] } }] });
    expect(pts[1]).toEqual({ lat: 51.51, lon: -0.11, ele: 25.5 });
  });
  it('has sane waypoints (lon, lat order, unique ids)', () => {
    expect(new Set(routes.map((r) => r.id)).size).toBe(routes.length);
    for (const r of routes) for (const [lon, lat] of r.waypoints) { expect(Math.abs(lat)).toBeLessThan(70); expect(Math.abs(lon)).toBeLessThanOrEqual(180); }
  });
});

// @ts-expect-error plain JS module
import { loadRoute } from '../../server/routing.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
describe('route loading', () => {
  it('retries when the router is busy, then caches', async () => {
    let calls = 0;
    const geo = { features: [{ geometry: { coordinates: [[0, 51, 10], [0.001, 51, 11]] } }] };
    const fetchFn = async () => (++calls < 2 ? { ok: false, status: 500, text: async () => 'busy' } : { ok: true, json: async () => geo });
    const dir = mkdtempSync(join(tmpdir(), 'routes-'));
    const r = await loadRoute({ id: 'x', name: 'X', waypoints: [] }, { dataDir: dir, fetchFn, retryDelayMs: 1 });
    expect(r.points).toHaveLength(2);
    await loadRoute({ id: 'x', name: 'X', waypoints: [] }, { dataDir: dir, fetchFn, retryDelayMs: 1 });
    expect(calls).toBe(2); // second load came from the cache
  });
});
