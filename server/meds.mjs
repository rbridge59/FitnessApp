// Medicines and supplements: what you take, when, a log of each dose, reminders and stock.
// Times are local "HH:MM" on chosen weekdays (Mon = 0). An item with no times is "as needed".

const DAY = 86400_000;
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dow = (t) => (new Date(t).getDay() + 6) % 7;
const str = (v, n) => String(v ?? '').trim().slice(0, n);

export function cleanMed(b, id) {
  const times = [...new Set((Array.isArray(b.times) ? b.times : []).map(String).filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))].sort().slice(0, 8);
  const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
  const n = (v, max) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Math.min(max, Math.max(0, Number(v))));
  const name = str(b.name, 60);
  if (!name) throw Object.assign(new Error('Give it a name'), { status: 400 });
  return { id, name, dose: str(b.dose, 40), kind: b.kind === 'supplement' ? 'supplement' : 'medicine', times, days: days.length === 7 ? [] : days,
    ...(n(b.stock, 10000) !== undefined ? { stock: n(b.stock, 10000) } : {}), perDose: n(b.perDose, 20) || 1, ...(n(b.refillAt, 1000) !== undefined ? { refillAt: n(b.refillAt, 1000) } : {}),
    withFood: !!b.withFood, note: str(b.note, 300), active: b.active !== false, remind: b.remind !== false, created: Number.isFinite(Date.parse(b.created)) ? b.created : new Date().toISOString() };
}

/** Scheduled doses on the day containing `t`. */
export function dosesOn(items, t) {
  const day = ymd(t), wd = dow(t), out = [];
  for (const m of items) {
    if (!m.active || !m.times?.length || (m.days?.length && !m.days.includes(wd))) continue;
    for (const hm of m.times) {
      const [h, mi] = hm.split(':').map(Number);
      const d = new Date(t); d.setHours(h, mi, 0, 0);
      out.push({ key: `${m.id}@${day}T${hm}`, medId: m.id, name: m.name, dose: m.dose, kind: m.kind, withFood: m.withFood, at: d.getTime(), time: hm });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Today's doses with their state: taken, skipped, due (within an hour), missed (2 h late), or later. */
export function today(items, log, now = Date.now()) {
  const byKey = new Map(log.filter((l) => l.key).map((l) => [l.key, l]));
  return dosesOn(items, now).map((d) => {
    const l = byKey.get(d.key);
    const state = l ? l.status : now >= d.at + 2 * 3600_000 ? 'missed' : now >= d.at - 3600_000 ? 'due' : 'later';
    return { ...d, state, ...(l ? { loggedAt: l.time } : {}) };
  });
}

/** Doses whose time has just come (up to an hour ago) and that haven't been logged or reminded about. */
export function dueReminders(items, log, sent = {}, now = Date.now()) {
  const remind = new Set(items.filter((m) => m.remind !== false).map((m) => m.id));
  return today(items, log, now).filter((d) => remind.has(d.medId) && d.state === 'due' && now >= d.at && now - d.at < 3600_000 && !sent[d.key]);
}

/** Share of scheduled doses taken over the last `days` days (today counts only once each dose is due). */
export function adherence(items, log, days = 30, now = Date.now()) {
  const taken = new Set(log.filter((l) => l.status === 'taken' && l.key).map((l) => l.key));
  const per = {};
  let due = 0, got = 0;
  for (let i = 0; i < days; i++) {
    for (const d of dosesOn(items, now - i * DAY)) {
      const m = items.find((x) => x.id === d.medId);
      if (d.at > now || (m?.created && d.at < Date.parse(m.created) - 3600_000 && !taken.has(d.key))) continue;
      due++; per[d.medId] ??= { due: 0, taken: 0 }; per[d.medId].due++;
      if (taken.has(d.key)) { got++; per[d.medId].taken++; }
    }
  }
  return { pct: due ? Math.round((100 * got) / due) : null, due, taken: got, perMed: Object.fromEntries(Object.entries(per).map(([k, v]) => [k, Math.round((100 * v.taken) / v.due)])) };
}

/** Doses per day on average (for "days of stock left"). */
const perDay = (m) => (m.times?.length ? (m.times.length * (m.days?.length || 7)) / 7 : 0) * (m.perDose || 1);
export function stockInfo(m) {
  if (m.stock === undefined) return null;
  const pd = perDay(m);
  const daysLeft = pd ? Math.floor(m.stock / pd) : null;
  const low = m.refillAt !== undefined ? m.stock <= m.refillAt : daysLeft !== null && daysLeft <= 7;
  return { stock: m.stock, daysLeft, low };
}

/** Record a dose. Taking one uses up stock; changing your mind (taken -> skipped) puts it back. */
export function logDose(state, { medId, key, status = 'taken', time }, now = Date.now()) {
  const m = state.items.find((x) => x.id === medId);
  if (!m) throw Object.assign(new Error('Unknown medicine'), { status: 404 });
  if (!['taken', 'skipped'].includes(status)) throw Object.assign(new Error('Status is taken or skipped'), { status: 400 });
  const at = Number.isFinite(Date.parse(time)) ? new Date(time).toISOString() : new Date(now).toISOString();
  const k = key && String(key).startsWith(`${medId}@`) ? String(key).slice(0, 80) : null;
  const prev = k ? state.log.find((l) => l.key === k) : null;
  const delta = (prev?.status === 'taken' ? 1 : 0) - (status === 'taken' ? 1 : 0);
  if (m.stock !== undefined && delta) m.stock = Math.max(0, m.stock + delta * (m.perDose || 1));
  const entry = { id: `${Date.parse(at)}-${medId}`.slice(0, 80), medId, name: m.name, ...(k ? { key: k } : {}), time: at, status };
  state.log = [entry, ...state.log.filter((l) => !(k && l.key === k))].slice(0, 5000);
  return entry;
}
export function undoDose(state, id) {
  const l = state.log.find((x) => x.id === id);
  if (!l) return;
  const m = state.items.find((x) => x.id === l.medId);
  if (m?.stock !== undefined && l.status === 'taken') m.stock += m.perDose || 1;
  state.log = state.log.filter((x) => x.id !== id);
}

/** Plain text for the Doctor page and the AI, so it knows what you take. */
export const medsSummary = (items) => items.filter((m) => m.active).map((m) => `${m.name}${m.dose ? ` ${m.dose}` : ''} (${m.kind}${m.times.length ? `, ${m.times.join(' and ')}` : ', as needed'})`).join('; ');
