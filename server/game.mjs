// Links Pulse Ride (the Windows game in game/) to someone's account. The web app opens the game with a
// one-time code; the game swaps it for a personal key of its own, the same kind the iPhone app uses.
import { randomBytes } from 'node:crypto';

const CODE_MS = 10 * 60_000;
const LABEL = 'Pulse Ride';
const num = (v, lo, hi) => (Number.isFinite(Number(v)) && v !== null && Number(v) >= lo && Number(v) <= hi ? Number(v) : undefined);
const text = (v, n) => String(v ?? '').trim().slice(0, n);

const cleanStep = (s) => ({
  label: text(s?.label, 40) || 'Step', seconds: Math.round(num(s?.seconds, 1, 36000) ?? 60),
  watts: num(s?.watts, 0, 2500), wattsEnd: num(s?.wattsEnd, 0, 2500), kmh: num(s?.kmh, 0, 30), incline: num(s?.incline, -5, 40), split: num(s?.split, 60, 400), spm: num(s?.spm, 5, 60),
});

/** What the browser hands over: who you are as an athlete, and today's workouts with targets in real units. */
export function cleanHandover(b) {
  const p = b?.profile ?? {};
  return {
    profile: { riderKg: num(p.riderKg, 25, 250), bikeKg: num(p.bikeKg, 3, 40), ftp: num(p.ftp, 40, 600), thresholdKmh: num(p.thresholdKmh, 3, 25), split2kS: num(p.split2kS, 60, 400) },
    date: /^\d{4}-\d\d-\d\d$/.test(b?.date ?? '') ? b.date : null,
    workouts: (Array.isArray(b?.workouts) ? b.workouts : []).slice(0, 12)
      .filter((w) => ['bike', 'run', 'row'].includes(w?.kind) && Array.isArray(w.steps) && w.steps.length && /^[a-z0-9-]{1,30}$/.test(w.id ?? ''))
      .map((w) => ({ id: w.id, kind: w.kind, name: text(w.name, 80), chosen: !!w.chosen, plan: /^[a-z0-9-]{1,20}$/.test(w.plan ?? '') ? w.plan : null, steps: w.steps.slice(0, 200).map(cleanStep) })),
  };
}

export function makeGame({ auth, als, loadDoc, saveDoc, jsonBody, send }) {
  const codes = new Map(); // one-time code -> { uid, exp }
  const forGame = async (user) => {
    const g = await loadDoc('game', null), plans = await loadDoc('plans', {});
    return { name: user.name, profile: g?.profile ?? {}, date: g?.date ?? null, workouts: (g?.workouts ?? []).map((w) => ({ ...w, done: !!w.plan && (plans[w.plan] ?? []).includes(w.id) })) };
  };
  return {
    /** Returns true if it dealt with the request. */
    async handle(req, res, url, who) {
      if (!url.pathname.startsWith('/api/game')) return false;
      const p = url.pathname;
      if (p === '/api/game/claim' && req.method === 'POST') {
        const b = await jsonBody(req);
        const c = codes.get(String(b.code ?? ''));
        codes.delete(String(b.code ?? ''));
        const user = c && c.exp > Date.now() ? await auth.findById(c.uid) : null;
        if (!user) return send(res, 410, { error: 'That link has run out. Press Play in Pulse Ride in the app again.' }), true;
        // Linked before: keep the key it has. If it was someone else's, theirs is no longer needed on this PC.
        const had = await auth.userFromDeviceKey(b.key).catch(() => null);
        if (had && had.id !== user.id) await auth.removeRawKey(had.id, b.key);
        const key = had?.id === user.id ? b.key : await auth.addDeviceKey(user.id, LABEL);
        return send(res, 200, { key, ...(await als.run({ uid: user.id, user }, () => forGame(user))) }), true;
      }
      if (!who) return send(res, 401, { error: 'Please sign in' }), true;
      if (who.viewer) return send(res, 403, { error: 'Only for your own account' }), true;
      if (!who.user) return send(res, 409, { error: 'Turn on accounts first (Settings > Accounts), so the game knows whose workouts to save.' }), true;
      if (p === '/api/game/me' && req.method === 'GET') return send(res, 200, await forGame(who.user)), true;
      if (p === '/api/game/unlink' && req.method === 'POST') {
        await auth.removeRawKey(who.user.id, req.headers['x-app-key']);
        return send(res, 200, { ok: true }), true;
      }
      if ((p === '/api/game' && req.method === 'PUT') || (p === '/api/game/link' && req.method === 'POST')) {
        await saveDoc('game', cleanHandover(await jsonBody(req, 200_000)));
        if (p === '/api/game') return send(res, 200, { ok: true }), true;
        for (const [k, c] of codes) if (c.exp < Date.now()) codes.delete(k);
        const code = randomBytes(18).toString('base64url');
        codes.set(code, { uid: who.user.id, exp: Date.now() + CODE_MS });
        return send(res, 200, { code }), true;
      }
      return send(res, 404, { error: 'Not found' }), true;
    },
  };
}
