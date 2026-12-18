// Import workout history from Strong or Hevy (CSV export).
import { useState } from 'react';
import { importCsv, type ImportResult } from './importCsv';
import { importLogs, type PtDoc } from './api';

export function ImportView({ onDone }: { onDone: (pt: PtDoc, msg: string) => void }) {
  const [res, setRes] = useState<ImportResult | null>(null);
  const [text, setText] = useState('');
  const [unit, setUnit] = useState<'kg' | 'lb'>('kg');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const read = (t: string, u = unit) => { setText(t); setMsg(''); try { setRes(importCsv(t, u)); } catch (e) { setRes(null); setMsg((e as Error).message); } };
  const go = async () => {
    if (!res) return; setBusy(true);
    try { const r = await importLogs(res.sessions); onDone(r.pt, `Imported ${r.added} session${r.added === 1 ? '' : 's'} from ${res.app === 'hevy' ? 'Hevy' : 'Strong'}${res.sessions.length - r.added ? ` (${res.sessions.length - r.added} were already here)` : ''}.`); }
    catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="panel">
      <h3>Import from Strong or Hevy</h3>
      <ul className="small muted">
        <li><b>Strong</b>: Settings › Export data › CSV.</li>
        <li><b>Hevy</b>: Settings › Export &amp; import data › Export workouts.</li>
      </ul>
      <p className="muted small">Sessions go into your PT history (records, progress curves, muscle map and targets use them) and into History. Importing the same file twice doesn’t double up.</p>
      <div className="row wrap">
        <input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) read(await f.text()); }} />
        <label>Strong weights in <select value={unit} onChange={(e) => { const u = e.target.value as 'kg' | 'lb'; setUnit(u); if (text) read(text, u); }}><option value="kg">kg</option><option value="lb">lb</option></select></label>
      </div>
      {res && (
        <div style={{ marginTop: 10 }}>
          <p>Found <b>{res.sessions.length}</b> sessions and <b>{res.sets}</b> sets from {res.app === 'hevy' ? 'Hevy' : 'Strong'}{res.sessions.length ? `, ${new Date(res.sessions[0].at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })} to ${new Date(res.sessions.at(-1)!.at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}` : ''}.{res.skipped ? ` ${res.skipped} rows couldn’t be read.` : ''}</p>
          <button className="primary" disabled={busy || !res.sessions.length} onClick={go}>{busy ? 'Importing…' : 'Import'}</button>
        </div>
      )}
      {msg && <p className="muted small">{msg}</p>}
    </section>
  );
}
