// Blood test results and the "virtual doctor" context: pure helpers (no I/O), so they can be tested.
import { daily, sleepHours, weekSummary, readiness, illnessCheck } from './wellbeing.mjs';

export const CATEGORIES = ['Blood count', 'Heart & cholesterol', 'Metabolism & diabetes', 'Liver', 'Kidney', 'Thyroid', 'Hormones', 'Iron', 'Vitamins & minerals', 'Inflammation', 'Muscle', 'Cancer markers', 'Urine', 'Other'];
export const FLAGS = ['low', 'normal', 'high', 'borderline', 'unknown'];

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Work out a flag from the reference range when the lab didn't print one. */
export function flagFor({ value, low, high, flag }) {
  if (FLAGS.includes(flag) && flag !== 'unknown') return flag;
  if (value === null || value === undefined) return 'unknown';
  if (low !== null && low !== undefined && value < low) return 'low';
  if (high !== null && high !== undefined && value > high) return 'high';
  if ((low ?? null) === null && (high ?? null) === null) return 'unknown';
  // Within 5% of either edge of the range counts as borderline.
  const span = (high ?? value) - (low ?? 0);
  if (span > 0 && high !== null && high !== undefined && value > high - span * 0.05) return 'borderline';
  if (span > 0 && low !== null && low !== undefined && value < low + span * 0.05) return 'borderline';
  return 'normal';
}

/** Clean up one marker as typed in or read by the AI. */
export function cleanMarker(m) {
  const name = String(m.name ?? '').trim().slice(0, 120);
  const value = num(m.value), low = num(m.low), high = num(m.high);
  const out = {
    name,
    key: slug(m.key || m.canonical || name),
    category: CATEGORIES.includes(m.category) ? m.category : 'Other',
    value, unit: String(m.unit ?? '').trim().slice(0, 30), low, high,
    text: m.text ? String(m.text).slice(0, 200) : undefined,
    refText: m.refText ? String(m.refText).slice(0, 80) : undefined,
  };
  out.flag = flagFor({ value, low, high, flag: m.flag });
  return out;
}

/** Clean up a whole report before saving it. */
export function cleanReport(r, id, now = new Date()) {
  const takenOn = /^\d{4}-\d{2}-\d{2}$/.test(r.takenOn ?? '') ? r.takenOn : now.toISOString().slice(0, 10);
  return {
    id, takenOn,
    lab: String(r.lab ?? '').slice(0, 120),
    note: r.note ? String(r.note).slice(0, 1000) : undefined,
    markers: (Array.isArray(r.markers) ? r.markers : []).map(cleanMarker).filter((m) => m.name && (m.value !== null || m.text)).slice(0, 300),
    addedAt: r.addedAt ?? now.toISOString(),
  };
}

/** Every marker's history across reports, oldest first, keyed by its short name. */
export function markerTrends(reports = []) {
  const out = {};
  for (const r of [...reports].sort((a, b) => a.takenOn.localeCompare(b.takenOn))) {
    for (const m of r.markers) {
      if (m.value === null) continue;
      (out[m.key] ??= { key: m.key, name: m.name, unit: m.unit, category: m.category, points: [] }).points.push({ date: r.takenOn, value: m.value, flag: m.flag, low: m.low, high: m.high });
      Object.assign(out[m.key], { name: m.name, unit: m.unit || out[m.key].unit, category: m.category });
    }
  }
  for (const t of Object.values(out)) {
    const p = t.points;
    if (p.length >= 2) {
      const a = p[p.length - 2].value, b = p[p.length - 1].value;
      t.change = a ? Math.round(((b - a) / Math.abs(a)) * 1000) / 10 : null;
    }
  }
  return out;
}

/** The latest result for each marker, with any earlier values for comparison (what the AI sees). */
export function labsForAi(reports = [], maxReports = 6) {
  const recent = [...reports].sort((a, b) => b.takenOn.localeCompare(a.takenOn)).slice(0, maxReports);
  const trends = markerTrends(recent);
  return Object.values(trends).map((t) => {
    const last = t.points.at(-1);
    const range = last.low !== null || last.high !== null ? `${last.low ?? ''}–${last.high ?? ''}` : undefined;
    return { marker: t.name, category: t.category, unit: t.unit, latest: last.value, date: last.date, flag: last.flag, range, earlier: t.points.slice(0, -1).map((p) => `${p.date}: ${p.value}`) };
  }).concat(recent.flatMap((r) => r.markers.filter((m) => m.value === null && m.text).map((m) => ({ marker: m.name, category: m.category, result: m.text, date: r.takenOn }))));
}

