// "Your devices": each person links their own Garmin, Withings and Apple Health (Pulse app; Hume comes
// through Apple Health), so health data doesn't depend on Home Assistant.
import { useEffect, useState } from 'react';
import { api } from '../api';

interface SyncInfo { at: string | null; error?: string | null; sensors: number }
export interface DevicesStatus {
  garmin: SyncInfo & { signIn: 'key' | 'own' | 'server' | null; enabled: boolean };
  withings: SyncInfo & { available: boolean; connected: boolean };
  apple: SyncInfo;
  hass: { allowed: boolean; configured: boolean };
  phoneKeys: { id: string; label: string; created: string; lastUsed: string | null }[];
  accounts: boolean;
}

const ago = (iso: string | null) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 2 ? 'just now' : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

const WITHINGS_MSG: Record<string, string> = {
  connected: 'Withings linked. Your measurements are syncing.',
  denied: 'Withings wasn’t linked (permission not given).',
  expired: 'That Withings link took too long. Try again.',
  failed: 'Withings didn’t accept the link. Try again, or ask your admin to check the Withings client ID and secret.',
};

export function YourDevices({ onMsg }: { onMsg: (m: string) => void }) {
  const [st, setSt] = useState<DevicesStatus | null>(null);
  const [busy, setBusy] = useState('');
  const [newKey, setNewKey] = useState('');
  const load = () => api<DevicesStatus>('/api/devices/status').then(setSt, (e) => onMsg(e.message));
  useEffect(() => {
    void load();
    const w = new URLSearchParams(location.search).get('withings');
    if (w) { onMsg(WITHINGS_MSG[w] ?? w); history.replaceState(null, '', location.pathname + location.hash); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (label: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(label);
    try { await fn(); if (done) onMsg(done); } catch (e) { onMsg((e as Error).message); }
    setBusy(''); await load();
  };
  if (!st) return null;
  const line = (s: SyncInfo) => <span className="muted small">{s.error ? <span className="warn">Last sync failed: {s.error}. </span> : null}Synced {ago(s.at)}{s.sensors ? ` · ${s.sensors} kinds of reading` : ''}</span>;

  return (
    <section className="panel your-devices">
      <h3>Your devices</h3>
      <p className="muted small">Link your own accounts so your sleep, heart rate, steps and body measurements reach the Health page and your scores. Synced every 2 hours.{st.hass.allowed ? ' Home Assistant sensors still show too; your own devices win where both have the same reading.' : ''}</p>

      <div className="device-row">
        <h4>Garmin</h4>
        {!st.garmin.signIn ? <p className="muted small">Add your Garmin API key below (Your Garmin account) first.</p> : <>
          <label className="check"><input type="checkbox" checked={st.garmin.enabled} disabled={!!busy} onChange={(e) => run('garmin', () => api('/api/devices/garmin', { method: 'PUT', body: { enabled: e.target.checked } }))} /> Sync sleep, HRV, resting heart rate, steps, body battery and stress from {st.garmin.signIn === 'key' ? 'Garmin’s official API' : st.garmin.signIn === 'own' ? 'your Garmin account' : 'the server’s Garmin account'}</label>
          {st.garmin.enabled && <div className="row">{line(st.garmin)} <button className="secondary" disabled={!!busy} onClick={() => run('gsync', () => api('/api/devices/sync?source=garmin', { method: 'POST' }), 'Garmin synced.')}>{busy === 'gsync' ? 'Syncing…' : 'Sync now'}</button></div>}
        </>}
      </div>

      <div className="device-row">
        <h4>Withings</h4>
        {!st.withings.available ? <p className="muted small">Not available yet: an admin needs to add the Withings client ID and secret in Connections (free at developer.withings.com).</p>
          : st.withings.connected ? <div className="row wrap">{line(st.withings)}
            <button className="secondary" disabled={!!busy} onClick={() => run('wsync', () => api('/api/devices/sync?source=withings', { method: 'POST' }), 'Withings synced.')}>{busy === 'wsync' ? 'Syncing…' : 'Sync now'}</button>
            <button className="link" disabled={!!busy} onClick={() => run('wun', () => api('/api/withings/disconnect', { method: 'POST' }), 'Withings unlinked.')}>Unlink</button></div>
            : <><p className="muted small">Weight, body composition, blood pressure, sleep and steps from your Withings scales, watch or sleep mat.</p>
              <button className="primary" disabled={!!busy} onClick={() => run('wlink', async () => { const r = await api<{ url: string }>('/api/withings/connect'); location.href = r.url; })}>Link Withings</button></>}
      </div>

      <div className="device-row">
        <h4>Apple Health and Hume</h4>
        <p className="muted small">Sent from the Pulse app on your iPhone whenever you open it. Hume (band and scales) comes through Apple Health: in the Hume app, turn on Apple Health sharing. {st.apple.at ? `Last received ${ago(st.apple.at)}.` : 'Nothing received yet.'}</p>
        {st.accounts ? <>
          <p className="muted small">In Pulse: More → Server, enter this site and a personal phone key.</p>
          <div className="row wrap">
            <button className="secondary" disabled={!!busy} onClick={() => run('key', async () => { const r = await api<{ key: string }>('/api/devices/phone-key', { method: 'POST', body: { label: 'iPhone' } }); setNewKey(r.key); })}>Make a phone key</button>
          </div>
          {newKey && <p className="key-box">Your phone key (shown once): <code>{newKey}</code> <button className="link" onClick={() => { void navigator.clipboard?.writeText(newKey); onMsg('Copied.'); }}>Copy</button></p>}
          {st.phoneKeys.length > 0 && <ul className="small">{st.phoneKeys.map((k) => <li key={k.id}>{k.label}, made {new Date(k.created).toLocaleDateString('en-GB')}{k.lastUsed ? `, used ${ago(k.lastUsed)}` : ', not used yet'} <button className="link" onClick={() => run('kdel', () => api(`/api/devices/phone-key?id=${k.id}`, { method: 'DELETE' }), 'Key removed.')}>Remove</button></li>)}</ul>}
        </> : <p className="muted small">In Pulse: More → Server, enter this site and your app key.</p>}
      </div>
    </section>
  );
}
