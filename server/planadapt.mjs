// My week, server side: easing off or swapping sessions when recovery is poor, and the weekly report.
// The browser builds the workouts; the server works on the session list it keeps with the plan (`cache`)
// and records changes ({ type, minutes, skip }) that the browser turns back into workouts.
import { strain, dayKey, weekStart, inRange } from './wellbeing.mjs';

const DAY = 86400_000;
export const HARD = ['threshold', 'vo2', 'sprint', 'test', 'sweetspot'];
const NAMES = { recovery: 'Recovery', endurance: 'Endurance', long: 'Long steady', tempo: 'Tempo', sweetspot: 'Sweet spot', threshold: 'Threshold', vo2: 'Hard intervals', sprint: 'Sprints', test: 'Fitness test', walk: 'Walk', strength: 'Strength' };
const MACHINE = { bike: 'bike', run: 'run', row: 'row', strength: 'strength' };
const nameOf = (machine, type) => (machine === 'strength' ? 'Strength session' : `${NAMES[type] ?? type} ${MACHINE[machine] ?? machine}`);
const r5 = (m) => Math.max(20, Math.round(m / 5) * 5);
const addDays = (s, n) => { const d = new Date(`${s}T12:00:00`); d.setDate(d.getDate() + n); return dayKey(d.getTime()); };

/**
 * How hard today can be, from the recovery score and its parts. HRV well below usual or a very short
 * night pull it down even when the other parts look fine.
 */
export function effectiveRecovery(recovery) {
  if (!recovery || recovery.score === null || recovery.score === undefined) return null;
  let s = recovery.score;
  const part = (k) => recovery.parts?.find((p) => p.key === k);
  const hrv = part('hrv'), sleep = part('sleep');
  if (hrv && hrv.score <= 40) s = Math.min(s, 49);       // HRV 20%+ below usual
  else if (hrv && hrv.score <= 70) s = Math.min(s, 62);  // 10%+ below usual
  if (sleep && sleep.score <= 66) s = Math.min(s, 55);   // about 5 hours or less
  return Math.round(s);
}

/** What to do with one session at a given recovery: null (keep), or { type, minutes, skip, why, moveOriginal }. */
export function adjustSession(sess, eff) {
  if (eff === null || eff >= 67) return null;
  const { type, minutes, machine } = sess;
  if (machine === 'strength') return eff < 40 ? { skip: true, why: 'rest day instead of strength' } : null;
  if (eff < 40) {
    if (type === 'recovery') return null;
    return { type: 'recovery', minutes: Math.min(30, minutes), why: 'easy recovery instead', moveOriginal: HARD.includes(type) || type === 'long' };
  }
  if (eff < 55) {
    if (type === 'test') return { type: 'endurance', minutes: r5(Math.min(45, minutes)), why: 'test moved, steady session today', moveOriginal: true };
    if (['threshold', 'vo2', 'sprint', 'sweetspot'].includes(type)) return { type: 'tempo', minutes: r5(minutes * 0.8), why: 'intervals eased to tempo and shortened' };
    if (type === 'long') return { type: 'endurance', minutes: r5(minutes * 0.75), why: 'long session shortened' };
    if (type === 'tempo') return { type: 'endurance', minutes, why: 'tempo eased to steady' };
    return null;
  }
  // 55–66: take the top off.
  if (type === 'test') return { type: 'endurance', minutes: r5(Math.min(45, minutes)), why: 'test moved to a fresher day', moveOriginal: true };
  if (type === 'vo2' || type === 'sprint') return { type: 'threshold', minutes, why: 'hard intervals eased to threshold' };
  if (type === 'threshold') return { type: 'sweetspot', minutes, why: 'threshold eased to sweet spot' };
  if (type === 'long') return { type: 'long', minutes: r5(minutes * 0.85), why: 'long session trimmed' };
  return null;
}

/** A free day for a moved session: in the next 4 days, nothing planned, not next to a hard session. */
function freeDayFor(cache, today) {
  const busy = new Set(cache.filter((s) => !s.skipped).map((s) => s.date));
  const hardDays = new Set(cache.filter((s) => !s.skipped && (HARD.includes(s.type) || s.type === 'long')).map((s) => s.date));
  for (let i = 2; i <= 4; i++) {
    const d = addDays(today, i);
    if (!busy.has(d) && !hardDays.has(addDays(d, -1)) && !hardDays.has(addDays(d, 1))) return d;
  }
  return null;
}

/**
 * Check today's sessions against recovery. Returns the updated plan and what changed (or null when nothing did).
 * `done` = ids already completed. Runs once a day unless `force`.
 */
