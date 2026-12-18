// "My gyms": plates, bars, dumbbells and machine stacks for each place you train, and where it is.
import { useState } from 'react';
import { DEFAULT_BARS, barLabel, defaultGym, homeGym, type Gym } from './plates';

const nums = (s: string) => s.split(/[\s,;]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export function GymsEditor({ gyms, onSave }: { gyms: Gym[]; onSave: (g: Gym[]) => Promise<void> }) {
  const [list, setList] = useState<Gym[]>(() => clone(gyms));
  const [i, setI] = useState(0);
  const [msg, setMsg] = useState('');
  const g = list[i];
  const edit = (fn: (g: Gym) => void) => setList((l) => { const n = clone(l); fn(n[i]); return n; });
  const here = () => {
    setMsg('Finding you…');
    navigator.geolocation.getCurrentPosition((p) => { edit((x) => { x.lat = Math.round(p.coords.latitude * 1e5) / 1e5; x.lon = Math.round(p.coords.longitude * 1e5) / 1e5; }); setMsg('Location saved. Pulse will pick this gym when you start a session here.'); }, (e) => setMsg(`Couldn’t get your location: ${e.message}`), { enableHighAccuracy: true, timeout: 15000 });
  };
  const save = async () => { try { await onSave(list); setMsg('Saved.'); } catch (e) { setMsg((e as Error).message); } };

  return (
    <section className="panel gyms">
      <h3>My gyms</h3>
      <p className="muted small">Each gym keeps its own plates, bars, dumbbells and machine stacks. Targets are rounded to weights you can actually load there, and barbell sets show the plates for each side.</p>
      <div className="row wrap">
        {list.map((x, j) => <button key={x.id} className={j === i ? 'primary' : 'secondary'} onClick={() => setI(j)}>{x.name}</button>)}
        <button className="secondary" onClick={() => { setList([...list, defaultGym(`Gym ${list.length + 1}`)]); setI(list.length); }}>+ Gym</button>
        <button className="secondary" onClick={() => { setList([...list, homeGym()]); setI(list.length); }}>+ Home set-up</button>
      </div>
      {!g ? <p className="muted">No gyms yet. Add one to get plate maths for your own kit (without one, a standard 20 kg bar and plates are assumed).</p> : (
        <div className="gym-edit">
          <label>Name <input value={g.name} onChange={(e) => edit((x) => { x.name = e.target.value; })} /></label>
          <h4>Bars (kg)</h4>
          <div className="row wrap">
            {(Object.keys(DEFAULT_BARS) as (keyof typeof DEFAULT_BARS)[]).map((k) => (
              <label key={k} className="check"><input type="checkbox" checked={g.bars[k] != null} onChange={(e) => edit((x) => { if (e.target.checked) x.bars[k] = DEFAULT_BARS[k]; else delete x.bars[k]; })} /> {barLabel(k)}
                {g.bars[k] != null && <input type="number" step={0.5} min={0} style={{ width: 64 }} value={g.bars[k]} onChange={(e) => edit((x) => { x.bars[k] = Number(e.target.value) || 0; })} />}
              </label>
            ))}
          </div>
          <h4>Plates (pairs you own)</h4>
          <div className="row wrap">
            {g.plates.map((p, j) => (
              <span key={j} className="plate-chip">
                <input type="number" step={0.25} min={0} style={{ width: 60 }} value={p.kg} onChange={(e) => edit((x) => { x.plates[j].kg = Number(e.target.value) || 0; })} /> kg ×
                <input type="number" min={0} max={20} style={{ width: 48 }} value={p.pairs} onChange={(e) => edit((x) => { x.plates[j].pairs = Number(e.target.value) || 0; })} />
                <button className="link danger" onClick={() => edit((x) => { x.plates.splice(j, 1); })}>✕</button>
              </span>
            ))}
            <button className="secondary" onClick={() => edit((x) => { x.plates.push({ kg: 0.5, pairs: 1 }); })}>+ Plate</button>
          </div>
          <h4>Dumbbells (kg)</h4>
          <input style={{ width: '100%' }} defaultValue={g.dumbbells.join(', ')} key={`db-${g.id}`} onBlur={(e) => edit((x) => { x.dumbbells = [...new Set(nums(e.target.value))].sort((a, b) => a - b); })} placeholder="e.g. 2, 4, 6, 8, 10, 12.5, 15" />
          <h4>Machine stacks</h4>
          <p className="muted small">Name it as it appears in your plan (e.g. “Leg press” or “Lat pulldown”) and list the stack, odd steps included.</p>
          {g.machines.map((m, j) => (
            <div key={j} className="row">
              <input value={m.name} placeholder="Machine" onChange={(e) => edit((x) => { x.machines[j].name = e.target.value; })} />
              <input style={{ flex: 1 }} defaultValue={m.stack.join(', ')} key={`m-${g.id}-${j}`} placeholder="5, 10, 15, 20, 22.5, 25…" onBlur={(e) => edit((x) => { x.machines[j].stack = [...new Set(nums(e.target.value))].sort((a, b) => a - b); })} />
              <button className="link danger" onClick={() => edit((x) => { x.machines.splice(j, 1); })}>✕</button>
            </div>
          ))}
          <button className="secondary" onClick={() => edit((x) => { x.machines.push({ name: '', stack: [] }); })}>+ Machine</button>
          <h4>Where is it?</h4>
          <div className="row wrap">
            <button className="secondary" onClick={here}>📍 I’m here now</button>
            {g.lat != null ? <span className="muted small">Saved ({g.lat}, {g.lon}). <button className="link" onClick={() => edit((x) => { delete x.lat; delete x.lon; })}>Forget</button></span> : <span className="muted small">Not set.</span>}
          </div>
          <div className="row wrap" style={{ marginTop: 12 }}>
            <button className="link danger" onClick={() => { if (confirm(`Remove ${g.name}?`)) { setList(list.filter((_, j) => j !== i)); setI(0); } }}>Remove this gym</button>
            <span style={{ flex: 1 }} />
          </div>
        </div>
      )}
      <div className="row"><span style={{ flex: 1 }} /><button className="primary" onClick={save}>Save gyms</button></div>
      {msg && <p className="muted small">{msg}</p>}
    </section>
  );
}
