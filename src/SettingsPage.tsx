// Settings: profile, your devices (Garmin, Withings, Apple Health), phone alerts through Home Assistant, voice commands, data export, app key.
import { useEffect, useState } from 'react';
import { api, download, outboxSize, flushOutbox, type Profile } from './api';
import { getAppKey, setAppKey, garminStatus, garminAccount, garminSaveKey } from './strava';
import { AccountsSettings } from './ui/Accounts';
import { currentUser } from './auth';
import { YourDevices } from './ui/Devices';
import { FeatureSwitches, SecuritySettings, ClaudeConnection, MoreWearables, LanguagePicker } from './ui/SettingsExtras';
import { featureOn } from './features';

interface ProfileResp { profile: Profile; aiConfigured: boolean; hassConfigured: boolean; alertTypes: Record<string, string> }

export function KeyGate({ children }: { children: React.ReactNode }) {
  const [key, setKey] = useState(getAppKey());
  if (key) return <>{children}</>;
  return (
    <div className="panel">
      <p>This page shows private data, so enter your app key to unlock it on this device.</p>
      <form onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('k') as string; setAppKey(v); setKey(v); }}>
        <input name="k" type="password" placeholder="App key" autoComplete="current-password" /> <button>Unlock</button>
      </form>
    </div>
  );
}

const ago = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 2 ? 'just now' : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

export function SettingsPage() {
  return <><header><h1>Settings</h1></header><KeyGate><AccountsSettings /><SettingsBody /></KeyGate></>;
}

