// Cycle tracking: period days, symptoms, predictions and a training note for each phase.
// Predictions use the average of your recent cycles (28 days until there are two). Not contraception.

const DAY = 86400_000;
const pad = (n) => String(n).padStart(2, '0');
const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const at = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime(); };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s));

export const SYMPTOMS = ['cramps', 'headache', 'bloating', 'tender breasts', 'acne', 'tired', 'low mood', 'anxious', 'cravings', 'back pain', 'nausea', 'poor sleep'];
export const FLOWS = ['spotting', 'light', 'medium', 'heavy'];

export const emptyCycle = () => ({ days: {}, settings: { cycleLen: 28, periodLen: 5 } });

/** Log one day: flow (or none), symptoms and a note. An empty day is removed. */
export function logDay(state, b) {
  if (!isDay(b.day)) throw Object.assign(new Error('Bad day'), { status: 400 });
  const flow = FLOWS.includes(b.flow) ? b.flow : null;
  const symptoms = (Array.isArray(b.symptoms) ? b.symptoms : []).filter((s) => SYMPTOMS.includes(s));
  const note = String(b.note ?? '').trim().slice(0, 300);
  if (!flow && !symptoms.length && !note) delete state.days[b.day];
  else state.days[b.day] = { ...(flow ? { flow } : {}), ...(symptoms.length ? { symptoms } : {}), ...(note ? { note } : {}) };
  return state;
}

/** Period start days: a flow day (not spotting) with no flow in the 3 days before it. */
export function periodStarts(days) {
  const flowDays = Object.keys(days).filter((d) => days[d].flow && days[d].flow !== 'spotting').sort();
  const set = new Set(flowDays);
  return flowDays.filter((d) => ![1, 2, 3].some((k) => set.has(ymd(at(d) - k * DAY))));
}

export function predict(state, now = Date.now()) {
  const starts = periodStarts(state.days);
  const lens = starts.slice(1).map((d, i) => Math.round((at(d) - at(starts[i])) / DAY)).filter((n) => n >= 15 && n <= 60).slice(-6);
  const cycleLen = lens.length >= 2 ? Math.round(lens.reduce((a, b) => a + b, 0) / lens.length) : state.settings?.cycleLen ?? 28;
  const periodLen = state.settings?.periodLen ?? 5;
  const last = starts.at(-1);
  if (!last) return { cycleLen, periodLen, lens, last: null, day: null, phase: null, nextPeriod: null, fertile: null };
  let next = at(last) + cycleLen * DAY;
  while (next < now - periodLen * DAY) next += cycleLen * DAY; // missed logging: roll forward
  const day = Math.floor((now - at(last)) / DAY) + 1;
  const ovulation = next - 14 * DAY;
  const fertile = { from: ymd(ovulation - 5 * DAY), to: ymd(ovulation + DAY), ovulation: ymd(ovulation) };
  const phase = phaseFor(day, cycleLen, periodLen);
  const variability = lens.length >= 2 ? Math.max(...lens) - Math.min(...lens) : null;
  return { cycleLen, periodLen, lens, last, day, phase, nextPeriod: ymd(next), daysToNext: Math.ceil((next - now) / DAY), fertile, variability, irregular: variability !== null && variability > 9 };
}

export const PHASES = {
  menstrual: { label: 'Period', training: 'Train by feel. Easy cardio, mobility and lighter lifts are fine; rest if cramps are bad.' },
  follicular: { label: 'Follicular', training: 'Energy often rises: a good time for harder intervals and heavier strength work.' },
  ovulation: { label: 'Around ovulation', training: 'Strength and speed often peak. Warm up well; some people feel looser joints.' },
  luteal: { label: 'Luteal', training: 'Heat and effort can feel harder. Hydrate, eat enough and favour steady sessions late in this phase.' },
};
export function phaseFor(day, cycleLen = 28, periodLen = 5) {
  if (day <= periodLen) return { key: 'menstrual', ...PHASES.menstrual };
  const ov = cycleLen - 13; // cycle day of ovulation (next period minus 14 days)
  if (day < ov - 1) return { key: 'follicular', ...PHASES.follicular };
  if (day <= ov + 1) return { key: 'ovulation', ...PHASES.ovulation };
  return { key: 'luteal', ...PHASES.luteal };
}

/** The most common symptoms in each phase (needs a few cycles logged to be useful). */
export function symptomPatterns(state) {
  const p = predict(state);
  const starts = periodStarts(state.days);
  const counts = {};
  for (const [d, v] of Object.entries(state.days)) {
    if (!v.symptoms?.length) continue;
    const s = [...starts].reverse().find((x) => x <= d);
    if (!s) continue;
    const ph = phaseFor(Math.floor((at(d) - at(s)) / DAY) + 1, p.cycleLen, p.periodLen).key;
    for (const sym of v.symptoms) { counts[ph] ??= {}; counts[ph][sym] = (counts[ph][sym] ?? 0) + 1; }
  }
  return Object.fromEntries(Object.entries(counts).map(([ph, c]) => [ph, Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, n]) => ({ symptom: s, times: n }))]));
}
