// Settings panels added in Dec 2026: feature switches, sign-in security (two-step codes and passkeys),
// the Claude connection, more wearables, and language.
import { useEffect, useRef, useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import { BrowserQRCodeSvgWriter } from '@zxing/browser';
import { api } from '../api';
import { featureCatalog, featureOn, loadFeatures, setFeatures, useFeatures, type FeatureInfo } from '../features';
import { currentUser } from '../auth';
import { currentLang, setLang } from '../i18n';
import { getAppKey } from '../strava';

/** Toggle switches for every part of the app, grouped. */
export function FeatureSwitches({ onMsg }: { onMsg: (m: string) => void }) {
  useFeatures();
  const [list, setList] = useState<FeatureInfo[]>(featureCatalog());
  useEffect(() => { loadFeatures().then((r) => setList(r.features), (e) => onMsg(e.message)); }, [onMsg]);
  const groups = [...new Set(list.map((f) => f.group))];
  const flip = (id: string, v: boolean) => setFeatures({ [id]: v }).catch((e) => onMsg(e.message));
  return (
    <section className="panel">
      <h3>Features</h3>
      <p className="muted small">Turn off anything you don’t use: it disappears from the menu, the home screen, the Pulse iPhone and Watch apps and the Claude connection. Nothing is deleted, so switching it back on brings it all back.</p>
      {!list.length && <p className="muted">Loading…</p>}
      {groups.map((g) => (
        <div key={g} className="feature-group">
          <h4>{g} <button className="link small" onClick={() => setFeatures(Object.fromEntries(list.filter((f) => f.group === g).map((f) => [f.id, true]))).catch((e) => onMsg(e.message))}>all on</button></h4>
          {list.filter((f) => f.group === g).map((f) => (
            <label key={f.id} className="switch-row">
              <span><b>{f.label}</b><span className="muted small"> {f.text}</span></span>
              <span className="switch"><input type="checkbox" role="switch" checked={featureOn(f.id)} onChange={(e) => void flip(f.id, e.target.checked)} /><i /></span>
            </label>
          ))}
        </div>
      ))}
    </section>
  );
}

interface Security { twoFactor: boolean; recoveryLeft: number; passkeys: { id: string; label: string; created: string; lastUsed: string | null; backedUp: boolean }[] }

function Qr({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!ref.current) return; ref.current.innerHTML = ''; ref.current.appendChild(new BrowserQRCodeSvgWriter().write(text, 200, 200)); }, [text]);
  return <div ref={ref} className="qr" />;
}

