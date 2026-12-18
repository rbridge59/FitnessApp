// Sign-in screen, first-account setup, account menu and the admin's Users list.
import { useEffect, useState } from 'react';
import { addUser, changePassword, currentUser, deleteUser, listUsers, loadMe, login, loginCode, loginPasskey, logout, setupAccounts, updateUser, type Me, type Role, type User } from '../auth';
import { getAppKey } from '../strava';

/** Shows the sign-in screen once accounts exist and nobody is signed in on this device. */
export function LoginGate({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => { loadMe().then(setMe, () => setOffline(true)); }, []);
  if (offline) return <>{children}</>; // server unreachable: offline sessions still work
  if (!me) return <div className="app"><p className="muted">Loading…</p></div>;
  if (me.user || me.setupNeeded) return <>{children}</>;
  return <SignIn onDone={(user) => setMe({ ...me, user })} />;
}

function SignIn({ onDone }: { onDone: (u: User) => void }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState<string | null>(null);
  const passkeys = typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined';
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (x) { setErr((x as Error).name === 'NotAllowedError' ? 'Cancelled.' : (x as Error).message); } finally { setBusy(false); } };
  if (ticket) return (
    <div className="app auth-page">
      <form className="panel auth-card" onSubmit={(e) => { e.preventDefault(); const code = String(new FormData(e.currentTarget).get('code')); void run(async () => onDone(await loginCode(ticket, code))); }}>
        <h1>Two-step sign-in</h1>
        <p className="muted">Type the 6-digit code from your authenticator app, or one of your recovery codes.</p>
        <label>Code <input name="code" autoComplete="one-time-code" inputMode="text" required autoFocus /></label>
        <button className="primary" disabled={busy}>{busy ? 'Checking…' : 'Sign in'}</button>
        <button type="button" className="link" onClick={() => setTicket(null)}>Back</button>
        {err && <p className="error">{err}</p>}
      </form>
    </div>
  );
  return (
    <div className="app auth-page">
      <form className="panel auth-card" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        void run(async () => { const r = await login(String(f.get('email')), String(f.get('password'))); if ('ticket' in r) setTicket(r.ticket); else onDone(r); });
      }}>
        <h1>Sign in</h1>
        <label>Email <input name="email" type="email" autoComplete="username webauthn" required autoFocus /></label>
        <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {passkeys && <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => onDone(await loginPasskey()))}>🔑 Sign in with a passkey</button>}
        {err && <p className="error">{err}</p>}
        <p className="muted small">No account? Ask whoever runs this app to add you. Forgotten your password or lost your phone? They can reset it.</p>
      </form>
    </div>
  );
}

/** Small "who's signed in" control for the top bar. */
export function AccountChip() {
  const u = currentUser();
  if (!u) return null;
  return (
    <button className="account-chip" title={`Signed in as ${u.email}. Click to sign out.`} onClick={async () => { if (confirm(`Sign out ${u.name}?`)) { await logout(); location.hash = '/home'; location.reload(); } }}>
      👤 {u.name}
    </button>
  );
}

/** Settings section: your account, plus the Users list for admins. Before accounts exist, the setup form. */
export function AccountsSettings() {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => { loadMe().then(setMe, () => {}); }, []);
  if (!me) return null;
  if (me.setupNeeded) return <SetupAccounts onDone={() => location.reload()} />;
  if (!me.user) return null;
  return (
    <>
      <MyAccount user={me.user} />
      {(me.user.role === 'admin') && <UsersAdmin me={me.user} />}
    </>
  );
}

function SetupAccounts({ onDone }: { onDone: () => void }) {
  const [err, setErr] = useState('');
  return (
    <section className="panel">
      <h3>Accounts</h3>
      <p className="muted">Turn on sign-in so several people can use the app, each with their own history, plans, weight, FTP, alerts and Garmin link. You become the admin, and everything saved so far moves into your account.</p>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setErr('');
        const f = new FormData(e.currentTarget);
        if (f.get('password') !== f.get('password2')) { setErr('The two passwords don’t match'); return; }
        try { await setupAccounts({ appKey: String(f.get('appKey')), email: String(f.get('email')), name: String(f.get('name')), password: String(f.get('password')) }); onDone(); } catch (x) { setErr((x as Error).message); }
      }}>
        <label>Your name <input name="name" required /></label>
        <label>Email <input name="email" type="email" autoComplete="username" required /></label>
        <label>Password <input name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
        <label>Password again <input name="password2" type="password" autoComplete="new-password" minLength={8} required /></label>
        <label>App key (proves you own the server) <input name="appKey" type="password" defaultValue={getAppKey() === 'session' ? '' : getAppKey()} required /></label>
        <button className="primary">Create my admin account</button>
        {err && <p className="error">{err}</p>}
      </form>
    </section>
  );
}

