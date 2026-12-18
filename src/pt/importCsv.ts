// Bring your history over from Strong or Hevy: read their CSV export into Pulse sessions.
import type { ExerciseLog, SessionLog, SetLog } from './programme';

/** A small CSV reader: quoted fields, doubled quotes, commas or semicolons. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = []; let row: string[] = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
/** "2024-03-05 18:30:00", "5 Mar 2024, 18:30", "Mar 5, 2024, 6:30 PM", ISO… → ISO string. */
export function parseWhen(s: string): string | null {
  const v = s.trim(); if (!v) return null;
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)).toISOString();
  m = v.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4}),? (\d{1,2}):(\d{2})(?:\s*([AP]M))?$/i);
  if (m) { let h = +m[4]; if (m[6]) h = (h % 12) + (/p/i.test(m[6]) ? 12 : 0); return new Date(+m[3], MONTHS[m[2].toLowerCase()] ?? 0, +m[1], h, +m[5]).toISOString(); }
  m = v.match(/^([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4}),? (\d{1,2}):(\d{2})(?:\s*([AP]M))?$/i);
  if (m) { let h = +m[4]; if (m[6]) h = (h % 12) + (/p/i.test(m[6]) ? 12 : 0); return new Date(+m[3], MONTHS[m[1].toLowerCase()] ?? 0, +m[2], h, +m[5]).toISOString(); }
  const d = Date.parse(v); return Number.isFinite(d) ? new Date(d).toISOString() : null;
}
/** Strong's "1h 5m", "45m", "3600" seconds → minutes. */
const minutesOf = (s: string) => { const h = s.match(/(\d+)\s*h/), m = s.match(/(\d+)\s*m(?!s)/); if (h || m) return (+(h?.[1] ?? 0)) * 60 + +(m?.[1] ?? 0); const n = Number(s); return Number.isFinite(n) && n > 0 ? Math.round(n / 60) : 0; };
const num = (s: string | undefined) => { if (s == null || s.trim() === '') return null; const n = Number(s.replace(',', '.')); return Number.isFinite(n) ? n : null; };
const LB = 0.45359237;

export interface ImportResult { app: 'strong' | 'hevy'; sessions: SessionLog[]; sets: number; skipped: number }

/** Read a Strong or Hevy CSV export. `unit` is the weight unit for Strong exports that don't say. */
export function importCsv(text: string, unit: 'kg' | 'lb' = 'kg'): ImportResult {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('That file is empty.');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
  const hevy = head.includes('exercise_title');
  const strong = head.includes('exercise name') && head.includes('set order');
  if (!hevy && !strong) throw new Error('This doesn’t look like a Strong or Hevy export. In Strong: Settings › Export data. In Hevy: Settings › Export & import data › Export workouts.');
  const c = hevy
    ? { when: col('start_time'), end: col('end_time'), title: col('title'), ex: col('exercise_title'), kind: col('set_type'), kg: col('weight_kg'), lb: col('weight_lbs'), reps: col('reps'), secs: col('duration_seconds'), rpe: col('rpe'), note: col('description'), weight: -1, unitCol: -1, dur: -1 }
    : { when: col('date'), end: -1, title: col('workout name'), ex: col('exercise name'), kind: col('set order'), kg: -1, lb: -1, reps: col('reps'), secs: col('seconds'), rpe: col('rpe'), note: col('workout notes'), weight: col('weight'), unitCol: col('weight unit'), dur: col('duration') };
  const sessions = new Map<string, SessionLog & { _ex: Map<string, ExerciseLog> }>();
  let sets = 0, skipped = 0;
  for (const r of rows.slice(1)) {
    const at = parseWhen(r[c.when] ?? ''); const name = (r[c.ex] ?? '').trim();
    if (!at || !name) { skipped++; continue; }
    const title = (r[c.title] ?? '').trim() || 'Workout';
    const key = `${at}|${title}`;
    let s = sessions.get(key);
    if (!s) {
      let minutes = 0;
      if (hevy) { const end = parseWhen(r[c.end] ?? ''); if (end) minutes = Math.max(0, Math.round((Date.parse(end) - Date.parse(at)) / 60000)); }
      else if (c.dur >= 0) minutes = minutesOf(r[c.dur] ?? '');
      s = { at, planId: `import-${hevy ? 'hevy' : 'strong'}`, planName: hevy ? 'Hevy' : 'Strong', day: title.slice(0, 40), minutes, exercises: [], source: hevy ? 'hevy' : 'strong', ...(r[c.note]?.trim() ? { note: r[c.note].trim().slice(0, 1000) } : {}), _ex: new Map() };
      sessions.set(key, s);
    }
    let kg: number | null;
    if (hevy) kg = num(r[c.kg]) ?? (num(r[c.lb]) != null ? num(r[c.lb])! * LB : null);
    else { const w = num(r[c.weight]); const u = (c.unitCol >= 0 ? r[c.unitCol] : unit) ?? unit; kg = w == null ? null : /lb/i.test(u) ? w * LB : w; }
    if (kg != null) kg = Math.round(kg * 4) / 4; if (kg === 0) kg = null;
    const reps = num(r[c.reps]) ?? num(r[c.secs]);
    const kind = (r[c.kind] ?? '').trim().toLowerCase();
    const set: SetLog = { reps: reps == null ? null : Math.round(reps), kg, done: true, ...(kind === 'warmup' || kind === 'w' ? { warmup: true } : {}), ...(num(r[c.rpe]) ? { rpe: num(r[c.rpe])! } : {}) };
    let e = s._ex.get(name);
    if (!e) { e = { name: name.slice(0, 60), target: '', sets: [] }; s._ex.set(name, e); s.exercises.push(e); }
    e.sets.push(set); sets++;
  }
  const out = [...sessions.values()].map(({ _ex, ...s }) => { void _ex; return { ...s, exercises: s.exercises.map((e) => ({ ...e, target: String(Math.max(0, ...e.sets.filter((x) => !x.warmup).map((x) => x.reps ?? 0)) || '') })) }; })
    .sort((a, b) => a.at.localeCompare(b.at));
  return { app: hevy ? 'hevy' : 'strong', sessions: out, sets, skipped };
}
