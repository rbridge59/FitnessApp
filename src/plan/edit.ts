// Change the plan by typing: "busy Thursday, move my long ride", "only 30 minutes on Friday",
// "swap Tuesday and Wednesday", "legs are dead today", "add an easy 30 minute row on Sunday".
// A small rule-based reader handles everyday wording; anything it can't read goes to the AI on the server.
import type { SessionType } from '../coach/tips';
import { addDays, type Machine, type Planned, type StoredPlan } from './weekPlan';

export type EditAction =
  | { op: 'move'; id: string; date: string }
  | { op: 'skip'; id: string }
  | { op: 'change'; id: string; type?: SessionType; minutes?: number; machine?: Machine }
  | { op: 'add'; date: string; machine: Machine; type: SessionType; minutes: number }
  | { op: 'avail'; weekday: number; minutes: number };

const HARD: SessionType[] = ['threshold', 'vo2', 'sprint', 'test', 'sweetspot', 'long'];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_RE = /\b(today|tonight|this (?:morning|evening|afternoon)|tomorrow|weekend|(?:(next|this) )?(mon|tue|wed|thu|fri|sat|sun)(?:day|s|nesday|sday|rsday|urday|days)?s?)\b/g;
const weekdayOf = (d: string) => (new Date(`${d}T12:00:00`).getDay() + 6) % 7;
const mondayOf = (d: string) => addDays(d, -weekdayOf(d));
export const niceDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

interface DayRef { date: string; weekday: number; pos: number; plural: boolean }
function dayRefs(c: string, today: string): DayRef[] {
  const out: DayRef[] = [];
  for (const m of c.matchAll(DAY_RE)) {
    const w = m[1], pos = m.index ?? 0;
    if (/^(today|tonight|this (morning|evening|afternoon))$/.test(w)) out.push({ date: today, weekday: weekdayOf(today), pos, plural: false });
    else if (w === 'tomorrow') { const d = addDays(today, 1); out.push({ date: d, weekday: weekdayOf(d), pos, plural: false }); }
    else if (w === 'weekend') { for (const k of [5, 6]) { let d = addDays(mondayOf(today), k); if (d < today) d = addDays(d, 7); out.push({ date: d, weekday: k, pos, plural: false }); } }
    else {
      const k = DAYS.indexOf(m[3]);
      let d = addDays(mondayOf(today), k);
      if (m[2] === 'next') d = addDays(d, 7);
      else if (d < today) d = addDays(d, 7);
      out.push({ date: d, weekday: k, pos, plural: w.endsWith('days') });
    }
  }
  return out;
}

function minutesIn(c: string): number | undefined {
  if (/hour and a half|1\.5 ?h|90 ?min/.test(c)) return 90;
  if (/half an? hour|half hour/.test(c)) return 30;
  const h = c.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/); if (h) return Math.round(+h[1] * 60);
  if (/\ban hour\b/.test(c)) return 60;
  const m = c.match(/(\d+)\s*(?:m|min|mins|minute|minutes)\b/); if (m) return +m[1];
  return undefined;
}

const MACHINE_WORDS: [RegExp, Machine][] = [[/\b(bike|ride|rides|riding|cycle|cycling|spin|kickr|turbo)\b/g, 'bike'], [/\b(run|runs|running|treadmill|jog|jogging)\b/g, 'run'], [/\b(row|rows|rowing|rower|erg)\b/g, 'row'], [/\b(strength|weights|gym|lifting|lift|pt)\b/g, 'strength']];
function machinesIn(c: string): { m: Machine; pos: number }[] {
  const out: { m: Machine; pos: number }[] = [];
  for (const [re, m] of MACHINE_WORDS) for (const x of c.matchAll(re)) out.push({ m, pos: x.index ?? 0 });
  return out.sort((a, b) => a.pos - b.pos);
}
function typeIn(c: string): SessionType | undefined {
  if (/\blong\b/.test(c)) return 'long';
  if (/sweet ?spot/.test(c)) return 'sweetspot';
  if (/\btempo\b/.test(c)) return 'tempo';
  if (/\bvo2|hard intervals?\b/.test(c)) return 'vo2';
  if (/\bsprints?\b/.test(c)) return 'sprint';
  if (/\b(ftp |fitness |2k |ramp )?test\b/.test(c)) return 'test';
  if (/\bthreshold|intervals?\b|\bhard (one|session|day)\b|\bkey session\b/.test(c)) return 'threshold';
  if (/\b(recovery|very easy)\b/.test(c)) return 'recovery';
  if (/\b(easy|steady|endurance|gentle|light)\b/.test(c)) return 'endurance';
  return undefined;
}

