import { useEffect, useState } from 'react';
import { getAppKey, setAppKey, stravaConnectUrl, stravaDisconnect, stravaStatus, type StravaStatus } from '../strava';

/** Settings panel: app key, and connect/disconnect Strava. */
export function StravaPanel({ onStatus }: { onStatus: (s: StravaStatus | null) => void }) {
  const [key, setKey] = useState(getAppKey());
  const [status, setStatus] = useState<StravaStatus | null>(null);
  const [msg, setMsg] = useState('');

  const refresh = async () => {
    if (!getAppKey()) { setStatus(null); onStatus(null); return; }
    try { const s = await stravaStatus(); setStatus(s); onStatus(s); setMsg(''); }
    catch (e) { setStatus(null); onStatus(null); setMsg((e as Error).message); }
  };

  useEffect(() => {
    const p = new URLSearchParams(location.search).get('strava');
    if (p) {
      setMsg({ connected: 'Strava connected.', denied: 'Strava sign-in was cancelled.', expired: 'Sign-in took too long, try again.', noscope: 'Please tick "Upload your activities" when connecting.' }[p] ?? '');
      history.replaceState(null, '', location.pathname);
    }
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="panel strava">
      <strong>Strava</strong>
      {status?.connected ? (
        <span>Connected{status.athlete?.name ? ` as ${status.athlete.name}` : ''}. Rides can be uploaded after you finish or pause. <button className="secondary" onClick={async () => { await stravaDisconnect(); refresh(); }}>Disconnect</button></span>
      ) : status && !status.configured ? (
        <span>The server has no Strava app details yet (see docs/strava.md).</span>
      ) : status ? (
        <button className="strava-connect" onClick={async () => {
          try { location.href = (await stravaConnectUrl()).url; } catch (e) { setMsg((e as Error).message); }
        }}>Connect with Strava</button>
      ) : (
        <span className="key">
          <input type="password" placeholder="App key" value={key} onChange={(e) => setKey(e.target.value)} />
          <button onClick={() => { setAppKey(key); refresh(); }}>Save key</button>
        </span>
      )}
      {msg && <span className="strava-msg">{msg}</span>}
    </section>
  );
}
