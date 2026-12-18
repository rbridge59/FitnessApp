// One exercise from the full library: start and end photos flipped as a demo, steps and muscles.
import { useEffect, useState } from 'react';
import { DB_MUSCLE, LEVEL, imgUrl, type DbExercise } from './bigdb';

export function DbDemo({ ex, size = 220 }: { ex: DbExercise; size?: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (ex.im.length < 2 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setI((v) => (v + 1) % ex.im.length), 1100);
    return () => clearInterval(t);
  }, [ex]);
  return <img className="db-demo" src={imgUrl(ex, i)} width={size} height={Math.round(size * 0.75)} alt={`${ex.name} demo`} loading="lazy" />;
}

export function DbDetail({ ex, compact = false }: { ex: DbExercise; compact?: boolean }) {
  const label = (list: string[]) => [...new Set(list.map((m) => DB_MUSCLE[m] ?? m))].join(' · ');
  return (
    <section className={`panel xl-detail ${compact ? 'compact' : ''}`}>
      <div className="xl-head">
        <DbDemo ex={ex} size={compact ? 160 : 260} />
        <div>
          {!compact && <h2>{ex.name}</h2>}
          <p className="small"><b>Works:</b> {label(ex.p)}{ex.s.length ? <span className="muted"> · helpers: {label(ex.s)}</span> : null}</p>
          <p className="muted small">{ex.eq[0].toUpperCase() + ex.eq.slice(1)} · {LEVEL[ex.lv]} · {ex.c}</p>
          <a className="xl-video" href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`how to do ${ex.name} proper form`)}`} target="_blank" rel="noreferrer">▶ Watch a video</a>
        </div>
      </div>
      <h4>How to</h4>
      <ol>{ex.st.map((s, k) => <li key={k}>{s}</li>)}</ol>
      <p className="muted small">Photos and steps: Free Exercise DB (public domain).</p>
    </section>
  );
}