function MyAccount({ user }: { user: User }) {
  const [msg, setMsg] = useState('');
  return (
    <section className="panel">
      <h3>Your account</h3>
      <p>{user.name} · {user.email} · <span className="tag">{user.role}</span></p>
      <details>
        <summary>Change password</summary>
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault(); setMsg('');
          const f = new FormData(e.currentTarget);
          if (f.get('next') !== f.get('next2')) { setMsg('The two new passwords don’t match'); return; }
          try { await changePassword(String(f.get('current')), String(f.get('next'))); setMsg('Password changed. Other devices have been signed out.'); e.currentTarget.reset(); } catch (x) { setMsg((x as Error).message); }
        }}>
          <label>Current password <input name="current" type="password" autoComplete="current-password" required /></label>
          <label>New password <input name="next" type="password" autoComplete="new-password" minLength={8} required /></label>
          <label>New password again <input name="next2" type="password" autoComplete="new-password" minLength={8} required /></label>
          <button>Change password</button>
        </form>
      </details>
      <button className="secondary" onClick={async () => { await logout(); location.hash = '/home'; location.reload(); }}>Sign out</button>
      {msg && <p className="muted">{msg}</p>}
    </section>
  );
}

const ROLE_TEXT: Record<Role, string> = { admin: 'Admin (manages accounts and connections)', coach: 'Coach (sets plans for their clients)', member: 'Member' };

function UsersAdmin({ me }: { me: User }) {
  const [users, setUsers] = useState<User[]>([]);
  const [msg, setMsg] = useState('');
  const [adding, setAdding] = useState(false);
  const reload = () => listUsers().then(setUsers, (e) => setMsg(e.message));
  useEffect(() => { reload(); }, []);
  const act = async (fn: () => Promise<unknown>, done: string) => { setMsg(''); try { await fn(); setMsg(done); reload(); } catch (e) { setMsg((e as Error).message); } };
  const coaches = users.filter((u) => u.role === 'coach' || u.role === 'admin');
  return (
    <section className="panel">
      <h3>People</h3>
      <p className="muted small">Each person has their own history, plans, weight, FTP, phone alerts and Garmin link. Only people you tick can see the Home Assistant health data (it comes from your devices).</p>
      <table className="users">
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Coach</th><th>HA health data</th><th></th></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.name}{u.id === me.id ? ' (you)' : ''}</td>
              <td>{u.email}</td>
              <td>
                <select value={u.role} onChange={(e) => act(() => updateUser(u.id, { role: e.target.value as Role }), 'Role changed.')}>
                  {(Object.keys(ROLE_TEXT) as Role[]).map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </td>
              <td>
                <select value={u.coachId ?? ''} onChange={(e) => act(() => updateUser(u.id, { coachId: e.target.value || null }), 'Coach set.')}>
                  <option value="">None</option>
                  {coaches.filter((c) => c.id !== u.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </td>
              <td><input type="checkbox" checked={u.useHass} onChange={(e) => act(() => updateUser(u.id, { useHass: e.target.checked }), 'Saved.')} /></td>
              <td className="row-actions">
                <button className="link" onClick={() => { const pw = prompt(`New password for ${u.name} (at least 8 characters):`); if (pw) act(() => updateUser(u.id, { password: pw }), `Password reset for ${u.name}. Tell them the new one.`); }}>Reset password</button>
                {(u.twoFactor || !!u.passkeys) && <button className="link" onClick={() => { if (confirm(`Turn off two-step sign-in and remove the passkeys for ${u.name}? Use this if they lost their phone.`)) act(() => updateUser(u.id, { resetSecurity: true } as Partial<User>), `${u.name} can now sign in with just their password.`); }}>Reset 2-step</button>}
                {u.id !== me.id && <button className="link danger" onClick={() => { if (confirm(`Delete ${u.name}'s account? Their data is kept on the server in a "deleted" folder.`)) act(() => deleteUser(u.id), 'Account deleted.'); }}>Delete</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!adding ? <button onClick={() => setAdding(true)}>+ Add person</button> : (
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          await act(() => addUser({ name: String(f.get('name')), email: String(f.get('email')), password: String(f.get('password')), role: f.get('role') as Role, useHass: f.get('useHass') === 'on', coachId: String(f.get('coachId') || '') || null }), 'Added. Give them their email and password to sign in.');
          setAdding(false);
        }}>
          <label>Name <input name="name" required /></label>
          <label>Email <input name="email" type="email" required /></label>
          <label>Starting password <input name="password" type="text" minLength={8} required /></label>
          <label>Role <select name="role" defaultValue="member">{(Object.keys(ROLE_TEXT) as Role[]).map((r) => <option key={r} value={r}>{ROLE_TEXT[r]}</option>)}</select></label>
          <label>Coach <select name="coachId" defaultValue=""><option value="">None</option>{coaches.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label><input type="checkbox" name="useHass" /> Can see the Home Assistant health data</label>
          <div><button className="primary">Add</button> <button type="button" className="secondary" onClick={() => setAdding(false)}>Cancel</button></div>
        </form>
      )}
      {msg && <p className="muted">{msg}</p>}
    </section>
  );
}
