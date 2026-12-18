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
  async function call(path, body) {
    if (!configured) throw Object.assign(new Error('Home Assistant is not set up on the server yet (HASS_URL and HASS_TOKEN in .env).'), { status: 503 });
    const res = await fetchImpl(`${base}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
    });
    if (res.status === 401) throw Object.assign(new Error('Home Assistant rejected the token. Make a new long-lived token and put it in HASS_TOKEN.'), { status: 502 });
    if (!res.ok) throw Object.assign(new Error(`Home Assistant error ${res.status}`), { status: 502 });
    return res.json();
  }
  return {
    configured,
    /** Notification services (e.g. mobile_app_russells_iphone). */
    async notifyServices() {
      const all = await call('/api/services');
      return Object.keys(all.find((d) => d.domain === 'notify')?.services ?? {}).filter((n) => n !== 'notify' && n !== 'send_message' && n !== 'persistent_notification').sort();
    },
    /** Phones registered with the Home Assistant app: name, model and when each last reported. */
    async phones() {
      const services = await this.notifyServices();
      let devices = [];
      try {
        const tpl = "{% set ns = namespace(out=[]) %}{% for e in integration_entities('mobile_app') %}{% set d = device_id(e) %}{% if d %}{% set ns.out = ns.out + [[d, device_attr(d,'name_by_user') or device_attr(d,'name'), device_attr(d,'name'), device_attr(d,'model'), (states[e].last_reported or states[e].last_updated) | string if states[e] else '']] %}{% endif %}{% endfor %}{{ ns.out | tojson }}";
        const res = await fetchImpl(`${base}/api/template`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ template: tpl }), signal: AbortSignal.timeout(15000) });
        if (res.ok) {
          const byId = new Map();
          for (const [id, label, name, model, seen] of JSON.parse(await res.text())) {
            const d = byId.get(id) ?? { label, name, model, lastSeen: '' };
            if (seen && seen > d.lastSeen) d.lastSeen = seen;
            byId.set(id, d);
          }
          devices = [...byId.values()];
        }
      } catch { /* fall back to bare service names */ }
      const toIso = (t) => { const x = new Date(String(t).replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')); return Number.isNaN(+x) ? null : x.toISOString(); };
      const slug = (x) => String(x ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      return services.map((service) => {
        const d = devices.find((x) => `mobile_app_${slug(x.name)}` === service || `mobile_app_${slug(x.label)}` === service);
        return { service, label: d?.label ?? service.replace(/^mobile_app_/, '').replace(/_/g, ' '), model: d?.model ?? null, lastSeen: d?.lastSeen ? toIso(d.lastSeen) : null, phone: service.startsWith('mobile_app_') };
      }).sort((a, b) => (b.phone - a.phone) || String(b.lastSeen ?? '').localeCompare(String(a.lastSeen ?? '')));
    },
    /** Send a notification through one notify service only (the service name is checked first). */
    // If the chosen service has gone (renaming the phone in the HA app renames it), use the phone seen most recently.
    async notify(service, title, message) {
      if (!/^[a-z0-9_]+$/.test(String(service))) throw Object.assign(new Error('Bad notify service'), { status: 400 });
      let use = service;
      if (!(await this.notifyServices()).includes(service)) {
        const p = (await this.phones()).find((x) => x.phone && x.lastSeen);
        if (!p) throw new Error(`notify.${service} no longer exists in Home Assistant. Pick your phone again in Settings.`);
        use = p.service;
        console.log(`notify.${service} is gone; sent to notify.${use} instead`);
      }
      await call(`/api/services/notify/${use}`, { title, message });
      return use;
    },
    async states() {
      if (cache.data && Date.now() - cache.at < 60_000) return cache.data;
      const data = compactStates(await call('/api/states'));
      cache = { at: Date.now(), data };
      return data;
    },
    /** One health sensor's attributes (e.g. the Garmin activity list). */
    async attributes(id) {
      if (!HEALTH_ENTITY.test(id)) throw Object.assign(new Error('Not a health sensor'), { status: 400 });
      const s = await call(`/api/states/${id}`);
      return s?.attributes ?? {};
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
