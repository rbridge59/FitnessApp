import { describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain JS server module
import { makeAuth, hashPassword, checkPassword, parseCookies } from '../../server/auth.mjs';

describe('accounts', () => {
  it('hashes and checks passwords', async () => {
    const h = await hashPassword('correct horse');
    expect(h).not.toContain('correct horse');
    expect(await checkPassword('correct horse', h)).toBe(true);
    expect(await checkPassword('wrong horse', h)).toBe(false);
  });

  it('creates accounts, keeps an admin and runs sessions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'auth-'));
    const auth = makeAuth(dir, false);
    const admin = await auth.create({ email: 'A@Ex.com', name: 'A', password: 'password1', role: 'admin' });
    expect(admin.email).toBe('a@ex.com');
    await expect(auth.create({ email: 'a@ex.com', password: 'password1' })).rejects.toThrow(/already/);
    await expect(auth.create({ email: 'b@ex.com', password: 'short' })).rejects.toThrow(/8 characters/);
    const b = await auth.create({ email: 'b@ex.com', name: 'B', password: 'password2' });
    expect(b.role).toBe('member');
    await expect(auth.update(admin.id, { role: 'member' })).rejects.toThrow(/admin/);
    await expect(auth.remove(admin.id)).rejects.toThrow(/admin/);
    expect(auth.publicUser(b)).not.toHaveProperty('pw');

    const headers: Record<string, string> = {};
    const res = { setHeader: (k: string, v: string) => { headers[k] = v; } };
    await auth.startSession(res, b.id);
    const token = parseCookies(headers['Set-Cookie']).fs_session;
    expect(headers['Set-Cookie']).toMatch(/HttpOnly/);
    expect((await auth.userFrom({ headers: { cookie: `fs_session=${token}` } }))?.id).toBe(b.id);
    expect(await auth.userFrom({ headers: { cookie: 'fs_session=nope' } })).toBeNull();
    // A password reset signs them out everywhere.
    await auth.update(b.id, { password: 'password3' });
    expect(await auth.userFrom({ headers: { cookie: `fs_session=${token}` } })).toBeNull();
  });
});