export function adaptPlan(plan, { recovery, done = [], now = Date.now(), force = false }) {
  if (!plan?.cache?.length || plan.autoAdapt === false) return { plan, applied: null };
  const today = dayKey(now);
  if (plan.adaptedOn === today && !force) return { plan, applied: null };
  const eff = effectiveRecovery(recovery);
  const next = { ...plan, adaptedOn: today, changes: { ...(plan.changes ?? {}) }, added: [...(plan.added ?? [])], cache: [...plan.cache] };
  if (eff === null) return { plan: next, applied: null };
  const todays = next.cache.filter((s) => s.date === today && !s.skipped && !done.includes(s.id) && !next.changes[s.id]);
  const lines = [], ids = [], addedIds = [];
  for (const s of todays) {
    const a = adjustSession(s, eff);
    if (!a) continue;
    const at = new Date(now).toISOString();
    const note = `Recovery ${eff}: ${a.why}.`;
    next.changes[s.id] = a.skip ? { skip: true, by: 'recovery', note, at } : { type: a.type, minutes: a.minutes, by: 'recovery', note, at };
    ids.push(s.id);
    const newTitle = a.skip ? 'rest' : `${nameOf(s.machine, a.type)}, ${a.minutes} min`;
    next.cache = next.cache.map((c) => (c.id === s.id ? (a.skip ? { ...c, skipped: true } : { ...c, type: a.type, minutes: a.minutes, title: nameOf(s.machine, a.type) }) : c));
    let moved = '';
    if (a.moveOriginal) {
      const d = freeDayFor(next.cache, today);
      if (d) {
        const id = `${s.id}-mv`;
        if (!next.added.some((x) => x.id === id)) {
          next.added.push({ id, date: d, machine: s.machine, type: s.type, minutes: s.minutes, note: `Moved from ${today} (recovery ${eff})` });
          next.cache.push({ id, date: d, machine: s.machine, type: s.type, title: s.title, minutes: s.minutes });
          addedIds.push(id);
          moved = ` ${s.title} moved to ${new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })}.`;
        }
      }
    }
    lines.push(`${s.title} is now ${newTitle}.${moved}`);
  }
  if (!lines.length) return { plan: next, applied: null };
  const why = (recovery.parts ?? []).filter((p) => p.score < 70).map((p) => p.note).slice(0, 2).join(', ');
  const message = `Recovery ${eff}${why ? ` (${why})` : ''}. ${lines.join(' ')}`;
  next.lastAdapt = { date: today, ids, addedIds, message, recovery: eff };
  return { plan: next, applied: next.lastAdapt };
}

/** Undo today's recovery changes. */
export function undoAdapt(plan) {
  const la = plan?.lastAdapt;
  if (!la) return plan;
  const changes = { ...(plan.changes ?? {}) };
  for (const id of la.ids) if (changes[id]?.by === 'recovery') delete changes[id];
  return { ...plan, changes, added: (plan.added ?? []).filter((a) => !la.addedIds.includes(a.id)), lastAdapt: { ...la, undone: true } };
}

// ---------- Weekly report ----------
const sum = (v) => v.reduce((a, b) => a + b, 0);
const mean = (v) => (v.length ? sum(v) / v.length : undefined);

/** Training load for a span (TRIMP-style, heart-rate weighted where there is heart rate), day by day. */
function loadBetween(workouts, profile, from, to) {
  let total = 0;
  for (let t = from + DAY / 2; t < to; t += DAY) total += strain({ workouts, profile, now: t }).load;
  return Math.round(total);
}

/**
 * The report for the week starting `from` (a Monday, ms). Uses the plan's session list, completed ids,
 * saved workouts (with plan scores), daily recovery/sleep history and zone changes.
 */