function SettingsBody() {
  const [data, setData] = useState<ProfileResp | null>(null);
  const [p, setP] = useState<Profile>({});
  const [services, setServices] = useState<{ service: string; label: string; model: string | null; lastSeen: string | null; phone: boolean }[]>([]);
  const [typeIt, setTypeIt] = useState(false);
  const [msg, setMsg] = useState('');
  const [garminChanged, setGarminChanged] = useState(0); // reloads "Your devices" after the Garmin account changes
  const [log, setLog] = useState<{ at: string; title: string; message: string }[]>([]);
  useEffect(() => {
    api<ProfileResp>('/api/profile').then((r) => { setData(r); setP(r.profile); }, (e) => setMsg(e.message));
    api<{ services: typeof services }>('/api/alerts/services').then((r) => setServices(r.services), () => {});
    api<{ log: typeof log }>('/api/alerts/log').then((r) => setLog(r.log), () => {});
  }, []);
  const save = async (next = p) => { try { await api('/api/profile', { method: 'PUT', body: next }); setMsg('Saved.'); localStorage.setItem('voiceCommands', next.voiceCommands ? '1' : '0'); } catch (e) { setMsg((e as Error).message); } };
  const num = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement>) => setP({ ...p, [k]: e.target.value === '' ? undefined : Number(e.target.value) });
  if (!data) return <p className="muted">{msg || 'Loading…'}</p>;
  const pending = outboxSize();

  return (
    <div className="settings-page">
      <SecuritySettings onMsg={setMsg} />
      <FeatureSwitches onMsg={setMsg} />
      <LanguagePicker />
      <section className="panel">
        <h3>About you</h3>
        <p className="muted small">Used for calories, heart-rate zones, readiness and your calorie target.</p>
        <div className="form-grid">
          <label>Name <input value={p.name ?? ''} onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
          <label>Height (cm) <input type="number" value={p.heightCm ?? ''} onChange={num('heightCm')} /></label>
          <label>Year of birth <input type="number" value={p.birthYear ?? ''} onChange={num('birthYear')} /></label>
          <label>Sex (for calorie maths) <select value={p.sex ?? 'male'} onChange={(e) => setP({ ...p, sex: e.target.value as Profile['sex'] })}><option value="male">Male</option><option value="female">Female</option></select></label>
          <label>Day-to-day activity <select value={p.activity ?? 1.45} onChange={(e) => setP({ ...p, activity: Number(e.target.value) })}>
            <option value={1.25}>Mostly sitting</option><option value={1.45}>Some walking</option><option value={1.65}>On my feet a lot</option><option value={1.85}>Physical job</option></select></label>
          <label>Max heart rate (bpm) <input type="number" value={p.maxHr ?? ''} placeholder={p.birthYear ? String(220 - (new Date().getFullYear() - p.birthYear)) : ''} onChange={num('maxHr')} /></label>
          <label>FTP (watts) <input type="number" value={p.ftp ?? ''} onChange={num('ftp')} /></label>
        </div>
        <button className="primary" onClick={() => save()}>Save</button>
      </section>

      {featureOn('alerts') && <>
      <section className="panel">
        <h3>Alerts on your phone</h3>
        {!data.hassConfigured ? <p className="warn">Alerts are sent through Home Assistant, which isn't connected to the server yet.</p> : <>
          <p className="muted small">Sent through the Home Assistant app on your iPhone. Checked every 15 minutes; each alert at most once a day.</p>
          <label>Send to {typeIt
            ? <input value={p.notifyService ?? ''} placeholder="e.g. mobile_app_iphone" onChange={(e) => setP({ ...p, notifyService: e.target.value.trim().replace(/^notify\./, '') })} />
            : <select value={p.notifyService ?? ''} onChange={(e) => setP({ ...p, notifyService: e.target.value })}>
              <option value="">Choose your phone…</option>
              {p.notifyService && !services.some((s) => s.service === p.notifyService) && <option value={p.notifyService}>{p.notifyService}</option>}
              {services.map((s) => <option key={s.service} value={s.service}>{s.label}{s.model ? ` · ${s.model}` : ''} · {s.lastSeen ? `seen ${ago(s.lastSeen)}` : 'not seen'} ({s.service})</option>)}
            </select>}
            <button type="button" className="link" onClick={() => setTypeIt(!typeIt)}>{typeIt ? 'Pick from list' : 'Type it instead'}</button></label>
          <p className="muted small">Pick the phone that was seen most recently; that's the one in your pocket.</p>
          <label className="check"><input type="checkbox" checked={p.alertsOn !== false} onChange={(e) => setP({ ...p, alertsOn: e.target.checked })} /> Alerts on</label>
          <div className="alert-list">{Object.entries(data.alertTypes).map(([id, label]) => (
            <label key={id} className="check"><input type="checkbox" checked={p.alerts?.[id] !== false} onChange={(e) => setP({ ...p, alerts: { ...p.alerts, [id]: e.target.checked } })} /> {label}</label>
          ))}</div>
          <div className="row">
            <label>Quiet from <input type="number" min={0} max={23} value={p.quietStart ?? 22} onChange={num('quietStart')} style={{ width: 56 }} />:00</label>
            <label>until <input type="number" min={0} max={23} value={p.quietEnd ?? 7} onChange={num('quietEnd')} style={{ width: 56 }} />:00</label>
            <label>Nudge after <input type="number" min={1} max={14} value={p.inactiveDays ?? 3} onChange={num('inactiveDays')} style={{ width: 56 }} /> days without a workout</label>
          </div>
          <div className="row"><button className="primary" onClick={() => save()}>Save</button>
            <button className="secondary" onClick={async () => { await save(); try { await api('/api/alerts/test', { method: 'POST' }); setMsg('Test sent. Check your phone.'); } catch (e) { setMsg((e as Error).message); } }}>Send a test</button></div>
          {log.length > 0 && <details><summary>Recent alerts</summary><ul>{log.slice(0, 10).map((l) => <li key={l.at}><span className="muted">{new Date(l.at).toLocaleString('en-GB')}</span> {l.title}: {l.message}</li>)}</ul></details>}
        </>}
      </section>
      </>}

      {featureOn('voice') && <>
      <section className="panel">
        <h3>Voice commands</h3>
        <label className="check"><input type="checkbox" checked={!!p.voiceCommands || localStorage.getItem('voiceCommands') === '1'} onChange={(e) => { const n = { ...p, voiceCommands: e.target.checked }; setP(n); void save(n); }} /> Listen for commands in Trainer and Treadmill</label>
        <p className="muted small">Say "next", "skip rest", "heavier", "lighter", "how many" or "finish" in the trainer; "faster", "slower", "steeper", "flatter", "pause" or "stop" on the treadmill. Uses Chrome's speech recognition (audio is processed by Google). Only listens while a workout is running.</p>
      </section>
      </>}

      {featureOn('ai') && <>
      <section className="panel">
        <h3>AI features</h3>
        <p>{data.aiConfigured ? '✅ On: weekly AI review and meal-photo estimates.' : 'Off. Add ANTHROPIC_API_KEY to the server .env to turn on the weekly AI review and meal-photo estimates. Everything else works without it.'}</p>
      </section>
      </>}

      <section className="panel">
        <h3>Export your data</h3>
        <div className="row wrap">
          {(['workouts', 'body', 'food', 'mood', 'goals'] as const).map((t) => <button key={t} className="secondary" onClick={() => download(`/api/export?type=${t}`, `fitness-${t}.csv`).catch((e) => setMsg(e.message))}>{t[0].toUpperCase() + t.slice(1)} (CSV)</button>)}
          <button className="secondary" onClick={() => download('/api/export?type=all', 'fitness-export.json').catch((e) => setMsg(e.message))}>Everything (JSON)</button>
        </div>
        <p className="muted small">Ride and run files (.FIT) can be saved at the end of each session.</p>
      </section>

      <YourDevices key={garminChanged} onMsg={setMsg} />
      <MoreWearables onMsg={setMsg} />
      <ClaudeConnection onMsg={setMsg} />
      {featureOn('sharing') && currentUser() && <section className="panel"><h3>Family sharing</h3><p className="muted small">Choose what each person on the app can see or log for you, and open what they’ve shared with you.</p><a className="button secondary" href="#/family">Open Family</a></section>}
      <GarminAccount onMsg={setMsg} onChange={() => setGarminChanged((n) => n + 1)} />
      {(!currentUser() || currentUser()!.role === 'admin') && <Connections onMsg={setMsg} />}

      <section className="panel">
        <h3>This device</h3>
        <p>{pending ? `${pending} item(s) waiting to sync. ` : 'Everything is synced. '}{pending > 0 && <button className="secondary" onClick={() => flushOutbox().then(() => setMsg('Synced.'))}>Sync now</button>}</p>
        {!currentUser() && <button className="secondary" onClick={() => { setAppKey(''); location.reload(); }}>Forget app key on this device</button>}
      </section>
      {msg && <p className="toast" onClick={() => setMsg('')}>{msg}</p>}
    </div>
  );
}

