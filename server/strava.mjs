// Strava helpers: OAuth token exchange/refresh and activity upload.
const API = 'https://www.strava.com';

export function authorizeUrl({ clientId, redirectUri, state }) {
  const u = new URL(`${API}/oauth/authorize`);
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('approval_prompt', 'auto');
  u.searchParams.set('scope', 'read,activity:write');
  u.searchParams.set('state', state);
  return u.toString();
}

async function tokenRequest(fetchFn, params) {
  const res = await fetchFn(`${API}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  if (!res.ok) throw new Error(`Strava token request failed (${res.status}): ${await res.text()}`);
  const j = await res.json();
  return {
    accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: j.expires_at,
    athlete: j.athlete ? { id: j.athlete.id, name: `${j.athlete.firstname ?? ''} ${j.athlete.lastname ?? ''}`.trim() } : undefined,
  };
}

export function exchangeCode(fetchFn, { clientId, clientSecret, code }) {
  return tokenRequest(fetchFn, { client_id: clientId, client_secret: clientSecret, code, grant_type: 'authorization_code' });
}

/** Returns tokens that are valid for at least another 5 minutes, refreshing if needed. */
export async function freshTokens(fetchFn, tokens, { clientId, clientSecret }, nowSec = Date.now() / 1000) {
  if (tokens.expiresAt - nowSec > 300) return tokens;
  const t = await tokenRequest(fetchFn, { client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: tokens.refreshToken });
  return { ...tokens, ...t, athlete: tokens.athlete };
}

/** Upload a FIT file and wait (briefly) for Strava to process it. */
export async function uploadFit(fetchFn, accessToken, { fit, name, externalId }, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const form = new FormData();
  form.set('file', new Blob([fit], { type: 'application/octet-stream' }), `${externalId}.fit`);
  form.set('data_type', 'fit');
  form.set('trainer', '1');
  form.set('external_id', externalId);
  if (name) form.set('name', name);
  const res = await fetchFn(`${API}/api/v3/uploads`, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, body: form });
  if (!res.ok) throw new Error(`Strava upload failed (${res.status}): ${await res.text()}`);
  let up = await res.json();
  for (let i = 0; i < 10 && !up.activity_id && !up.error; i++) {
    await sleep(1500);
    const r = await fetchFn(`${API}/api/v3/uploads/${up.id}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    up = await r.json();
  }
  if (up.error) throw new Error(`Strava rejected the file: ${up.error}`);
  return { activityId: up.activity_id ?? null, url: up.activity_id ? `https://www.strava.com/activities/${up.activity_id}` : null, status: up.status };
}