export function weeklyReport({ plan, done = [], workouts = [], profile = {}, history = [], from, now = Date.now() }) {
  const to = from + 7 * DAY;
  const fromKey = dayKey(from), toKey = dayKey(to);
  const inWeek = (d) => d >= fromKey && d < toKey;
  const planned = (plan?.cache ?? []).filter((s) => inWeek(s.date) && !s.skipped);
  const doneIds = new Set(done);
  const plannedDone = planned.filter((s) => doneIds.has(s.id));
  const sofar = planned.filter((s) => s.date < dayKey(now));
  const missed = sofar.filter((s) => !doneIds.has(s.id));
  const ws = inRange(workouts, from, to);
  const minutes = Math.round(sum(ws.map((w) => w.durationS / 60)));
  const byKind = {};
  for (const w of ws) byKind[w.kind] = Math.round((byKind[w.kind] ?? 0) + w.durationS / 60);
  const load = loadBetween(workouts, profile, from, Math.min(to, now + DAY));
  const prior = [1, 2, 3, 4].map((i) => loadBetween(workouts, profile, from - i * 7 * DAY, from - (i - 1) * 7 * DAY));
  const usual = mean(prior.filter((x) => x > 0));
  const loadRatio = usual ? Math.round((load / usual) * 100) / 100 : null;
  const scored = ws.filter((w) => typeof w.score?.overall === 'number');
  const avgScore = scored.length ? Math.round(mean(scored.map((w) => w.score.overall))) : null;
  const best = scored.length ? scored.reduce((a, b) => (b.score.overall > a.score.overall ? b : a)) : null;
  const zones = (profile.zoneHistory ?? []).filter((z) => { const t = Date.parse(z.at); return t >= from && t < to; });
  const days = history.filter((h) => inWeek(h.day));
  const rec = mean(days.map((d) => d.recovery).filter((v) => typeof v === 'number'));
  const sleepH = mean(days.map((d) => d.sleepH).filter((v) => typeof v === 'number'));
  const eased = Object.values(plan?.changes ?? {}).filter((c) => c.by === 'recovery' && inWeek(dayKey(Date.parse(c.at)))).length;
  const nextWeek = (plan?.cache ?? []).filter((s) => s.date >= toKey && s.date < dayKey(to + 7 * DAY) && !s.skipped);
  const key = nextWeek.filter((s) => HARD.includes(s.type) || s.type === 'long');

  const lines = [];
  if (planned.length) lines.push(`Plan: ${plannedDone.length} of ${planned.length} sessions done${missed.length ? `, ${missed.length} missed` : ''}.`);
  lines.push(`Training: ${ws.length} session${ws.length === 1 ? '' : 's'}, ${Math.floor(minutes / 60)} h ${minutes % 60} min${Object.keys(byKind).length ? ` (${Object.entries(byKind).map(([k, m]) => `${k} ${m} min`).join(', ')})` : ''}.`);
  if (loadRatio !== null) lines.push(`Load ${load}, ${loadRatio > 1.3 ? `a big jump on your usual ${Math.round(usual)}; keep next week steady` : loadRatio < 0.8 ? `lighter than your usual ${Math.round(usual)}` : `in line with your usual ${Math.round(usual)}`}.`);
  else if (load) lines.push(`Load ${load}.`);
  if (avgScore !== null) lines.push(`Workouts hit the plan at ${avgScore}% on average${best ? `; best was ${best.name} (${best.score.overall}%)` : ''}.`);
  for (const z of zones) lines.push(z.what === 'ftp' ? `FTP up from ${z.from} to ${z.to} W.` : z.what === 'run' ? `Run threshold up to ${z.to} km/h.` : `2K row split now ${Math.floor(z.to / 60)}:${String(Math.round(z.to % 60)).padStart(2, '0')}.`);
  if (rec !== undefined) lines.push(`Recovery averaged ${Math.round(rec)}${sleepH !== undefined ? `, sleep ${sleepH.toFixed(1)} h a night` : ''}${eased ? `; ${eased} session${eased > 1 ? 's were' : ' was'} eased for it` : ''}.`);
  if (nextWeek.length) lines.push(`Next week: ${nextWeek.length} sessions${key.length ? `, key ones ${key.map((s) => s.title.toLowerCase()).join(', ')}` : ''}.`);

  const pct = planned.length ? plannedDone.length / planned.length : null;
  const headline = pct === null ? (ws.length ? 'Your week in training' : 'A quiet week')
    : pct >= 0.9 ? 'Every session done. Great week.' : pct >= 0.7 ? 'A solid week' : pct >= 0.4 ? 'Part of the plan done' : 'A tough week to fit training in';
  return {
    week: fromKey, headline, lines,
    plan: { planned: planned.length, done: plannedDone.length, missed: missed.map((s) => s.title) },
    training: { sessions: ws.length, minutes, byKind, load, usualLoad: usual ? Math.round(usual) : null, loadRatio },
    scores: { avg: avgScore, best: best ? { name: best.name, score: best.score.overall } : null },
    zones, recovery: rec !== undefined ? Math.round(rec) : null, sleepH: sleepH !== undefined ? Math.round(sleepH * 10) / 10 : null, eased,
    nextWeek: nextWeek.map((s) => ({ date: s.date, title: s.title, minutes: s.minutes })),
  };
}

/** The Monday of the week to report: last week, or this week so far when `current`. */
export const reportWeek = (now = Date.now(), current = false) => weekStart(now) - (current ? 0 : 7 * DAY);