/** Each person's own Garmin: an official API key for reading, and a Garmin Connect sign-in for uploads and sending workouts. */
function GarminAccount({ onMsg, onChange }: { onMsg: (m: string) => void; onChange: () => void }) {
  const [st, setSt] = useState<{ configured: boolean; own: string | null; key: 'own' | 'server' | null } | null>(null);
  const reload = () => garminStatus().then(setSt, () => {});
  useEffect(() => { reload(); }, []);
  const [checking, setChecking] = useState(false);
  const saveKey = async (key: string) => {
    setChecking(true);
    try {
      await garminSaveKey(key); void reload();
      if (!key) onMsg('Garmin API key removed.');
      else {
        onMsg('Garmin accepted the key. Bringing in your last 90 days…');
        const r = await api<{ garmin?: { error?: string | null } }>('/api/devices/sync?source=garmin', { method: 'POST' });
        onMsg(r.garmin?.error ? `Key saved, but the first sync failed: ${r.garmin.error}` : r.garmin ? 'Garmin key saved and your data is synced.' : 'Garmin key saved. Turn on Garmin sync under Your devices to bring in your health data.');
      }
      return true;
    } catch (x) { onMsg((x as Error).message); return false; } finally { setChecking(false); onChange(); }
  };
  if (!st) return null;
  return (
    <section className="panel">
      <h3>Your Garmin account</h3>
      <h4>Reading your activities and health data</h4>
      <p className="muted">{st.key === 'own' ? 'Using your Garmin API key.' : st.key === 'server' ? 'Using the Garmin API key from Connections.' : 'Not set. Add a personal API key from Garmin to read your data the official way. Until then the app reads it with the sign-in below.'} Make a key in <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noreferrer">Garmin Connect’s settings</a>. Garmin shows it once, and it lasts up to a year.</p>
      <form className="row wrap" onSubmit={async (e) => {
        e.preventDefault(); const form = e.currentTarget;
        if (await saveKey(String(new FormData(form).get('key')))) form.reset();
      }}>
        <input name="key" type="password" placeholder={st.key === 'own' ? 'New Garmin API key' : 'Garmin API key'} autoComplete="off" required />
        <button disabled={checking}>{checking ? 'Checking…' : 'Save key'}</button>
        {st.key === 'own' && <button type="button" className="secondary" disabled={checking} onClick={() => void saveKey('')}>Remove key</button>}
      </form>
      <h4>Uploads and sending workouts</h4>
      <p className="muted">{st.own ? `Using ${st.own}.` : st.configured ? 'Using the Garmin account from Connections.' : 'Not set. Garmin’s API key can’t send anything, so add your Garmin Connect sign-in to upload activities and send workouts to your own account (and on to Strava if Garmin syncs there).'} Accounts with two-step verification aren’t supported yet.</p>
      <form className="row wrap" onSubmit={async (e) => {
        e.preventDefault(); const f = new FormData(e.currentTarget);
        try { await garminAccount(String(f.get('email')), String(f.get('password'))); onMsg('Garmin account saved.'); e.currentTarget.reset(); reload(); } catch (x) { onMsg((x as Error).message); }
      }}>
        <input name="email" type="email" placeholder="Garmin email" autoComplete="off" required />
        <input name="password" type="password" placeholder="Garmin password" autoComplete="new-password" required />
        <button>Save</button>
        {st.own && <button type="button" className="secondary" onClick={async () => { await garminAccount('', ''); onMsg('Garmin account removed.'); reload(); }}>Remove</button>}
      </form>
    </section>
  );
}

