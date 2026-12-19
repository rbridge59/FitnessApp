// Voice PT: what the coach says in your headphones during a PT session.
// Pure functions that turn the session state into short spoken lines, so the wording can be tested
// and the iPhone app can follow the same script (apple/iOS/VoiceCoach.swift).

export type VoiceStyle = 'calm' | 'upbeat' | 'tough';
export type VoiceDetail = 'brief' | 'full';
export interface VoicePrefs {
  on: boolean;
  style: VoiceStyle;
  detail: VoiceDetail;
  /** Count reps out loud at a steady tempo after "Start set". */
  countReps: boolean;
  /** Seconds per rep when counting. */
  tempo: number;
  /** Listen for "done", "missed", "skip" and so on. */
  listen: boolean;
  /** Ask the AI for personal lines at the start (needs the server's AI key). */
  ai: boolean;
  voiceName: string;
  rate: number;
}
export const DEFAULT_PREFS: VoicePrefs = { on: false, style: 'upbeat', detail: 'full', countReps: false, tempo: 3, listen: false, ai: true, voiceName: '', rate: 1 };

const KEY = 'pt.voice';
export function loadPrefs(): VoicePrefs {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...DEFAULT_PREFS }; }
}
export const savePrefs = (p: VoicePrefs) => localStorage.setItem(KEY, JSON.stringify(p));

/** One exercise as the coach sees it. */
export interface VExercise {
  name: string;
  sets: number;
  /** Planned reps as written ("8-10", "45s"). */
  reps: string;
  restSec: number;
  /** Today's target. For holds, reps is the number of seconds. */
  kg: number | null;
  targetReps: number | null;
  /** "20 kg barbell + 20, 10 each side". */
  loading?: string;
  /** Short form cues from the library (or the AI). */
  cues?: string[];
  note?: string;
}

/** Personal lines from the AI, used in place of the built-in ones where given. */
export interface AiLines { intro?: string; cues?: Record<string, string[]>; outro?: string }

/** Make written shorthand readable aloud: "20 kg bar + 20, 10 each side" → "20 kilos bar plus 20, 10 each side". */
export const spoken = (t: string) => t.replace(/\s*\+\s*/g, ' plus ').replace(/(\d)\s*kg\b/g, '$1 kilos').replace(/\bkg\b/g, 'kilos').replace(/°/g, ' degrees').replace(/×/g, ' by ').replace(/\s+/g, ' ').trim();

const pick = <T,>(a: T[], seed: number) => a[Math.abs(Math.floor(seed)) % a.length];

/** "8-10" → 8, "45s" → 45 seconds, "1m" → 60 seconds. */
export function holdSeconds(reps: string): number | null {
  const m = reps.trim().match(/^(\d+)\s*(s|sec|secs|m|min)$/i);
  if (!m) return null;
  return Number(m[1]) * (/^m/i.test(m[2]) ? 60 : 1);
}
export const isHold = (reps: string) => holdSeconds(reps) != null;

/** Numbers said the way a British PT would: 62.5 → "62 and a half". */
export function kgWords(kg: number): string {
  const whole = Math.floor(kg), frac = Math.round((kg - whole) * 100) / 100;
  const f = frac === 0.5 ? ' and a half' : frac === 0.25 ? ' and a quarter' : frac === 0.75 ? ' and three quarters' : frac ? `.${String(frac).split('.')[1]}` : '';
  return `${whole}${f} ${kg === 1 ? 'kilo' : 'kilos'}`;
}
export function secsWords(s: number): string {
  if (s < 60) return `${s} seconds`;
  const m = Math.floor(s / 60), r = s % 60;
  const mins = m === 1 ? '1 minute' : `${m} minutes`;
  return r === 0 ? mins : r === 30 ? (m === 1 ? 'a minute and a half' : `${m} and a half minutes`) : `${mins} ${r}`;
}

/** What to lift: "8 reps at 60 kilos", "a 45 second hold", "10 reps". */
export function targetWords(x: VExercise): string {
  const hold = holdSeconds(x.reps);
  if (hold != null) return `a ${x.targetReps ?? hold} second hold`;
  const reps = x.targetReps != null ? `${x.targetReps} reps` : `${x.reps} reps`;
  return x.kg ? `${reps} at ${kgWords(x.kg)}` : reps;
}

