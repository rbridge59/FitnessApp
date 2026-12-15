// Coach tips panel (before a workout) and coach feedback (after it).
import { useEffect, useState } from 'react';
import { api, type Insights } from '../api';
import { feedbackFor, tipsFor, type Done, type Shape } from '../coach/tips';

let readinessCache: { at: number; v: number | null } | null = null;
async function readiness(): Promise<number | null> {
  if (readinessCache && Date.now() - readinessCache.at < 10 * 60_000) return readinessCache.v;
  try { const r = await api<Insights>('/api/insights'); readinessCache = { at: Date.now(), v: r.readiness?.score ?? null }; }
  catch { readinessCache = { at: Date.now(), v: null }; }
  return readinessCache.v;
}

export function CoachTips({ shape }: { shape: Shape | null }) {
  const [r, setR] = useState<number | null>(null);
  const [open, setOpen] = useState(() => localStorage.getItem('coachTips') !== '0');
  useEffect(() => { void readiness().then(setR); }, []);
  if (!shape) return null;
  const t = tipsFor(shape, { readiness: r, hour: new Date().getHours() });
  return (
    <section className="panel coach-tips">
      <button className="link coach-head" onClick={() => { localStorage.setItem('coachTips', open ? '0' : '1'); setOpen(!open); }}>🧑‍🏫 Coach tips {open ? '▾' : '▸'}</button>
      {open && <><p><strong>{t.focus}</strong></p><ul>{t.tips.map((x) => <li key={x}>{x}</li>)}</ul></>}
    </section>
  );
}

export function CoachFeedback({ shape, done }: { shape: Shape | null; done: Done }) {
  if (!shape || done.durationS < 120) return null;
  return (
    <section className="panel coach-tips">
      <strong>🧑‍🏫 Coach's verdict</strong>
      <ul>{feedbackFor(shape, done).map((x) => <li key={x}>{x}</li>)}</ul>
    </section>
  );
}