interface ConfigItem { key: string; label: string; secret: boolean; set: boolean; source: 'app' | 'env' | 'none'; value: string }

/** Server connection settings (Home Assistant, Garmin, Strava, Anthropic). Saved on the server; secrets are never shown. */
function Connections({ onMsg }: { onMsg: (m: string) => void }) {
  const [items, setItems] = useState<ConfigItem[] | null>(null);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const load = () => api<{ items: ConfigItem[] }>('/api/config').then((r) => setItems(r.items), (e) => onMsg(e.message));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (values: Record<string, string | null>) => {
    setBusy(true);
    try {
      await api('/api/config', { method: 'PUT', body: { values } });
      onMsg('Saved. The server is restarting to use the new settings…');
      setEdit({});
      await new Promise((r) => setTimeout(r, 4000));
      await load();
    } catch (e) { onMsg((e as Error).message); }
    setBusy(false);
  };
  const changed = Object.keys(edit).length > 0;
  return (
    <section className="panel">
      <h3>Connections</h3>
      <p className="muted small">Accounts the server uses. Saved here they replace the values in the server's .env file. Passwords and keys are stored on your server only and never shown again; leave a box empty to keep what's there.</p>
      {!items ? <p className="muted">Loading…</p> : (
        <table className="steps conn"><tbody>
          {items.map((it) => (
            <tr key={it.key}>
              <td>{it.label}</td>
              <td>
                <input type={it.secret ? 'password' : 'text'} autoComplete="off" style={{ width: 260 }}
                  placeholder={it.set ? (it.secret ? `set (${it.value})` : it.value) : 'not set'}
                  value={edit[it.key] ?? (it.secret ? '' : it.value)}
                  onChange={(e) => setEdit({ ...edit, [it.key]: e.target.value })} />
              </td>
              <td className="muted small">{it.source === 'app' ? 'saved in app' : it.source === 'env' ? 'from .env' : ''}</td>
              <td>{it.source === 'app' && <button className="link" disabled={busy} onClick={() => void save({ [it.key]: null })}>Clear</button>}</td>
            </tr>
          ))}
        </tbody></table>
      )}
      <button disabled={!changed || busy} onClick={() => void save(Object.fromEntries(Object.entries(edit).filter(([k, v]) => v !== '' || !items?.find((i) => i.key === k)?.secret)))}>{busy ? 'Saving…' : 'Save connections'}</button>
    </section>
  );
}
