import { describe, expect, it } from 'vitest';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain JS server module
import { cleanHandover, makeGame } from '../../server/game.mjs';
// @ts-expect-error plain JS server module
import { als, makeAuth } from '../../server/auth.mjs';
import { gameWorkout } from '../game';
import { BIKE_WORKOUTS } from '../sim/bikeWorkouts';
import { WORKOUTS } from '../sim/workouts';
import { ROW_WORKOUTS } from '../sim/rowWorkouts';

async function setup() {
  const auth = makeAuth(await mkdtemp(join(tmpdir(), 'game-')), false);
  const a = await auth.create({ email: 'a@x.com', name: 'Ann', password: 'password1', role: 'admin' });
  const b = await auth.create({ email: 'b@x.com', name: 'Bob', password: 'password2' });
  const docs: Record<string, any> = {};
  const id = (n: string) => `${als.getStore()?.user?.id}/${n}`;
  const game = makeGame({ auth, als, loadDoc: async (n: string, d: any) => docs[id(n)] ?? d, saveDoc: async (n: string, v: any) => { docs[id(n)] = v; }, jsonBody: async (r: any) => r.body, send: (r: any, status: number, body: any) => { r.status = status; r.body = body; } });
  const call = async (method: string, path: string, who: any, body: any = {}, key?: string) => {
    const res: any = {};
    await als.run(who ?? {}, () => game.handle({ method, body, headers: { 'x-app-key': key } }, res, new URL(path, 'http://x'), who));
    return res;
  };
  return { auth, a, b, docs, call };
}
const hand = { date: '2026-12-26', profile: { riderKg: 80, ftp: 250 }, workouts: [{ id: 'wk-1', kind: 'bike', name: 'Tempo', plan: 'week', steps: [{ label: 'Go', seconds: 60, watts: 200 }] }] };

describe('Pulse Ride rows', () => {
  it('works out a split and stroke rate for every step', () => {
    for (const row of ROW_WORKOUTS.slice(0, 20)) {
      const w = gameWorkout({ row }, { ftp: 200, split2kS: 120 } as never)!;
      expect(w.kind).toBe('row'); expect(w.steps).toHaveLength(row.steps.length);
      for (const s of w.steps) { expect(s.split).toBeGreaterThan(80); expect(s.split).toBeLessThan(260); expect(s.spm).toBeGreaterThan(9); expect(s.seconds).toBeGreaterThan(0); }
    }
  });
});

describe('Pulse Ride link', () => {
  it('swaps a code for a key once, and hands over the profile and workout', async () => {
    const { auth, a, docs, call } = await setup();
    const { code } = (await call('POST', '/api/game/link', { user: a }, hand)).body;
    const r = await call('POST', '/api/game/claim', null, { code });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: 'Ann', date: '2026-12-26', profile: { riderKg: 80, ftp: 250 }, workouts: [{ id: 'wk-1', done: false }] });
    expect((await auth.userFromDeviceKey(r.body.key)).id).toBe(a.id);
    expect((await call('POST', '/api/game/claim', null, { code })).status).toBe(410);
    docs[`${a.id}/plans`] = { week: ['wk-1'] };
    expect((await call('GET', '/api/game/me', { user: a })).body.workouts[0].done).toBe(true);
  });
  it('keeps the same key for the same person and drops it for someone new', async () => {
    const { auth, a, b, call } = await setup();
    const link = async (u: any, key?: string) => (await call('POST', '/api/game/claim', null, { code: (await call('POST', '/api/game/link', { user: u }, hand)).body.code, key })).body.key;
    const k1 = await link(a);
    expect(await link(a, k1)).toBe(k1);
    expect((await auth.findById(a.id)).deviceKeys).toHaveLength(1);
    const k2 = await link(b, k1);
    expect((await auth.userFromDeviceKey(k2)).id).toBe(b.id);
    expect(await auth.userFromDeviceKey(k1)).toBeNull();
    await call('POST', '/api/game/unlink', { user: b }, {}, k2);
    expect(await auth.userFromDeviceKey(k2)).toBeNull();
  });
  it("never links to an account you're only viewing, or without signing in", async () => {
    const { a, b, call } = await setup();
    expect((await call('POST', '/api/game/link', { user: a, viewer: b }, hand)).status).toBe(403);
    expect((await call('POST', '/api/game/link', null, hand)).status).toBe(401);
    expect((await call('POST', '/api/game/link', { owner: true, user: null }, hand)).status).toBe(409);
  });
  it('drops junk', () => {
    const c = cleanHandover({ date: 'x', profile: { ftp: 'abc', riderKg: 9999 }, workouts: [{ id: '../x', kind: 'bike', steps: [{}] }, { id: 'ok', kind: 'run', steps: [{ seconds: 'x', kmh: 900 }] }] });
    expect(c).toMatchObject({ date: null, workouts: [{ id: 'ok', steps: [{ label: 'Step', seconds: 60 }] }] });
    expect(c.profile.ftp).toBeUndefined();
    expect(c.workouts[0].steps[0].kmh).toBeUndefined();
  });
  it('works targets out from your zones', () => {
    const w = gameWorkout({ bike: BIKE_WORKOUTS.find((x) => x.id === 'sweet-spot')! }, { ftp: 200 })!;
    expect(w.steps[0]).toEqual({ label: 'Warm up', seconds: 600, watts: 90, wattsEnd: 140 });
    expect(w.steps[1].watts).toBe(180);
    expect(gameWorkout({ bike: BIKE_WORKOUTS.find((x) => x.ramp)! }, { ftp: 200 })).toBeNull();
    expect(gameWorkout({ run: WORKOUTS[0] }, { ftp: 200 })!.steps[1]).toMatchObject({ seconds: 1200, kmh: 5.2, incline: 1 });
  });
});