/** Turn a library step or mistake into a short spoken cue. */
export function cueFrom(steps: string[] = [], mistakes: string[] = []): string[] {
  const short = (s: string) => s.replace(/\s*\([^)]*\)/g, '').replace(/\.$/, '').trim();
  const out: string[] = [];
  const step = [...steps].map(short).filter((s) => s.length <= 90).sort((a, b) => a.length - b.length)[0];
  if (step) out.push(step);
  if (mistakes[0]) out.push(`Watch out for ${short(mistakes[0]).replace(/^./, (c) => c.toLowerCase())}`);
  return out;
}

const OPENERS: Record<VoiceStyle, string[]> = {
  calm: ["Let's get started.", 'Nice and steady today.'],
  upbeat: ["Right, let's do this!", "Let's get to work!"],
  tough: ['No excuses today. Here we go.', 'Time to earn it.'],
};
const PRAISE: Record<VoiceStyle, string[]> = {
  calm: ['Well done.', 'Nicely controlled.', 'Good set.'],
  upbeat: ['Great set!', 'Brilliant, that was strong!', 'Lovely work!', "That's how it's done!"],
  tough: ['Good. Next one has to be better.', "That's the standard.", 'Solid. Stay switched on.'],
};
const MISSED: Record<VoiceStyle, string[]> = {
  calm: ["That's fine, it happens.", 'No problem. Reset and breathe.'],
  upbeat: ["No worries, that's how we get stronger!", 'All good, shake it off!'],
  tough: ['Missed it. Reset and take it back.', "Fine. Now let's own the next one."],
};
const LAST_SET: Record<VoiceStyle, string> = { calm: 'Last set of this one.', upbeat: 'Last set, make it count!', tough: 'Last set. Leave nothing behind.' };
const GO: Record<VoiceStyle, string> = { calm: 'Start when you are ready.', upbeat: "Off you go!", tough: 'Go.' };

/** The opening brief. */
export function briefLine(o: { first?: string; planName: string; dayName: string; exercises: VExercise[]; style: VoiceStyle; detail: VoiceDetail; ai?: AiLines; minutes?: number }): string {
  if (o.ai?.intro) return o.ai.intro;
  const sets = o.exercises.reduce((a, x) => a + x.sets, 0);
  const hi = o.first ? `Hi ${o.first}. ` : '';
  const mins = o.minutes ?? estimateMinutes(o.exercises);
  const list = o.detail === 'full' && o.exercises.length <= 6 ? ` We've got ${listWords(o.exercises.map((x) => x.name.toLowerCase()))}.` : '';
  return `${hi}${pick(OPENERS[o.style], sets)} ${o.dayName}: ${o.exercises.length} exercises, ${sets} sets, about ${mins} minutes.${list}`;
}
export function estimateMinutes(xs: VExercise[]): number {
  const s = xs.reduce((a, x) => a + x.sets * ((holdSeconds(x.reps) ?? 40) + x.restSec) + 60, 0);
  return Math.max(5, Math.round(s / 300) * 5);
}
const listWords = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

/** Introducing an exercise: name, target, loading and a form cue. */
export function exerciseLine(x: VExercise, o: { style: VoiceStyle; detail: VoiceDetail; first: boolean; ai?: AiLines }): string {
  const lead = o.first ? 'First up' : 'Next up';
  const parts = [`${lead}: ${x.name}. ${x.sets} ${x.sets === 1 ? 'set' : 'sets'} of ${targetWords(x)}.`];
  if (x.loading) parts.push(`${spoken(x.loading)}.`);
  if (o.detail === 'full') {
    const cues = o.ai?.cues?.[x.name] ?? x.cues ?? [];
    if (cues[0]) parts.push(`${spoken(cues[0]).replace(/\.$/, '')}.`);
    if (x.note) parts.push(`${spoken(x.note).replace(/\.$/, '')}.`);
  }
  return parts.join(' ');
}

/** Before a set (after the rest). */
export function setLine(x: VExercise, setNo: number, o: { style: VoiceStyle; detail: VoiceDetail; ai?: AiLines }): string {
  const last = setNo === x.sets && x.sets > 1;
  const head = `Set ${setNo} of ${x.sets}${last ? `. ${LAST_SET[o.style]}` : '.'}`;
  // A second cue on the middle sets keeps form in mind without repeating the intro.
  const cues = o.ai?.cues?.[x.name] ?? x.cues ?? [];
  const cue = o.detail === 'full' && setNo === 2 && cues[1] ? ` ${spoken(cues[1]).replace(/\.$/, '')}.` : '';
  const go = isHold(x.reps) ? 'Get into position and say start, or tap Start hold.' : GO[o.style];
  return `${head} ${targetWords(x)[0].toUpperCase()}${targetWords(x).slice(1)}.${cue} ${go}`;
}

