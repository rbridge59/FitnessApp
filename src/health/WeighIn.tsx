import { useEffect, useState } from 'react';
import { BodyScale, derive, type BodyReading } from '../ble/scale';
import { getAppKey } from '../strava';
import { LineChart, Sparkline } from './Chart';

export type WeighIn = ReturnType<typeof derive> & { time: string };

const api = async <T,>(method: string, body?: unknown, q = ''): Promise<T> => {
  const res = await fetch(`/api/body${q}`, { method, headers: { 'Content-Type': 'application/json', 'X-App-Key': getAppKey() }, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Server error ${res.status}`);
  return j as T;
};

const FIELDS: { key: keyof WeighIn; label: string; unit: string; dp: number }[] = [
  { key: 'weightKg', label: 'Weight', unit: 'kg', dp: 1 },
  { key: 'fatPct', label: 'Body fat', unit: '%', dp: 1 },
  { key: 'fatKg', label: 'Fat mass', unit: 'kg', dp: 1 },
  { key: 'muscleKg', label: 'Muscle mass', unit: 'kg', dp: 1 },
  { key: 'musclePct', label: 'Muscle', unit: '%', dp: 1 },
  { key: 'fatFreeKg', label: 'Fat-free mass', unit: 'kg', dp: 1 },
  { key: 'softLeanKg', label: 'Soft lean mass', unit: 'kg', dp: 1 },
  { key: 'waterKg', label: 'Body water', unit: 'kg', dp: 1 },
  { key: 'waterPct', label: 'Body water', unit: '%', dp: 1 },
  { key: 'bmi', label: 'BMI', unit: '', dp: 1 },
  { key: 'bmrKcal', label: 'BMR', unit: 'kcal', dp: 0 },
  { key: 'impedanceOhm', label: 'Impedance', unit: 'Ω', dp: 0 },
];
const fmt = (v: number | undefined, dp: number) => (v === undefined ? '–' : v.toFixed(dp));

/** Weigh in on a Bluetooth body-composition scale (e.g. Hume Body Pod) and keep the history. */
export function BodyPodSection() {
  const [list, setList] = useState<WeighIn[]>([]);
  const [scale, setScale] = useState<BodyScale | null>(null);
  const [live, setLive] = useState<BodyReading | null>(null);
  const [status, setStatus] = useState('');
  const [raw, setRaw] = useState<string[]>([]);
  const [height, setHeight] = useState(() => Number(localStorage.getItem('heightCm')) || 0);
  const [sel, setSel] = useState<keyof WeighIn | null>(null);

  useEffect(() => { api<{ weighIns: WeighIn[] }>('GET').then((r) => setList([...r.weighIns].sort((a, b) => b.time.localeCompare(a.time))), () => {}); }, []);
  useEffect(() => { if (height) localStorage.setItem('heightCm', String(height)); }, [height]);

  const connect = async (showAll = false) => {
    setStatus(''); setRaw([]);
    try {
      const s = await BodyScale.connect(() => { setScale(null); setStatus((x) => x || 'Scale disconnected.'); }, showAll, (line) => setRaw((r) => [...r.slice(-80), line]));
      s.onReading = (r, final) => {
        setLive(r);
        if (final && r.weightKg) {
          const w: WeighIn = { ...derive(r, height || undefined), time: new Date().toISOString() };
          api('POST', w).then(() => { setList((l) => [w, ...l]); setStatus('Saved.'); }, (e) => setStatus(`Couldn't save: ${(e as Error).message}`));
        }
      };
      setScale(s); setStatus('Connected. Step on the scale barefoot and stand still until it finishes.');
    } catch (e) { if ((e as Error).name !== 'NotFoundError') setStatus((e as Error).message); }
  };
  // Keep the raw log open when exploring an unknown scale.
  useEffect(() => { if (raw.length && /standard scale format/.test(status)) document.querySelector<HTMLDetailsElement>('.raw-log')?.setAttribute('open', ''); }, [raw, status]);

  const latest = list[0];
  const series = (k: keyof WeighIn) => list.filter((w) => typeof w[k] === 'number').map((w) => [Date.parse(w.time), w[k] as number] as [number, number]).reverse();
  const shown = FIELDS.filter((f) => list.some((w) => typeof w[f.key] === 'number'));
  const selField = FIELDS.find((f) => f.key === sel);

  return (
    <section>
      <h3 className="group-title">Body Pod (Bluetooth scale)</h3>
      <div className="panel">
        <div className="adjust">
          <button onClick={() => connect()} disabled={!!scale}>{scale ? `Connected: ${scale.name}` : 'Weigh in'}</button>
          {!scale && <button className="secondary" onClick={() => connect(true)}>Can't see it? Show all devices</button>}
          <label>Your height <input type="number" min={100} max={230} value={height || ''} onChange={(e) => setHeight(+e.target.value)} /> cm</label>
          {status && <span className="muted">{status}</span>}
        </div>
        {!scale && <p className="muted small">Before connecting: step on the scale to wake it, and close the Hume app on your phone (or turn your phone's Bluetooth off), because the scale only talks to one device at a time.</p>}
        {live && (
          <div className="metrics">
            {FIELDS.map((f) => { const v = derive(live, height || undefined)[f.key] as number | undefined; return v === undefined ? null : <div key={String(f.key) + f.unit} className="metric"><span className="label">{f.label}</span><span className="value">{fmt(v, f.dp)} <small>{f.unit}</small></span></div>; })}
          </div>
        )}
        {raw.length > 0 && <details className="raw-log"><summary className="muted small">Raw scale data (for troubleshooting)</summary><pre className="cal-result">{raw.join('\n')}</pre></details>}
      </div>
      {selField && (
        <div className="panel">
          <div className="detail-head"><h2>{selField.label}</h2><button className="secondary" onClick={() => setSel(null)}>Close</button></div>
          <LineChart points={series(selField.key)} unit={selField.unit} />
        </div>
      )}
      {latest && (
        <div className="health-cards" style={{ marginTop: 10 }}>
          {shown.map((f) => (
            <button key={String(f.key) + f.unit} className={`health-card ${sel === f.key ? 'sel' : ''}`} onClick={() => setSel(f.key)}>
              <span className="label">{f.label}</span>
              <span className="value">{fmt(latest[f.key] as number | undefined, f.dp)} <small>{f.unit}</small></span>
              <Sparkline points={series(f.key).slice(-14)} />
              <span className="muted small">{new Date(latest.time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