const ageFrom = (profile) => (profile?.birthYear ? new Date().getFullYear() - Number(profile.birthYear) : undefined);
const avgLast = (series, days, now) => {
  const d = daily(series ?? []).filter(([t]) => t > now - days * 86400_000).map(([, v]) => v);
  return d.length ? d.reduce((a, b) => a + b, 0) / d.length : undefined;
};
const r1 = (v) => (v === undefined ? undefined : Math.round(v * 10) / 10);

/** A compact picture of the person for the AI: profile, history, wearables and training (no raw records). */
export function healthContext({ ctx = {}, medical = {}, reports = [], now = Date.now() }) {
  const { profile = {}, weights = [], workouts = [], food = [] } = ctx;
  const sum = ctx.workouts ? weekSummary({ ...ctx, now }) : null;
  const rd = ctx.workouts ? readiness({ ...ctx, now }) : null;
  const ill = ctx.workouts ? illnessCheck({ ...ctx, now }) : null;
  const w28 = workouts.filter((w) => Date.parse(w.start) > now - 28 * 86400_000);
  const kcal14 = food.filter((f) => Date.parse(f.time) > now - 14 * 86400_000);
  const days = new Set(kcal14.map((f) => f.time.slice(0, 10))).size;
  const lastWeight = weights.at(-1);
  const sleepAvg = avgLast(ctx.sleep, 14, now);
  return {
    about: { age: ageFrom(profile), sex: profile.sex, heightCm: profile.heightCm, activity: profile.activity, weightKg: lastWeight ? r1(lastWeight[1]) : undefined, weight90dAgoKg: r1(weights.find(([t]) => t > now - 90 * 86400_000)?.[1]) },
    history: {
      conditions: medical.conditions || undefined, medications: medical.medications || undefined, supplements: medical.supplements || undefined,
      allergies: medical.allergies || undefined, familyHistory: medical.family || undefined, lifestyle: medical.lifestyle || undefined, goals: medical.goals || undefined,
    },
    wearables14d: {
      restingHr: r1(avgLast(ctx.rhr, 14, now)), hrv: r1(avgLast(ctx.hrv, 14, now)),
      sleepH: sleepAvg !== undefined ? r1(sleepHours(sleepAvg, ctx.sleepUnit)) : undefined, steps: avgLast(ctx.steps, 14, now) !== undefined ? Math.round(avgLast(ctx.steps, 14, now)) : undefined,
      readinessToday: rd?.score ?? undefined, illnessWatch: ill && ill.level !== 'none' ? ill.headline : undefined,
    },
    training28d: {
      sessions: w28.length, minutes: Math.round(w28.reduce((a, w) => a + (w.durationS ?? 0) / 60, 0)),
      byKind: w28.reduce((a, w) => ({ ...a, [w.kind]: (a[w.kind] ?? 0) + 1 }), {}),
      thisWeek: sum?.thisWeek,
    },
    food14d: days ? { daysLogged: days, avgKcal: Math.round(kcal14.reduce((a, f) => a + (f.kcal ?? 0), 0) / days), avgProteinG: Math.round(kcal14.reduce((a, f) => a + (f.protein ?? 0), 0) / days) } : undefined,
    bloodTests: labsForAi(reports),
  };
}

// Words that mean "get help now", checked before anything goes to the AI so the advice is instant and never depends on it.
const RED_FLAGS = [
  [/chest (pain|tightness|pressure)|crushing.*chest|pain.*(left arm|jaw).*(chest|breath)/i, 'chest pain'],
  [/can'?t breathe|struggling to breathe|short(ness)? of breath at rest|choking/i, 'trouble breathing'],
  [/face (is )?droop|slurred speech|sudden (weakness|numbness)|(having|had|is having) a stroke|stroke symptoms/i, 'stroke signs'],
  [/suicid|kill myself|end my life|self[- ]harm|want to die/i, 'thoughts of harming yourself'],
  [/coughing (up )?blood|vomiting blood|black (tarry )?stool/i, 'bleeding'],
  [/fainted|passed out|collapsed|seizure/i, 'collapse or a seizure'],
  [/anaphyla|throat (is )?swelling|swollen (tongue|lips)/i, 'a severe allergic reaction'],
  [/worst headache|sudden severe headache|stiff neck.*(rash|fever)/i, 'a sudden severe headache'],
];
export function redFlag(text = '') {
  const hit = RED_FLAGS.find(([re]) => re.test(text));
  if (!hit) return null;
  if (hit[1] === 'thoughts of harming yourself') return { reason: hit[1], text: 'I’m really sorry you’re feeling like this. Please talk to someone now: call Samaritans free on 116 123 (any time, day or night), text SHOUT to 85258, or call 999 if you are in immediate danger. You can also call NHS 111 and choose the mental health option.' };
  return { reason: hit[1], text: `What you describe (${hit[1]}) can be an emergency. Call 999 now, or go to A&E. If you’re unsure, call NHS 111. Please don’t wait for an app to answer this.` };
}