/** Two-step sign-in with an authenticator app, recovery codes, and passkeys. */
export function SecuritySettings({ onMsg }: { onMsg: (m: string) => void }) {
  const [s, setS] = useState<Security | null>(null);
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const load = () => api<Security>('/api/auth/security').then(setS, () => {});
  useEffect(() => { void load(); }, []);
  if (!currentUser() || !s) return null;
  const addPasskey = async () => {
    try {
      const { options, ticket } = await api<{ options: Parameters<typeof startRegistration>[0]['optionsJSON']; ticket: string }>('/api/auth/passkeys/options', { method: 'POST', body: {} });
      const response = await startRegistration({ optionsJSON: options });
      const label = prompt('Name this passkey (e.g. iPhone, MacBook)', /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'This device') ?? '';
      await api('/api/auth/passkeys', { method: 'POST', body: { ticket, response, label } });
      onMsg('Passkey added. Next time choose “Sign in with a passkey”.'); void load();
    } catch (e) { onMsg((e as Error).name === 'NotAllowedError' ? 'Passkey set-up was cancelled.' : (e as Error).message); }
  };
  return (
    <section className="panel">
      <h3>Sign-in security</h3>
      <h4>Two-step sign-in {s.twoFactor ? <span className="tag">on</span> : <span className="tag">off</span>}</h4>
      {codes ? <div className="recovery"><p><b>Save these recovery codes</b> somewhere safe (a password manager). Each works once if you lose your phone. They won’t be shown again.</p><pre>{codes.join('\n')}</pre><button className="primary" onClick={() => { setCodes(null); void load(); }}>I’ve saved them</button></div>
        : s.twoFactor ? <>
          <p className="muted small">After your password you’ll be asked for the 6-digit code from your authenticator app. {s.recoveryLeft} recovery codes left.</p>
          <div className="row wrap">
            <button className="secondary" onClick={() => api<{ recoveryCodes: string[] }>('/api/auth/2fa/recovery', { method: 'POST', body: {} }).then((r) => setCodes(r.recoveryCodes), (e) => onMsg(e.message))}>New recovery codes</button>
            <button className="secondary" onClick={() => { const password = prompt('Enter your password to turn off two-step sign-in'); if (password) api('/api/auth/2fa/disable', { method: 'POST', body: { password } }).then(() => { onMsg('Two-step sign-in is off.'); void load(); }, (e) => onMsg(e.message)); }}>Turn off</button>
          </div>
        </> : setup ? <>
          <p>Scan this with an authenticator app (Apple Passwords, Google Authenticator, 1Password, Authy…), then type the 6-digit code it shows.</p>
          <Qr text={setup.url} />
          <p className="muted small">Can’t scan? Enter this key: <code>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code></p>
          <form className="row" onSubmit={(e) => { e.preventDefault(); api<{ recoveryCodes: string[] }>('/api/auth/2fa/enable', { method: 'POST', body: { code } }).then((r) => { setSetup(null); setCode(''); setCodes(r.recoveryCodes); }, (x) => onMsg(x.message)); }}>
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} style={{ width: 110 }} />
            <button className="primary" disabled={code.length !== 6}>Turn on</button><button type="button" className="secondary" onClick={() => setSetup(null)}>Cancel</button>
          </form>
        </> : <>
          <p className="muted small">Adds a code from your phone after your password, so a leaked password isn’t enough to get in. Recommended now the app is on the internet.</p>
          <button className="primary" onClick={() => api<{ secret: string; url: string }>('/api/auth/2fa/setup', { method: 'POST', body: {} }).then(setSetup, (e) => onMsg(e.message))}>Set up two-step sign-in</button>
        </>}

      <h4>Passkeys</h4>
      <p className="muted small">Sign in with Face ID, Touch ID or Windows Hello instead of a password. Passkeys sync through iCloud Keychain or Google Password Manager.</p>
      <table className="steps"><tbody>{s.passkeys.map((p) => (
        <tr key={p.id}><td>🔑 {p.label}</td><td className="muted small">added {new Date(p.created).toLocaleDateString('en-GB')}{p.lastUsed ? ` · last used ${new Date(p.lastUsed).toLocaleDateString('en-GB')}` : ''}</td>
          <td><button className="link" onClick={() => { if (confirm(`Remove the passkey “${p.label}”?`)) api(`/api/auth/passkeys/${encodeURIComponent(p.id)}`, { method: 'DELETE' }).then(load, (e) => onMsg(e.message)); }}>Remove</button></td></tr>
      ))}</tbody></table>
      {typeof window.PublicKeyCredential === 'undefined' ? <p className="muted small">This browser doesn’t support passkeys.</p> : <button className="secondary" onClick={addPasskey}>+ Add a passkey on this device</button>}
    </section>
  );
}

/** Link Claude (claude.ai, Claude Desktop, Claude Code) to your data through the MCP server. */
export function ClaudeConnection({ onMsg }: { onMsg: (m: string) => void }) {
  const [url, setUrl] = useState('');
  useFeatures();
  if (!featureOn('mcp')) return null;
  const make = async () => {
    // Before accounts exist the app key is the only key there is.
    if (!currentUser()) { const k = getAppKey(); if (k && k !== 'session') setUrl(`${location.origin}/api/mcp/${k}`); else onMsg('Unlock with the app key first.'); return; }
    try { const r = await api<{ key: string }>('/api/devices/phone-key', { method: 'POST', body: { label: 'Claude' } }); setUrl(`${location.origin}/api/mcp/${r.key}`); } catch (e) { onMsg((e as Error).message); }
  };
  return (
    <section className="panel">
      <h3>Claude connection</h3>
      <p className="muted small">Ask Claude “how did I sleep this week?”, “log two eggs on toast for breakfast” or “did I take my vitamin D?”. Claude sees only what your feature switches allow, and only for your own account.</p>
      {url ? <>
        <p><b>Your connection address</b> (keep it private, it works like a password):</p>
        <div className="row"><input readOnly value={url} style={{ flex: 1 }} onFocus={(e) => e.target.select()} /><button className="secondary" onClick={() => navigator.clipboard.writeText(url).then(() => onMsg('Copied.'))}>Copy</button></div>
        <ol className="small">
          <li><b>claude.ai or the Claude app:</b> Settings › Connectors › Add custom connector, name it “Pulse” and paste the address.</li>
          <li><b>Claude Code:</b> <code>claude mcp add --transport http pulse {url}</code></li>
          <li><b>Claude Desktop:</b> Settings › Connectors › Add custom connector, same as claude.ai.</li>
        </ol>
        <p className="muted small">It’s listed as “Claude” under Settings › Your devices › Phone keys; remove it there to cut Claude off.</p>
      </> : <button className="primary" onClick={make}>Create a Claude connection</button>}
    </section>
  );
}

interface WearStatus { providers: Record<'oura' | 'fitbit' | 'polar' | 'intervals' | 'hevy', { connected: boolean; available: boolean; at: string | null; error: string | null; dev?: string }>; callbackBase: string }
const LABEL = { oura: 'Oura', fitbit: 'Fitbit', polar: 'Polar', intervals: 'Intervals.icu', hevy: 'Hevy' } as const;

