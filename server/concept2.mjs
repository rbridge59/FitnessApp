// Concept2 Logbook helpers: OAuth (authorization code + refresh) and posting a rowing result.
// API docs: https://log.concept2.com/developers/documentation
// New apps must be built against the dev server (log-dev.concept2.com) until Concept2 approves them,
// so the server address is a setting (C2_SERVER).

export function authorizeUrl({ server, clientId, redirectUri, state }) {
  const u = new URL(`${server}/oauth/authorize`);
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('scope', 'user:read,results:write');
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  return u.toString();
}

async function tokenRequest(fetchFn, server, params) {
  const res = await fetchFn(`${server}/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  if (!res.ok) throw new Error(`Concept2 sign-in failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return { accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: Math.floor(Date.now() / 1000) + (j.expires_in ?? 3600) };
}

export function exchangeCode(fetchFn, { server, clientId, clientSecret, code, redirectUri }) {
  return tokenRequest(fetchFn, server, { client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: redirectUri, scope: 'user:read,results:write' });
}

export async function freshTokens(fetchFn, tokens, { server, clientId, clientSecret }, nowSec = Date.now() / 1000) {
  if (tokens.expiresAt - nowSec > 300) return tokens;
  const t = await tokenRequest(fetchFn, server, { client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: tokens.refreshToken, scope: 'user:read,results:write' });
  return { ...tokens, ...t };
}

const headers = (token) => ({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.c2logbook.v1+json', 'Content-Type': 'application/json' });

export async function whoAmI(fetchFn, server, token) {
  const res = await fetchFn(`${server}/api/users/me`, { headers: headers(token) });
  if (!res.ok) return null;
  const j = (await res.json()).data ?? {};
  return { id: j.id, name: [j.first_name, j.last_name].filter(Boolean).join(' ') || j.username || '' };
}

const pad = (n) => String(n).padStart(2, '0');
/** Concept2 wants local wall-clock time "yyyy-mm-dd hh:mm:ss" at the END of the workout, plus a timezone. */
export function c2Date(endMs, timeZone = 'Europe/London') {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(endMs)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

/**
 * Build a Logbook result from a finished row.
 * row: { start (ISO), durationS, distanceM, strokes?, avgSpm?, kcal?, avgHr?, maxHr?, name?, weightClass?, timezone?,
 *        stream?: { t: number[] (s), d: number[] (m), spm?: (number|null)[], hr?: (number|null)[] } }
 */
export function buildResult(row) {
  const tz = row.timezone || 'Europe/London';
  const endMs = Date.parse(row.start) + row.durationS * 1000;
  const r = {
    type: 'rower',
    date: c2Date(endMs, tz),
    timezone: tz,
    distance: Math.round(row.distanceM),
    time: Math.round(row.durationS * 10),
    weight_class: row.weightClass === 'L' ? 'L' : 'H',
    workout_type: 'JustRow',
    comments: row.name ? `${row.name} (Pulse)` : 'Rowed with Pulse',
  };
  if (row.avgSpm) r.stroke_rate = Math.round(row.avgSpm);
  if (row.strokes) r.stroke_count = Math.round(row.strokes);
  if (row.kcal) r.calories_total = Math.round(row.kcal);
  if (row.avgHr) r.heart_rate = { average: Math.round(row.avgHr), ...(row.maxHr ? { max: Math.round(row.maxHr) } : {}) };
  const s = row.stream;
  if (s?.t?.length > 1) {
    const out = [];
    for (let i = 1; i < s.t.length; i++) {
      const dt = s.t[i] - s.t[i - 1], dd = s.d[i] - s.d[i - 1];
      const p = dd > 0.2 ? Math.round(((dt / dd) * 500) * 10) : undefined;
      out.push({ t: Math.round(s.t[i] * 10), d: Math.round(s.d[i] * 10), ...(p && p < 6000 ? { p } : {}), ...(s.spm?.[i] ? { spm: Math.round(s.spm[i]) } : {}), ...(s.hr?.[i] ? { hr: Math.round(s.hr[i]) } : {}) });
    }
    r.stroke_data = out;
  }
  return r;
}

export async function postResult(fetchFn, server, token, result) {
  const res = await fetchFn(`${server}/api/users/me/results`, { method: 'POST', headers: headers(token), body: JSON.stringify(result) });
  const text = await res.text();
  if (!res.ok) throw new Error(`Concept2 Logbook refused the row (${res.status}): ${text.slice(0, 300)}`);
  const id = JSON.parse(text)?.data?.id;
  return { id, url: `${server}/log` };
}
