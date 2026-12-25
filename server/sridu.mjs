// Reads finished darts matches from a self-hosted Sridu (https://sridu.com) on the home network.
// Sridu keeps the matches of every browser in one JSON file, data/players.json. This only ever reads it.

const MAX_BYTES = 64 * 1024 * 1024; // Sridu's own limit for the file
const num = (v) => (Number.isFinite(v) ? v : 0);
const text = (v, max = 60) => (typeof v === 'string' ? v.slice(0, max) : '');
const round = (v, dp) => Math.round(v * 10 ** dp) / 10 ** dp;
const per3 = (points, darts, dp) => (darts > 0 ? round((points / darts) * 3, dp) : null);

/** The address people open. Browsers only allow cameras over https, which Sridu's home setup serves on port 8443. */
export function openUrl(base) {
  const u = new URL(base);
  if (u.protocol === 'http:' && u.port === '8090') { u.protocol = 'https:'; u.port = '8443'; }
  return u.href;
}

/** Recent matches and per-player totals from Sridu's file. Unfinished matches are listed but not counted. */
export function summarise(data, { limit = 20 } = {}) {
  const history = (Array.isArray(data?.history) ? data.history : [])
    .filter((m) => m && Number.isFinite(m.date) && m.date > 0 && m.date < 8.64e15 && Array.isArray(m.players))
    .sort((a, b) => b.date - a.date);
  const people = new Map();
  const matches = history.map((m) => {
    const type = text(m.type, 20), winner = m.aborted ? '' : text(m.winner);
    const list = m.players.filter((p) => p && typeof p === 'object');
    const players = list.map((p) => ({
      name: text(p.name), bot: !!p.bot, darts: num(p.darts),
      average: type === 'x01' ? per3(num(p.scored), num(p.darts), 1) : null,
      marks: type === 'cricket' ? per3(num(p.marks), num(p.darts), 2) : null,
      score: Number.isFinite(p.score) ? p.score : null,
    }));
    if (!m.aborted) for (const p of list) {
      // Bots, teams and online opponents aren't players of this board.
      if (p.bot || p.remote || p.members || !text(p.name)) continue;
      const id = text(p.pid) || text(p.name);
      if (!people.has(id)) people.set(id, { name: text(p.name), games: 0, against: 0, wins: 0, darts: 0, scored: 0, x01Darts: 0, marks: 0, cricketDarts: 0, t180: 0, bestCheckout: 0, bestLeg: null });
      const s = people.get(id); // newest match first, so the name is the latest one
      s.games++; s.darts += num(p.darts);
      if (list.length > 1) { s.against++; if (winner && winner === text(p.name)) s.wins++; }
      if (type === 'x01') {
        s.scored += num(p.scored); s.x01Darts += num(p.darts); s.t180 += num(p.t180);
        s.bestCheckout = Math.max(s.bestCheckout, num(p.bestCo));
        if (num(p.bestLeg) > 0) s.bestLeg = Math.min(s.bestLeg ?? Infinity, p.bestLeg);
      }
      // Mickey Mouse cricket marks doubles and trebles too, so it doesn't compare.
      if (type === 'cricket' && !m.variant) { s.marks += num(p.marks); s.cricketDarts += num(p.darts); }
    }
    return { date: m.date, type, title: text(m.title) || type, winner, unfinished: !!m.aborted, players };
  });
  return {
    total: matches.length,
    matches: matches.slice(0, limit),
    players: [...people.values()].sort((a, b) => b.games - a.games).map(({ scored, x01Darts, marks, cricketDarts, ...s }) => (
      { ...s, average: per3(scored, x01Darts, 1), marks: per3(marks, cricketDarts, 2) })),
  };
}

/** Client for one Sridu server. An empty url means it isn't set up. */
export function makeSridu({ url = '', fetchImpl = fetch } = {}) {
  let base = null;
  try { const u = new URL(url); if (/^https?:$/.test(u.protocol)) base = u.href.replace(/\/*$/, '/'); } catch { /* not set up */ }
  return {
    configured: !!base,
    async summary() {
      const fail = (m) => Object.assign(new Error(m), { status: 502 });
      let res;
      try { res = await fetchImpl(new URL('data/players.json', base), { signal: AbortSignal.timeout(8000) }); }
      catch { throw fail("Can't reach Sridu. Check that it's running and that its address in Settings > Connections is right."); }
      // The file only exists once someone has opened Sridu.
      if (res.status === 404) return summarise(null);
      if (!res.ok) throw fail(`Sridu answered with an error (${res.status}).`);
      if (Number(res.headers.get('content-length')) > MAX_BYTES) throw fail("Sridu's match file is too big to read.");
      const data = await res.json().catch(() => null);
      if (data?.app !== 'sridu-data') throw fail("That address doesn't look like a Sridu server with its data folder on.");
      return summarise(data);
    },
    openUrl: base ? openUrl(base) : null,
  };
}
