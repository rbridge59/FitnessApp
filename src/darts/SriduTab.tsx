// Matches played in Sridu, a separate darts app on the home network (see docs/darts.md).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

interface Match { date: number; type: string; title: string; winner: string; unfinished: boolean; players: { name: string; bot: boolean; darts: number; average: number | null; marks: number | null; score: number | null }[] }
interface Player { name: string; games: number; against: number; wins: number; darts: number; average: number | null; marks: number | null; t180: number; bestCheckout: number; bestLeg: number | null }
interface Sridu { configured: boolean; openUrl?: string; total?: number; matches?: Match[]; players?: Player[]; error?: string }

const result = (p: Match['players'][number]) => (p.average !== null ? `avg ${p.average.toFixed(1)}` : p.marks !== null ? `${p.marks.toFixed(2)} marks a turn` : p.score !== null ? `${p.score} points` : `${p.darts} darts`);

export function SriduTab() {
  const [data, setData] = useState<Sridu | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<Sridu>('/api/darts/sridu').then((r) => { setData(r); setError(r.error ?? ''); }, (e) => setError((e as Error).message)), []);
  useEffect(() => {
    void load();
    const again = () => { if (document.visibilityState === 'visible') void load(); }; // back from the Sridu tab
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [load]);

  if (!data) return <div className="panel"><p className="muted">{error || 'Loading…'}</p></div>;
  if (!data.configured) return <div className="panel"><h3>Sridu isn't connected</h3><p className="muted">Sridu is a separate darts app that runs on your home server. Add its address under Settings &gt; Connections (Sridu address) to see its matches here.</p></div>;
  return (
    <>
      <div className="panel">
        <p><a className="button" href={data.openUrl} target="_blank" rel="noreferrer">Play in Sridu</a></p>
        <p className="muted">Opens in a new tab and only works on your home network. The first time, your browser warns about the certificate: choose Advanced, then Proceed. Finished matches show up here by themselves. This app lets go of the cameras while you're on this tab, so Sridu can use them.</p>
        {error && <p className="warn-text">{error}</p>}
      </div>
      {!!data.players?.length && (
        <div className="panel">
          <h3>Players</h3>
          <div style={{ overflowX: 'auto' }}>
            <table className="users">
              <thead><tr><th>Name</th><th>Matches</th><th>Won</th><th>3-dart average (X01)</th><th>180s</th><th>Best checkout</th><th>Best leg</th><th>Cricket marks a turn</th></tr></thead>
              <tbody>{data.players.map((p, i) => (
                <tr key={i}><td>{p.name}</td><td>{p.games}</td><td>{p.against ? `${p.wins} of ${p.against}` : '–'}</td><td>{p.average?.toFixed(1) ?? '–'}</td><td>{p.t180}</td><td>{p.bestCheckout || '–'}</td><td>{p.bestLeg ? `${p.bestLeg} darts` : '–'}</td><td>{p.marks?.toFixed(2) ?? '–'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
      {data.matches && (
        <div className="panel">
          <h3>Recent matches</h3>
          {!data.matches.length && <p className="muted">No matches yet. Play one in Sridu and it will appear here.</p>}
          {!!data.matches.length && (
            <div style={{ overflowX: 'auto' }}>
              <table className="users">
                <thead><tr><th>When</th><th>Game</th><th>Players</th><th>Winner</th></tr></thead>
                <tbody>{data.matches.map((m) => (
                  <tr key={m.date}>
                    <td>{new Date(m.date).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                    <td>{m.title}</td>
                    <td>{m.players.map((p) => `${p.name}${p.bot ? ' (bot)' : ''}: ${result(p)}`).join(', ')}</td>
                    <td>{m.unfinished ? 'Not finished' : m.winner || '–'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {(data.total ?? 0) > data.matches.length && <p className="muted small">Showing the latest {data.matches.length} of {data.total}.</p>}
        </div>
      )}
    </>
  );
}
