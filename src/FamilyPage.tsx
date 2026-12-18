// Family sharing (#/family): what other people shared with you (open their pages read-only, or log for
// them where they allowed it), and what you share with each person, category by category.
import { useEffect, useState } from 'react';
import { api, setViewingAs, viewingAs } from './api';
import type { Page } from './Home';

type Level = 'view' | 'log';
interface SharingResp {
  categories: Record<string, { label: string; text: string }>;
  people: { id: string; name: string }[];
  mine: { to: string; name: string; perms: Record<string, Level> }[];
  withMe: { from: { id: string; name: string }; perms: Record<string, Level> }[];
}
/** Pages that show each shared category. */
const PAGES: Record<string, [Page, string][]> = {
  workouts: [['history', 'History'], ['pt', 'PT sessions'], ['week', 'My week']], health: [['health', 'Health'], ['dashboard', 'Dashboard']], body: [['body', 'Body']],
  food: [['food', 'Food'], ['fasting', 'Fasting']], mood: [['health', 'Health (mood)']], meds: [['meds', 'Medicines']], doctor: [['doctor', 'Doctor']], cycle: [['cycle', 'Cycle']],
};

export function FamilyPage({ go }: { go: (p: Page) => void }) {
  const [s, setS] = useState<SharingResp | null>(null);
  const [msg, setMsg] = useState('');
  const viewing = viewingAs();
  useEffect(() => { if (viewing) return; api<SharingResp>('/api/sharing').then(setS, (e) => setMsg(e.message)); }, [viewing]);
  if (viewing) return <div className="panel"><p>You’re looking at {viewing.name}’s data. Stop first to manage your own sharing.</p><button className="primary" onClick={() => { setViewingAs(null); location.reload(); }}>Back to my own data</button></div>;
  if (!s) return <p className="muted">{msg || 'Loading…'}</p>;
  const setPerms = (to: string, perms: Record<string, Level>) => api<SharingResp>(`/api/sharing/${to}`, { method: 'PUT', body: { perms } }).then(setS, (e) => setMsg(e.message));

  return (
    <div className="family">
      <header><h1>Family</h1></header>
      <section className="panel">
        <h3>Shared with you</h3>
        {!s.withMe.length && <p className="muted">Nobody has shared anything with you yet. They can do it from their own Family page.</p>}
        {s.withMe.map((w) => (
          <div key={w.from.id} className="share-card">
            <b>{w.from.name}</b>
            <div className="chips">{Object.entries(w.perms).flatMap(([cat, lvl]) => (PAGES[cat] ?? []).map(([page, label]) => (
              <button key={`${cat}-${page}`} className="secondary" onClick={() => { setViewingAs({ id: w.from.id, name: w.from.name }); go(page); location.reload(); }}>{label}{lvl === 'log' ? ' ✏️' : ''}</button>
            )))}</div>
          </div>
        ))}
        <p className="muted small">✏️ means you can also log for them (food, a dose taken, a weigh-in…). Everything else is look-only.</p>
      </section>

      <section className="panel">
        <h3>What you share</h3>
        <p className="muted small">Choose per person: nothing, look only, or look and log. They never see your settings, linked accounts or alerts. Turning off “Family sharing” in Settings › Features pauses all of it.</p>
        {!s.people.length && <p className="muted">There’s nobody else on this app yet. An admin can add people in Settings › People.</p>}
        <table className="steps share-grid"><thead><tr><th />{s.people.map((p) => <th key={p.id}>{p.name}</th>)}</tr></thead><tbody>
          {Object.entries(s.categories).map(([cat, info]) => (
            <tr key={cat}><td title={info.text}>{info.label}<div className="muted small">{info.text}</div></td>
              {s.people.map((p) => {
                const cur = s.mine.find((g) => g.to === p.id)?.perms ?? {};
                return <td key={p.id}><select value={cur[cat] ?? ''} onChange={(e) => { const next = { ...cur }; if (e.target.value) next[cat] = e.target.value as Level; else delete next[cat]; void setPerms(p.id, next); }}>
                  <option value="">—</option><option value="view">Look</option><option value="log">Look + log</option></select></td>;
              })}</tr>
          ))}
        </tbody></table>
      </section>
      {msg && <p className="toast" onClick={() => setMsg('')}>{msg}</p>}
    </div>
  );
}

/** A strip at the top while you're looking at someone else's data. */
export function ViewingBanner() {
  const v = viewingAs();
  if (!v) return null;
  return <div className="viewing-banner">👀 Viewing <b>{v.name}</b>’s shared data <button className="secondary" onClick={() => { setViewingAs(null); location.hash = '/family'; location.reload(); }}>Back to mine</button></div>;
}
