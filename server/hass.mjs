// Read-only access to health sensors in Home Assistant. The token stays on the server,
// and only sensors from the health integrations can be read.
export const HEALTH_ENTITY = /^sensor\.([a-z0-9_]*garmin_connect[a-z0-9_]*|[a-z0-9_]*withings[a-z0-9_]*|apple_[a-z0-9_]+)$/;

export function sourceOf(id) {
  if (id.includes('garmin_connect')) return 'garmin';
  if (id.includes('withings')) return 'withings';
  return 'apple';
}

/** Trim Home Assistant's state objects to what the dashboard needs. */
export function compactStates(states) {
  return states
    .filter((s) => HEALTH_ENTITY.test(s.entity_id))
    .map((s) => ({
      id: s.entity_id,
      name: String(s.attributes?.friendly_name ?? s.entity_id).replace(/^(Garmin Connect|Withings|Apple)\s+/i, ''),
      source: sourceOf(s.entity_id),
      state: s.state,
      unit: s.attributes?.unit_of_measurement ?? '',
      updated: s.last_updated ?? s.last_changed,
    }));
}

export function makeHass({ url, token, fetchImpl = fetch }) {
  const base = String(url ?? '').replace(/\/+$/, '');
  const configured = Boolean(base && token);
  let cache = { at: 0, data: null };
  async function call(path) {
    if (!configured) throw Object.assign(new Error('Home Assistant is not set up on the server yet (HASS_URL and HASS_TOKEN in .env).'), { status: 503 });
    const res = await fetchImpl(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (res.status === 401) throw Object.assign(new Error('Home Assistant rejected the token. Make a new long-lived token and put it in HASS_TOKEN.'), { status: 502 });
    if (!res.ok) throw Object.assign(new Error(`Home Assistant error ${res.status}`), { status: 502 });
    return res.json();
  }
  return {
    configured,
    async states() {
      if (cache.data && Date.now() - cache.at < 60_000) return cache.data;
      const data = compactStates(await call('/api/states'));
      cache = { at: Date.now(), data };
      return data;
    },
    /** Numeric history for up to 12 health sensors over the last `days` days. */
    async history(ids, days) {
      const ok = ids.filter((id) => HEALTH_ENTITY.test(id)).slice(0, 12);
      if (!ok.length) return {};
      const d = Math.min(365, Math.max(1, Math.round(days)));
      const start = new Date(Date.now() - d * 86400_000).toISOString();
      const raw = await call(`/api/history/period/${encodeURIComponent(start)}?filter_entity_id=${ok.join(',')}&minimal_response&no_attributes`);
      const out = {};
      for (const series of raw) {
        if (!series.length) continue;
        const id = series[0].entity_id;
        out[id] = series.map((p) => [Date.parse(p.last_changed ?? p.last_updated), Number(p.state)]).filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v));
      }
      return out;
    },
  };
}