/** Oura, Fitbit and Polar (sign in), Intervals.icu and Hevy (paste a key). */
export function MoreWearables({ onMsg }: { onMsg: (m: string) => void }) {
  const [st, setSt] = useState<WearStatus | null>(null);
  const load = () => api<WearStatus>('/api/wearables/status').then(setSt, () => {});
  useFeatures();
  useEffect(() => { if (featureOn('wearables')) void load(); }, []);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    for (const p of ['oura', 'fitbit', 'polar'] as const) { const v = q.get(p); if (v) onMsg(v === 'connected' ? `${LABEL[p]} linked.` : `${LABEL[p]} wasn’t linked (${v}).`); }
  }, [onMsg]);
  if (!featureOn('wearables') || !st) return null;
  const when = (iso: string | null) => (iso ? `synced ${new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'not synced yet');
  const connect = (p: string) => api<{ url: string }>(`/api/${p}/connect`).then((r) => { location.href = r.url; }, (e) => onMsg(e.message));
  const key = (p: 'intervals' | 'hevy') => {
    const apiKey = prompt(p === 'intervals' ? 'Intervals.icu API key (intervals.icu › Settings › Developer settings)' : 'Hevy API key (Hevy app › Settings › Developer, needs Hevy Pro)');
    if (apiKey === null) return;
    const athleteId = p === 'intervals' && apiKey ? prompt('Your Intervals.icu athlete id (e.g. i12345), or leave blank', '') ?? '' : undefined;
    api(`/api/${p}/key`, { method: 'PUT', body: { apiKey, athleteId } }).then(() => { onMsg(apiKey ? `${LABEL[p]} linked.` : `${LABEL[p]} removed.`); void load(); }, (e) => onMsg(e.message));
  };
  return (
    <section className="panel">
      <h3>More wearables</h3>
      <p className="muted small">Each person links their own. Sleep, HRV, resting heart rate, steps and weight feed your scores, goals and dashboard alongside Garmin, Withings and Apple Health. Synced every 2 hours.</p>
      <table className="steps"><tbody>
        {(['oura', 'fitbit', 'polar'] as const).map((p) => { const s = st.providers[p]; return (
          <tr key={p}><td><b>{LABEL[p]}</b></td><td className="muted small">{s.connected ? when(s.at) : s.available ? 'not linked' : `needs set-up by an admin: create an app at ${s.dev} with callback ${st.callbackBase}/${p}/callback, then add the ID and secret in Connections`}{s.error ? ` · ${s.error}` : ''}</td>
            <td>{s.connected ? <button className="secondary" onClick={() => api(`/api/${p}/disconnect`, { method: 'POST', body: {} }).then(load)}>Unlink</button> : <button className="primary" disabled={!s.available} onClick={() => connect(p)}>Link</button>}</td></tr>); })}
        {(['intervals', 'hevy'] as const).map((p) => { const s = st.providers[p]; return (
          <tr key={p}><td><b>{LABEL[p]}</b></td><td className="muted small">{p === 'hevy' ? 'Strength sessions into PT and History. ' : 'Wellness (HRV, sleep, weight…). '}{s.connected ? when(s.at) : 'not linked'}{s.error ? ` · ${s.error}` : ''}</td>
            <td>{s.connected ? <button className="secondary" onClick={() => api(`/api/${p}/key`, { method: 'PUT', body: { apiKey: '' } }).then(load)}>Unlink</button> : <button className="primary" onClick={() => key(p)}>Add key</button>}</td></tr>); })}
      </tbody></table>
      <button className="secondary" onClick={() => api('/api/wearables/sync', { method: 'POST', body: {} }).then(() => { onMsg('Synced.'); void load(); }, (e) => onMsg(e.message))}>Sync now</button>
      <p className="muted small">COROS has no public API for personal apps; import COROS .FIT files from History instead. Android phones can use this web app from Chrome (Add to Home screen).</p>
    </section>
  );
}

const LANGS: Record<string, string> = { en: 'English', cy: 'Cymraeg (Welsh)', fr: 'Français', de: 'Deutsch', es: 'Español', it: 'Italiano', pt: 'Português', nl: 'Nederlands', pl: 'Polski', ro: 'Română', pa: 'ਪੰਜਾਬੀ', ur: 'اردو', ar: 'العربية', zh: '中文', hi: 'हिन्दी', ja: '日本語', uk: 'Українська' };
export function LanguagePicker() {
  useFeatures();
  if (!featureOn('languages')) return null;
  return (
    <section className="panel" translate="no">
      <h3>Language</h3>
      <select value={currentLang()} onChange={(e) => setLang(e.target.value)}>{Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <p className="muted small">Translated on your server by Claude the first time each phrase appears, then kept, so the first visit to a page in a new language takes a few seconds. Needs the Anthropic API key (Connections). Applies to this device.</p>
    </section>
  );
}
