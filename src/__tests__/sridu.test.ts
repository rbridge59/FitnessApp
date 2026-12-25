import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module from the server
import { makeSridu, openUrl, summarise } from '../../server/sridu.mjs';

const x01 = (name: string, scored: number, darts: number, extra = {}) => ({ name, pid: `id-${name}`, scored, darts, legs: 1, t180: 0, bestCo: 0, bestLeg: null, ...extra });
const file = {
  app: 'sridu-data', v: 1, history: [
    { date: 1000, type: 'x01', title: '501', winner: 'Russ', aborted: false, players: [x01('Russ', 501, 30, { t180: 1, bestCo: 40, bestLeg: 30 }), x01('Bot', 400, 30, { bot: true })], hits: { Russ: [1, 2] } },
    { date: 3000, type: 'cricket', title: 'Cricket', winner: 'Sam', aborted: false, players: [{ ...x01('Russell', 0, 30), pid: 'id-Russ', marks: 20 }, { ...x01('Sam', 0, 30), marks: 30 }] },
    { date: 2000, type: 'x01', title: '501', winner: '', aborted: true, players: [x01('Russ', 10, 30)] },
    { date: 4000, type: 'x01', title: '501', winner: 'Russell', aborted: false, players: [{ ...x01('Russell', 501, 15, { bestCo: 100, bestLeg: 15 }), pid: 'id-Russ' }] },
    null, { date: 'x', players: [] }, { date: 5 },
  ],
};

describe('Sridu matches', () => {
  it('lists matches newest first, without dart positions', () => {
    const s = summarise(file);
    expect(s.total).toBe(4);
    expect(s.matches.map((m: { date: number }) => m.date)).toEqual([4000, 3000, 2000, 1000]);
    expect(s.matches[2]).toMatchObject({ unfinished: true, winner: '' });
    expect(s.matches[3].players[0]).toMatchObject({ name: 'Russ', average: 50.1 });
    expect(JSON.stringify(s)).not.toContain('hits');
  });
  it('adds up each person by profile, leaving out bots and unfinished matches', () => {
    const { players } = summarise(file);
    expect(players.map((p: { name: string }) => p.name)).toEqual(['Russell', 'Sam']);
    // 1002 points with 45 darts; the solo match isn't a win against anyone
    expect(players[0]).toMatchObject({ games: 3, against: 2, wins: 1, average: 66.8, marks: 2, t180: 1, bestCheckout: 100, bestLeg: 15 });
  });
  it('opens the https address, which the cameras need', () => {
    expect(openUrl('http://192.168.0.231:8090/')).toBe('https://192.168.0.231:8443/');
    expect(openUrl('https://darts.home/')).toBe('https://darts.home/');
  });
  it('copes with no address, no matches yet, a wrong server and one that is off', async () => {
    expect(makeSridu({ url: '' }).configured).toBe(false);
    expect(makeSridu({ url: 'file:///etc/passwd' }).configured).toBe(false);
    const at = (fetchImpl: unknown) => makeSridu({ url: 'http://x:8090', fetchImpl }).summary();
    let asked = '';
    expect(await at(async (u: URL) => { asked = String(u); return new Response('', { status: 404 }); })).toMatchObject({ total: 0, players: [] });
    expect(asked).toBe('http://x:8090/data/players.json');
    await expect(at(async () => new Response('<html>'))).rejects.toThrow(/doesn't look like/);
    await expect(at(async () => { throw new Error('refused'); })).rejects.toThrow(/Can't reach Sridu/);
  });
});
