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
