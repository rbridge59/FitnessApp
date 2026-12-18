// Exercise library page (#/exercises): Pulse's own guides (with moving stick-figure demos) and the
// full library of about 870 exercises with photos, searchable by name, muscle and equipment.
import { useEffect, useState } from 'react';
import { EQUIPMENT, EXERCISES, MUSCLES, filterExercises, videoSearchUrl, type Equipment, type Exercise, type Muscle } from './exercises';
import { ExerciseDemo } from './ExerciseDemo';
import { DB_EQUIPMENT, filterDb, imgUrl, loadDb, type DbExercise } from './bigdb';
import { DbDetail } from './DbDetail';
import { MAP_MUSCLES } from '../pt/muscles';

const OPEN_KEY = 'library.open';

export function ExercisesPage() {
  const [tab, setTab] = useState<'guides' | 'all'>(() => (localStorage.getItem('library.tab') === 'all' ? 'all' : 'guides'));
  useEffect(() => { localStorage.setItem('library.tab', tab); }, [tab]);
  return (
    <>
      <header><h1>Exercise library</h1></header>
      <div className="seg">
        <button className={tab === 'guides' ? 'on' : ''} onClick={() => setTab('guides')}>Pulse guides ({EXERCISES.length})</button>
        <button className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>Full library</button>
      </div>
      {tab === 'guides' ? <Guides /> : <FullLibrary />}
    </>
  );
}

function Guides() {
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState<Muscle | ''>('');
  const [kit, setKit] = useState<Equipment | ''>('');
  const [open, setOpen] = useState<string | null>(() => { const id = sessionStorage.getItem(OPEN_KEY); sessionStorage.removeItem(OPEN_KEY); return id; });
  const list = filterExercises(q, muscle, kit);
  const current = open ? EXERCISES.find((e) => e.id === open) : undefined;
  if (current) return (
    <>
      <button className="secondary" onClick={() => setOpen(null)}>← All guides</button>
      <ExerciseDetail ex={current} />
    </>
  );
  return (
    <>
      <section className="panel">
        <div className="row wrap">
          <input type="search" placeholder="Search, e.g. squat or chest" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
          <select value={muscle} onChange={(e) => setMuscle(e.target.value as Muscle | '')}><option value="">Any muscle</option>{MUSCLES.map((m) => <option key={m}>{m}</option>)}</select>
          <select value={kit} onChange={(e) => setKit(e.target.value as Equipment | '')}><option value="">Any kit</option>{EQUIPMENT.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
        </div>
        <p className="muted small">{list.length} of {EXERCISES.length} guides. Tap one for the how-to and a moving demo.</p>
      </section>
      <div className="xl-grid">
        {list.map((e) => (
          <button key={e.id} className="xl-card" onClick={() => setOpen(e.id)}>
            <ExerciseDemo pattern={e.pattern} size={96} />
            <span className="xl-name">{e.name}</span>
            <span className="muted small">{e.muscles.join(' · ')}</span>
          </button>
        ))}
        {!list.length && <p className="muted">Nothing matches. Try another word or clear the filters.</p>}
      </div>
    </>
  );
}

const PAGE = 60;
function FullLibrary() {
  const [db, setDb] = useState<DbExercise[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState<Muscle | ''>('');
  const [eq, setEq] = useState(() => localStorage.getItem('library.eq') ?? '');
  const [n, setN] = useState(PAGE);
  const [open, setOpen] = useState<DbExercise | null>(null);
  useEffect(() => { loadDb().then(setDb, (e) => setErr(e.message)); }, []);
  useEffect(() => { setN(PAGE); }, [q, muscle, eq]);
  useEffect(() => { localStorage.setItem('library.eq', eq); }, [eq]);
  if (err) return <p className="muted">{err}</p>;
  if (!db) return <p className="muted">Loading the library…</p>;
  if (open) return <><button className="secondary" onClick={() => setOpen(null)}>← All exercises</button><DbDetail ex={open} /></>;
  const list = filterDb(db, q, muscle, eq);
  return (
    <>
      <section className="panel">
        <div className="row wrap">
          <input type="search" placeholder="Search, e.g. bench, row, cable" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
          <select value={muscle} onChange={(e) => setMuscle(e.target.value as Muscle | '')}><option value="">Any muscle</option>{MAP_MUSCLES.map((m) => <option key={m}>{m}</option>)}</select>
          <select value={eq} onChange={(e) => setEq(e.target.value)}><option value="">Any equipment</option>{DB_EQUIPMENT.map((k) => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}</select>
        </div>
        <p className="muted small">{list.length} of {db.length} exercises. Photos and steps from the Free Exercise DB (public domain).</p>
      </section>
      <div className="xl-grid">
        {list.slice(0, n).map((e) => (
          <button key={e.id} className="xl-card" onClick={() => setOpen(e)}>
            <img src={imgUrl(e, 0)} width={96} height={72} alt="" loading="lazy" className="db-thumb" />
            <span className="xl-name">{e.name}</span>
            <span className="muted small">{e.eq} · {e.p.join(', ')}</span>
          </button>
        ))}
      </div>
      {list.length > n && <button className="secondary" onClick={() => setN(n + PAGE)}>Show more ({list.length - n} left)</button>}
    </>
  );
}

export function ExerciseDetail({ ex, compact = false }: { ex: Exercise; compact?: boolean }) {
  return (
    <section className={`panel xl-detail ${compact ? 'compact' : ''}`}>
      <div className="xl-head">
        <ExerciseDemo pattern={ex.pattern} size={compact ? 140 : 220} />
        <div>
          {!compact && <h2>{ex.name}</h2>}
          <p className="muted small">{ex.muscles.join(' · ')} · {ex.equipment.map((k) => EQUIPMENT.find((x) => x.id === k)?.label).join(' or ')} · {ex.level}</p>
          <a className="xl-video" href={videoSearchUrl(ex)} target="_blank" rel="noreferrer">▶ Watch a video</a>
        </div>
      </div>
      <h4>How to</h4>
      <ol>{ex.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      <h4>Watch out for</h4>
      <ul>{ex.mistakes.map((s) => <li key={s}>{s}</li>)}</ul>
      {(ex.easier || ex.harder) && <p className="small">{ex.easier && <><b>Easier:</b> {ex.easier} </>}{ex.harder && <><b>Harder:</b> {ex.harder}</>}</p>}
    </section>
  );
}