/** Best free day for a session: same week if possible, nothing else planned, not next to another hard day. */
export function freeDay(s: Planned, sessions: Planned[], today: string, avail: number[], taken: Set<string>, not?: string): string | null {
  const active = sessions.filter((x) => !x.skipped && x.id !== s.id);
  const busy = new Set([...active.map((x) => x.date), ...taken]);
  const hardDays = new Set(active.filter((x) => HARD.includes(x.type)).map((x) => x.date));
  let best: string | null = null, bestCost = Infinity;
  for (let i = 0; i <= 9; i++) {
    const d = addDays(today, i);
    if (busy.has(d) || d === s.date || d === not) continue;
    let cost = Math.abs((Date.parse(d) - Date.parse(s.date)) / 86400_000) * 0.2;
    if (mondayOf(d) !== mondayOf(s.date)) cost += 3;
    if (HARD.includes(s.type) && (hardDays.has(addDays(d, -1)) || hardDays.has(addDays(d, 1)))) cost += 2;
    if (!avail[weekdayOf(d)]) cost += 1;
    if (avail[weekdayOf(d)] && avail[weekdayOf(d)] < s.minutes * 0.7) cost += 1;
    if (cost < bestCost) { bestCost = cost; best = d; }
  }
  return best;
}

/** Read a typed request into plan changes. `understood` is false when nothing could be worked out. */
export function parseEdit(text: string, sessions: Planned[], today: string, done: string[], avail: number[]): { actions: EditAction[]; understood: boolean } {
  const actions: EditAction[] = [];
  const handled = new Set<string>(), taken = new Set<string>();
  const open = sessions.filter((s) => !s.skipped && !done.includes(s.id) && s.date >= today);
  const onDay = (d: string) => open.filter((s) => s.date === d);
  const move = (s: Planned, to?: string | null) => {
    const d = to ?? freeDay(s, sessions, today, avail, taken);
    if (d) { actions.push({ op: 'move', id: s.id, date: d }); taken.add(d); }
    else {
      // No free day: a key session takes the place of the nearest easy one, which is dropped.
      const easy = HARD.includes(s.type) ? open.filter((x) => x.id !== s.id && x.date !== s.date && !handled.has(x.id) && !taken.has(x.date) && ['recovery', 'endurance'].includes(x.type))
        .sort((a, b) => Math.abs(Date.parse(a.date) - Date.parse(s.date)) - Math.abs(Date.parse(b.date) - Date.parse(s.date)) || (mondayOf(a.date) === mondayOf(s.date) ? -1 : 1))[0] : undefined;
      if (easy) { actions.push({ op: 'skip', id: easy.id }, { op: 'move', id: s.id, date: easy.date }); handled.add(easy.id); taken.add(easy.date); }
      else actions.push({ op: 'skip', id: s.id });
    }
    handled.add(s.id);
  };
  const clauses = text.toLowerCase().replace(/[’']/g, "'").split(/[.;!?\n]|,\s*|\s+(?:but|then|also)\s+|\s+and\s+(?=(?:move|skip|swap|add|make|do|cancel|drop|put|push|shift|change|i'm|i am|i'll)\b)/).map((c) => c.trim()).filter(Boolean);
  for (const c of clauses) {
    const days = dayRefs(c, today);
    const mins = minutesIn(c);
    const machines = machinesIn(c);
    const type = typeIn(c);
    const permanent = days.some((d) => d.plural) || /\b(every|any more|anymore|from now on|no longer|each week)\b/.test(c);
    const pick = (list: Planned[]) => list.filter((s) => (!machines.length || machines.some((m) => m.m === s.machine) || /instead|swap|switch|for a/.test(c)) && (!type || /instead|make|change|swap|turn|easier|easy/.test(c) || s.type === type || (type === 'threshold' && HARD.includes(s.type))));
    // Sessions this clause is about: on the first day named, else the next matching one.
    const source = (useDays = days.slice(0, 1)): Planned[] => {
      if (useDays.length) return pick(useDays.flatMap((d) => onDay(d.date)));
      if (machines.length || type) { const m = pick(open.filter((s) => s.date <= addDays(today, 9))); return m.length ? [m[0]] : []; }
      return [];
    };

    // Permanent availability: "I can't train on Thursdays any more", "I've got 90 minutes on Sundays now".
    if (permanent && days.length && /(can't|cannot|can not|no|not|busy|away|free|have|got|can do|only)/.test(c)) {
      const m = /(can't|cannot|can not|\bno\b|not|busy|away)/.test(c) && !mins ? 0 : mins ?? 0;
      for (const d of days) actions.push({ op: 'avail', weekday: d.weekday, minutes: m });
      continue;
    }
    // Swap two days.
    if (/\b(swap|switch)\b/.test(c) && days.length >= 2) {
      const [a, b] = days;
      for (const s of onDay(a.date)) { actions.push({ op: 'move', id: s.id, date: b.date }); handled.add(s.id); }
      for (const s of onDay(b.date)) { actions.push({ op: 'move', id: s.id, date: a.date }); handled.add(s.id); }
      continue;
    }
    // Different machine: "run instead of the ride on Thursday", "swap my run for a row".
    if ((/\binstead\b/.test(c) || /\b(swap|switch|change)\b.*\b(for|to)\b/.test(c)) && machines.length) {
      const from = c.match(/instead of (?:the |my |a )?(\w+)/)?.[1];
      const fromM = from ? machinesIn(from)[0]?.m : machines.length >= 2 ? machines[0].m : undefined;
      const toM = machines.filter((m) => m.m !== fromM).at(-1)?.m;
      if (toM) {
        const list = (days.length ? onDay(days[0].date) : open.filter((s) => s.date <= addDays(today, 9))).filter((s) => s.machine !== toM && (!fromM || s.machine === fromM));
        const target = days.length ? list : list.slice(0, 1);
        for (const s of target) { actions.push({ op: 'change', id: s.id, machine: toM, ...(mins ? { minutes: mins } : {}) }); handled.add(s.id); }
        if (target.length) continue;
      }
    }
    // Add a session.
    if (/\b(add|extra|squeeze in|fit in|another)\b/.test(c)) {
      const machine = machines[0]?.m ?? 'bike';
      const date = days[0]?.date ?? (() => { for (let i = 0; i <= 7; i++) { const d = addDays(today, i); if (!onDay(d).length && !taken.has(d)) return d; } return addDays(today, 1); })();
      actions.push({ op: 'add', date, machine, type: machine === 'strength' ? 'strength' : type ?? 'endurance', minutes: mins ?? (machine === 'strength' ? 40 : 30) });
      taken.add(date);
      continue;
    }
    // Ill: drop today, ease the next hard one.
    if (/\b(ill|sick|poorly|a cold|flu|covid|unwell|injured|injury)\b/.test(c)) {
      const d = days[0]?.date ?? today;
      for (const s of onDay(d)) { actions.push({ op: 'skip', id: s.id }); handled.add(s.id); }
      const nextHard = open.find((s) => s.date > d && s.date <= addDays(d, 3) && HARD.includes(s.type) && !handled.has(s.id));
      if (nextHard) { actions.push({ op: 'change', id: nextHard.id, type: 'endurance', minutes: Math.min(nextHard.minutes, 40) }); handled.add(nextHard.id); }
      continue;
    }
    // Tired / sore / take it easy.
    if (/\b(tired|sore|knackered|exhausted|wiped|shattered|heavy legs|legs are|dead legs|rough|easier|go easy|take it easy|lighter|stressed|bad night|didn't sleep|slept badly)\b/.test(c)) {
      const list = source(days.length ? days : [{ date: today, weekday: weekdayOf(today), pos: 0, plural: false }]);
      for (const s of list.filter((x) => x.machine !== 'strength' && x.type !== 'recovery')) {
        actions.push({ op: 'change', id: s.id, type: HARD.includes(s.type) ? 'endurance' : 'recovery', minutes: Math.max(20, Math.round((mins ?? s.minutes * 0.75) / 5) * 5) }); handled.add(s.id);
      }
      if (list.length) continue;
    }
    // Harder.
    if (/\b(harder|push|more intense|intervals)\b/.test(c) && /\b(make|turn|want|do)\b/.test(c)) {
      for (const s of source().filter((x) => x.machine !== 'strength')) { actions.push({ op: 'change', id: s.id, type: type && type !== 'endurance' && type !== 'recovery' ? type : 'threshold', ...(mins ? { minutes: mins } : {}) }); handled.add(s.id); }
      continue;
    }
    // Skip.
    if (/\b(skip|cancel|drop|miss|remove|delete|forget|not doing|won't do|give .* a miss)\b/.test(c)) {
      for (const s of source()) { actions.push({ op: 'skip', id: s.id }); handled.add(s.id); }
      continue;
    }
    // Only N minutes / shorter / longer.
    if ((mins && /\b(only|just|got|have|max|maximum|limited|no more than|short)\b/.test(c)) || /\b(shorter|cut|less time|half)\b/.test(c) || /\b(longer|more time|extra time)\b/.test(c)) {
      const list = source(days.length ? days.slice(0, 1) : [{ date: today, weekday: weekdayOf(today), pos: 0, plural: false }]).filter((s) => s.machine !== 'strength');
      for (const s of list) {
        const m = mins ?? (/\bhalf\b/.test(c) ? s.minutes / 2 : /\b(longer|more time|extra time)\b/.test(c) ? s.minutes * 1.25 : s.minutes * 0.7);
        actions.push({ op: 'change', id: s.id, minutes: Math.max(20, Math.round(m / 5) * 5) }); handled.add(s.id);
      }
      if (list.length) continue;
    }
    // Move: "move my long ride to Sunday", "do Thursday's session on Saturday", "push today's run to tomorrow".
    if (/\b(move|push|shift|put|reschedule|do|change|bring|swap|switch)\b/.test(c)) {
      const toDay = days.find((d) => /\b(to|on|till|until|into|for)\s+(?:the\s+)?(?:next\s+|this\s+)?$/.test(c.slice(0, d.pos))) ?? (days.length >= 2 ? days[days.length - 1] : undefined);
      const fromDays = days.filter((d) => d !== toDay);
      const list = (fromDays.length ? pick(fromDays.slice(0, 1).flatMap((d) => onDay(d.date))) : source([])).filter((s) => !handled.has(s.id));
      for (const s of fromDays.length ? list : list.slice(0, 1)) move(s, toDay?.date);
      if (list.length || handled.size) continue;
    }
    // Busy / away on a day: move what's there.
    if (days.length && /\b(busy|away|out|working|can't|cannot|no time|not free|travelling|traveling|off|meeting|plans|not around|unavailable|holiday)\b/.test(c)) {
      for (const d of days) for (const s of onDay(d.date).filter((x) => !handled.has(x.id))) {
        if (s.type === 'recovery') { actions.push({ op: 'skip', id: s.id }); handled.add(s.id); }
        else move(s, null);
      }
      continue;
    }
  }
  return { actions, understood: actions.length > 0 };
}

/** Plain words for one change. */
export function describeEdit(a: EditAction, sessions: Planned[]): string {
  const s = 'id' in a ? sessions.find((x) => x.id === a.id) : undefined;
  const name = s ? `${s.title} (${niceDate(s.date)})` : 'session';
  const TYPE: Partial<Record<SessionType, string>> = { recovery: 'recovery', endurance: 'steady', long: 'long steady', tempo: 'tempo', sweetspot: 'sweet spot', threshold: 'threshold', vo2: 'hard intervals', sprint: 'sprints', test: 'fitness test', strength: 'strength' };
  const MACH: Record<Machine, string> = { bike: 'bike', run: 'treadmill', row: 'rower', strength: 'strength' };
  switch (a.op) {
    case 'move': return `Move ${name} to ${niceDate(a.date)}`;
    case 'skip': return `Skip ${name}`;
    case 'change': return `Change ${name} to ${[a.machine && `on the ${MACH[a.machine]}`, a.type && TYPE[a.type], a.minutes && `${a.minutes} min`].filter(Boolean).join(', ')}`;
    case 'add': return `Add ${a.minutes} min ${TYPE[a.type] ?? a.type} ${MACH[a.machine]} on ${niceDate(a.date)}`;
    case 'avail': return `From now on: ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][a.weekday]}s ${a.minutes ? `${a.minutes} min` : 'rest day'} (rebuilds the plan)`;
  }
}

/** Check AI or parser output against the plan, dropping anything that doesn't fit. */
export function cleanActions(list: unknown[], sessions: Planned[]): EditAction[] {
  const ids = new Set(sessions.map((s) => s.id));
  const date = (d: unknown) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
  const M = ['bike', 'run', 'row', 'strength'], T = ['recovery', 'endurance', 'long', 'tempo', 'sweetspot', 'threshold', 'vo2', 'sprint', 'test', 'strength'];
  const out: EditAction[] = [];
  for (const x of list as Record<string, unknown>[]) {
    const mins = typeof x.minutes === 'number' && x.minutes >= 10 && x.minutes <= 300 ? Math.round(x.minutes) : undefined;
    const type = T.includes(x.type as string) ? (x.type as SessionType) : undefined, machine = M.includes(x.machine as string) ? (x.machine as Machine) : undefined;
    if (x.op === 'move' && ids.has(x.id as string) && date(x.date)) out.push({ op: 'move', id: x.id as string, date: date(x.date)! });
    else if (x.op === 'skip' && ids.has(x.id as string)) out.push({ op: 'skip', id: x.id as string });
    else if (x.op === 'change' && ids.has(x.id as string) && (type || mins || machine)) out.push({ op: 'change', id: x.id as string, ...(type ? { type } : {}), ...(mins ? { minutes: mins } : {}), ...(machine ? { machine } : {}) });
    else if (x.op === 'add' && date(x.date) && machine) out.push({ op: 'add', date: date(x.date)!, machine, type: type ?? (machine === 'strength' ? 'strength' : 'endurance'), minutes: mins ?? 30 });
    else if (x.op === 'avail' && typeof x.weekday === 'number' && x.weekday >= 0 && x.weekday <= 6) out.push({ op: 'avail', weekday: x.weekday, minutes: typeof x.minutes === 'number' ? Math.max(0, Math.min(180, Math.round(x.minutes))) : 0 });
  }
  return out;
}

/** Apply changes to the stored plan. */
export function applyEdits(plan: StoredPlan, actions: EditAction[], note: string): StoredPlan {
  const at = new Date().toISOString();
  const next: StoredPlan = { ...plan, setup: { ...plan.setup, minutes: [...plan.setup.minutes] }, moves: { ...plan.moves }, changes: { ...(plan.changes ?? {}) }, added: [...(plan.added ?? [])] };
  const n = note.slice(0, 140);
  for (const a of actions) {
    if (a.op === 'move') next.moves[a.id] = a.date;
    else if (a.op === 'skip') next.changes![a.id] = { skip: true, by: 'text', note: n, at };
    else if (a.op === 'change') { const prev = next.changes![a.id]; next.changes![a.id] = { ...(prev && !prev.skip ? prev : {}), ...(a.type ? { type: a.type } : {}), ...(a.minutes ? { minutes: a.minutes } : {}), ...(a.machine ? { machine: a.machine } : {}), by: 'text', note: n, at }; }
    else if (a.op === 'add') next.added!.push({ id: `wk-${a.date}-${a.machine}-x${Date.now().toString(36).slice(-4)}${next.added!.length}`, date: a.date, machine: a.machine, type: a.type, minutes: a.minutes, note: n });
    else if (a.op === 'avail') next.setup.minutes[a.weekday] = a.minutes;
  }
  return next;
}