/** After a set is ticked off. */
export function afterSetLine(o: { missed: boolean; record?: string | null; restSec: number; nextKg?: number | null; style: VoiceStyle; seed: number; lastOfExercise: boolean; finished: boolean }): string {
  const parts: string[] = [];
  if (o.record) parts.push(`New record! ${o.record}.`);
  else parts.push(pick(o.missed ? MISSED[o.style] : PRAISE[o.style], o.seed));
  if (o.missed && o.nextKg) parts.push(`I've dropped the next set to ${kgWords(o.nextKg)}.`);
  if (!o.finished && o.restSec > 0) parts.push(`${o.missed ? 'Take' : 'Rest'} ${secsWords(o.restSec)}${o.missed ? ' to recover' : ''}.`);
  return parts.join(' ');
}

/**
 * Rest cues: returns the line to say when `left` seconds remain, or null.
 * Halfway on long rests, 10 seconds to go (with what's next), and a 3-2-1.
 */
export function restCue(left: number, total: number, next: string | null, style: VoiceStyle): string | null {
  if (total >= 75 && left === Math.round(total / 2) && left > 20) return `${secsWords(left)} left.${style === 'calm' ? ' Breathe slowly.' : ''}`;
  if (left === 10 && total > 15) return next ? `10 seconds. Get ready for ${next}.` : '10 seconds. Get ready.';
  if (left === 3) return '3';
  if (left === 2) return '2';
  if (left === 1) return '1';
  return null;
}

/** Counting a hold down: what to say with `left` seconds to go. */
export function holdCue(left: number, total: number): string | null {
  if (left === total) return 'Hold. Go.';
  if (left === 0) return 'And rest. Well held.';
  if (left <= 3) return String(left);
  if (left === 10 && total > 15) return '10 seconds left.';
  if (total >= 40 && left === Math.round(total / 2)) return 'Halfway. Keep breathing.';
  return null;
}

/** Counting reps at a tempo. Returns the word for rep `n` (1-based) of `target`. */
export function repCue(n: number, target: number, style: VoiceStyle): string {
  if (n === target) return style === 'tough' ? `${n}. Done. Rack it.` : `${n}. And done.`;
  if (n === target - 1 && target >= 5) return style === 'calm' ? `${n}. One more.` : `${n}. One more, push!`;
  if (target >= 8 && n === Math.ceil(target / 2)) return `${n}. Halfway.`;
  return String(n);
}

/** Session halfway point (said once). */
export function halfwayLine(style: VoiceStyle): string {
  return style === 'tough' ? 'Halfway. The work starts now.' : style === 'calm' ? "You're halfway through. Good steady work." : "Halfway there, you're flying!";
}

/** The wrap-up. */
export function finishLine(o: { sets: number; missed: number; volumeKg: number; records: number; minutes: number; style: VoiceStyle; ai?: AiLines }): string {
  const parts = [`That's the session done. ${o.sets} ${o.sets === 1 ? 'set' : 'sets'} in ${o.minutes} ${o.minutes === 1 ? 'minute' : 'minutes'}`];
  if (o.volumeKg > 0) parts[0] += `, ${Math.round(o.volumeKg).toLocaleString('en-GB')} kilos lifted`;
  parts[0] += '.';
  if (o.records) parts.push(o.records === 1 ? 'And a new record.' : `And ${o.records} new records.`);
  if (o.missed) parts.push(o.missed === 1 ? 'One missed set, which is fine: the plan adjusts.' : `${o.missed} missed sets: the plan adjusts next time.`);
  parts.push(o.ai?.outro ?? (o.style === 'tough' ? 'Good work. Eat, sleep, come back stronger.' : o.style === 'calm' ? 'Well done. Stretch off and have some water.' : 'Brilliant work today. Tap Finish and save when you are ready.'));
  return parts.join(' ');
}

/** What each spoken command does. */
export const VOICE_COMMANDS: Record<string, string[]> = {
  done: ['done', 'finished', 'got it', 'complete', 'tick'],
  missed: ['missed', 'failed', 'fail', 'couldn t'],
  skip: ['skip', 'skip rest', 'ready', 'let s go', 'go'],
  more: ['more time', 'thirty more', 'extra time', 'add time', 'thirty seconds'],
  next: ['what s next', 'next exercise', 'what next'],
  repeat: ['repeat', 'say again', 'say that again', 'pardon'],
  start: ['start', 'start set', 'begin', 'count'],
};
