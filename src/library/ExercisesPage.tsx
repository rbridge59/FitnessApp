// Exercise library page (#/exercises): search and filter, then how to do each move with an animated demo.
import { useState } from 'react';
import { EQUIPMENT, EXERCISES, MUSCLES, filterExercises, videoSearchUrl, type Equipment, type Exercise, type Muscle } from './exercises';
import { ExerciseDemo } from './ExerciseDemo';

const OPEN_KEY = 'library.open';

export function ExercisesPage() {
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState<Muscle | ''>('');
  const [kit, setKit] = useState<Equipment | ''>('');
  const [open, setOpen] = useState<string | null>(() => { const id = sessionStorage.getItem(OPEN_KEY); sessionStorage.removeItem(OPEN_KEY); return id; });
  const list = filterExercises(q, muscle, kit);
  const current = open ? EXERCISES.find((e) => e.id === open) : undefined;
  if (current) return (
    <>
      <header><h1>Exercise library</h1></header>
      <button className="secondary" onClick={() => setOpen(null)}>← All exercises</button>
      <ExerciseDetail ex={current} />
    </>
  );
  return (
    <>
      <header><h1>Exercise library</h1></header>
      <section className="panel">
        <div className="row wrap">
          <input type="search" placeholder="Search, e.g. squat or chest" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
          <select value={muscle} onChange={(e) => setMuscle(e.target.value as Muscle | '')}><option value="">Any muscle</option>{MUSCLES.map((m) => <option key={m}>{m}</option>)}</select>
          <select value={kit} onChange={(e) => setKit(e.target.value as Equipment | '')}><option value="">Any kit</option>{EQUIPMENT.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
        </div>
        <p className="muted small">{list.length} of {EXERCISES.length} exercises. Tap one for the how-to and a moving demo.</p>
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
