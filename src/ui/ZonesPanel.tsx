// Your training zones (bike power, run pace, row split), with automatic updates on or off.
import { useEffect, useState } from 'react';
import { loadZones, saveZones } from '../coach/zonesStore';
import { fmtSplit, kmhToPace, paceZones, powerZones, rowZones, type ZoneSettings } from '../sim/zones';

export function ZonesPanel({ compact = false }: { compact?: boolean }) {
  const [z, setZ] = useState<ZoneSettings | null>(null);
  const [tab, setTab] = useState<'bike' | 'run' | 'row'>('bike');
  useEffect(() => { void loadZones().then(setZ); const on = () => void loadZones().then(setZ); window.addEventListener('zones-updated', on); return () => window.removeEventListener('zones-updated', on); }, []);
  if (!z) return null;
  const set = (p: Partial<ZoneSettings>) => { const n = { ...z, ...p }; setZ(n); void saveZones(p); };
  const pace = z.thresholdKmh ? kmhToPace(z.thresholdKmh) : '';
  return (
    <section className="panel">
      <h3>Your zones</h3>
      <div className="adjust">
        <label>FTP <input type="number" min={60} max={600} defaultValue={z.ftp} key={`f${z.ftp}`} onBlur={(e) => { const v = +e.target.value; if (v >= 60 && v !== z.ftp) set({ ftp: v }); }} style={{ width: 70 }} /> W</label>
        <label>Run threshold pace <input type="text" defaultValue={pace} key={`r${pace}`} placeholder="5:30" style={{ width: 60 }} onBlur={(e) => { const [m, s] = e.target.value.split(':').map(Number); const sec = m * 60 + (s || 0); if (sec >= 150 && sec <= 900) set({ thresholdKmh: Math.round((3600 / sec) * 10) / 10 }); }} /> /km</label>
        <label>2K row split <input type="text" defaultValue={z.split2kS ? fmtSplit(z.split2kS) : ''} key={`s${z.split2kS}`} placeholder="2:05" style={{ width: 60 }} onBlur={(e) => { const [m, s] = e.target.value.split(':').map(Number); const sec = m * 60 + (s || 0); if (sec >= 75 && sec <= 240) set({ split2kS: sec }); }} /> /500 m</label>
        <label className="check"><input type="checkbox" checked={z.auto !== false} onChange={(e) => set({ auto: e.target.checked })} /> Update automatically as I get fitter</label>
      </div>
      {!compact && <>
        <div className="seg">{(['bike', 'run', 'row'] as const).map((t) => <button key={t} className={tab === t ? '' : 'secondary'} onClick={() => setTab(t)}>{t === 'bike' ? 'Bike power' : t === 'run' ? 'Run pace' : 'Row split'}</button>)}</div>
        <table className="zone-table"><tbody>
          {tab === 'bike' && powerZones(z.ftp).map((x) => <tr key={x.n}><th>Z{x.n} {x.name}</th><td>{x.n === 7 ? `${x.lo}+ W` : `${x.lo}–${x.hi} W`}</td><td className="muted">{x.feel}</td></tr>)}
          {tab === 'run' && (z.thresholdKmh ? paceZones(z.thresholdKmh).map((x) => <tr key={x.n}><th>Z{x.n} {x.name}</th><td>{kmhToPace(x.lo)}–{kmhToPace(x.hi)} /km</td><td>{x.lo}–{x.hi} km/h</td><td className="muted">{x.feel}</td></tr>) : <tr><td className="muted">Enter your threshold pace, or run the 30-minute test in your plan.</td></tr>)}
          {tab === 'row' && (z.split2kS ? rowZones(z.split2kS).map((x) => <tr key={x.n}><th>Z{x.n} {x.name}</th><td>{fmtSplit(x.lo)}–{fmtSplit(x.hi)} /500 m</td><td className="muted">{x.feel}</td></tr>) : <tr><td className="muted">Enter your 2K split, or do the 2K test on the rower.</td></tr>)}
        </tbody></table>
        {!!z.history?.length && <details><summary className="muted">Zone changes</summary><ul>{[...z.history].reverse().slice(0, 10).map((h) => <li key={h.at + h.what}>{h.at.slice(0, 10)}: {h.what === 'ftp' ? `FTP ${h.from} → ${h.to} W` : h.what === 'run' ? `Run threshold ${kmhToPace(h.from)} → ${kmhToPace(h.to)} /km` : `2K split ${fmtSplit(h.from)} → ${fmtSplit(h.to)}`} <span className="muted">({h.why})</span></li>)}</ul></details>}
      </>}
      <p className="muted small">Zones go up automatically when a workout shows a best 20-minute effort above them. They only go down after a test (ramp test, 30-minute run, 2K row), so one off day never lowers them.</p>
    </section>
  );
}

/** A small pop-up when zones are raised automatically. */
export function ZoneToast() {
  const [msg, setMsg] = useState('');
  useEffect(() => {
    const on = (e: Event) => {
      const list = (e as CustomEvent<{ what: string; from: number; to: number }[]>).detail;
      setMsg(list.map((c) => (c.what === 'ftp' ? `FTP up to ${c.to} W` : c.what === 'run' ? `Run threshold up to ${kmhToPace(c.to)} /km` : `2K split now ${fmtSplit(c.to)}`)).join(' · '));
      setTimeout(() => setMsg(''), 12000);
    };
    window.addEventListener('zones-updated', on); return () => window.removeEventListener('zones-updated', on);
  }, []);
  return msg ? <div className="zone-toast" onClick={() => setMsg('')}>🎉 You're getting fitter! {msg}. Your workout targets now use the new zones.</div> : null;
}
