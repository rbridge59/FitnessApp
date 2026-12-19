// Voice PT for PT sessions: a coach in your headphones who briefs the session, introduces each exercise
// with its weight, plates and a form cue, calls the rest down, counts holds (and reps if you like),
// cheers records and wraps up. Hands-free with "done", "missed", "skip", "more time", "repeat".
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { currentUser } from '../auth';
import { speak, hush, lastLine, speechAvailable, voices } from '../coach/speaker';
import { useVoiceCommands, voiceSupported } from '../voice/commands';
import {
  VOICE_COMMANDS, afterSetLine, briefLine, cueFrom, exerciseLine, finishLine, halfwayLine, holdCue, holdSeconds, loadPrefs, repCue, restCue, savePrefs, setLine,
  type AiLines, type VExercise, type VoicePrefs,
} from '../coach/voicePt';
import { findExercise } from '../library/exercises';
import { findDb, loadDb } from '../library/bigdb';

export { loadPrefs as loadVoicePrefs };

/** Form cues for an exercise from the library (Pulse guides first, then the big public-domain list). */
export async function cuesFor(name: string): Promise<string[]> {
  const ex = findExercise(name);
  if (ex) return cueFrom(ex.steps, ex.mistakes);
  try { const d = findDb(name, await loadDb()); return d ? cueFrom(d.st, []) : []; } catch { return []; }
}

/** The settings card shown at the top of a session. */
export function VoiceSettings({ prefs, onChange, aiState }: { prefs: VoicePrefs; onChange: (p: VoicePrefs) => void; aiState: string }) {
  const [open, setOpen] = useState(false);
  const [vs, setVs] = useState(() => voices());
  useEffect(() => { if (!speechAvailable()) return; const f = () => setVs(voices()); speechSynthesis.addEventListener?.('voiceschanged', f); return () => speechSynthesis.removeEventListener?.('voiceschanged', f); }, []);
  const set = (k: Partial<VoicePrefs>) => { const n = { ...prefs, ...k }; savePrefs(n); onChange(n); };
  if (!speechAvailable()) return <p className="muted small">This browser can't speak, so the voice coach is off. Try Chrome, Edge or Safari.</p>;
  return (
    <div className="voice-pt">
      <div className="row wrap">
        <label className="check"><input type="checkbox" checked={prefs.on} onChange={(e) => set({ on: e.target.checked })} /> 🎧 <b>Voice PT</b> in my headphones</label>
        {prefs.on && <button className="link small" onClick={() => setOpen((v) => !v)}>{open ? 'Hide options' : 'Options ▸'}</button>}
        {prefs.on && <button className="link small" onClick={() => speak(prefs.style === 'tough' ? 'Testing. Can you hear me? Good. Now lift.' : prefs.style === 'calm' ? 'Testing. You should hear me clearly over your music.' : "Testing! You should hear me nice and clear. Let's go!", prefs, { cut: true })}>Test voice</button>}
        {prefs.on && aiState && <span className="muted small">{aiState}</span>}
      </div>
      {prefs.on && open && (
        <div className="row wrap small inline-opts" style={{ marginTop: 6 }}>
          <label>Coach <select value={prefs.style} onChange={(e) => set({ style: e.target.value as VoicePrefs['style'] })}><option value="calm">Calm</option><option value="upbeat">Upbeat</option><option value="tough">Tough love</option></select></label>
          <label>Talk <select value={prefs.detail} onChange={(e) => set({ detail: e.target.value as VoicePrefs['detail'] })}><option value="full">Full coaching (form cues)</option><option value="brief">Just the essentials</option></select></label>
          <label>Voice <select value={prefs.voiceName} onChange={(e) => set({ voiceName: e.target.value })}><option value="">Best British voice</option>{vs.map((v) => <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>)}</select></label>
          <label>Speed <select value={prefs.rate} onChange={(e) => set({ rate: Number(e.target.value) })}>{[0.85, 1, 1.1, 1.25].map((r) => <option key={r} value={r}>{r === 1 ? 'Normal' : `${r}×`}</option>)}</select></label>
          <label className="check"><input type="checkbox" checked={prefs.countReps} onChange={(e) => set({ countReps: e.target.checked })} /> Count my reps</label>
          {prefs.countReps && <label>Tempo <select value={prefs.tempo} onChange={(e) => set({ tempo: Number(e.target.value) })}>{[2, 3, 4, 5].map((t) => <option key={t} value={t}>{t} s a rep</option>)}</select></label>}
          {voiceSupported() && <label className="check"><input type="checkbox" checked={prefs.listen} onChange={(e) => set({ listen: e.target.checked })} /> Hands-free: say “done”, “missed”, “skip”, “more time”, “repeat”</label>}
          <label className="check"><input type="checkbox" checked={prefs.ai} onChange={(e) => set({ ai: e.target.checked })} /> Personal lines from the AI coach</label>
        </div>
      )}
    </div>
  );
}

export interface VoiceSessionInput {
  prefs: VoicePrefs;
  planName: string;
  dayName: string;
  /** Exercises as they stand (after swaps), with today's targets. */
  exercises: (VExercise & { why?: string; lastTime?: string })[];
  lastNote?: string;
}

/**
 * The coach's brain for one session. Call the returned functions as things happen; it speaks
 * (or stays quiet when Voice PT is off).
 */
export function useVoicePt(input: VoiceSessionInput) {
  const { prefs } = input;
  const inp = useRef(input); inp.current = input;
  const ai = useRef<AiLines | undefined>(undefined);
  const [aiState, setAiState] = useState('');
  const [counting, setCounting] = useState<{ xi: number; kind: 'hold' | 'reps'; n: number; total: number } | null>(null);
  const halfSaid = useRef(false);
  const lastRest = useRef(-1);
  const seed = useRef(0);
  const briefed = useRef(false);
  const on = prefs.on && speechAvailable();
  const say = (t: string, cut = false, onEnd?: () => void) => { if (on) speak(t, inp.current.prefs, { cut, onEnd }); };

  // Form cues from the library for anything that doesn't have them yet.
  const [cues, setCues] = useState<Record<string, string[]>>({});
  const names = input.exercises.map((x) => x.name).join('|');
  useEffect(() => {
    if (!on) return;
    let live = true;
    Promise.all(inp.current.exercises.map(async (x) => [x.name, await cuesFor(x.name)] as const)).then((r) => { if (live) setCues(Object.fromEntries(r)); });
    return () => { live = false; };
  }, [names, on]);
  const firstCues = useRef<string[] | null>(null);
  const ex = (xi: number): VExercise => { const x = inp.current.exercises[xi]; return { ...x, cues: x.cues ?? cues[x.name] ?? (xi === 0 ? firstCues.current ?? undefined : undefined) }; };
  const style = () => ({ style: inp.current.prefs.style, detail: inp.current.prefs.detail, ai: ai.current });

  /** Opening brief, then the first exercise and set. */
  const start = async () => {
    if (!on || briefed.current) return;
    briefed.current = true;
    const i = inp.current;
    if (i.prefs.ai) {
      setAiState('Getting your coach ready…');
      try {
        const r = await Promise.race([
          api<{ intro: string; exercises: { name: string; cues: string[] }[]; outro: string }>('/api/pt/voice', { method: 'POST', body: { style: i.prefs.style, planName: i.planName, dayName: i.dayName, lastNote: i.lastNote, exercises: i.exercises.map((x) => ({ name: x.name, sets: x.sets, reps: x.reps, kg: x.kg, targetReps: x.targetReps, why: x.why, lastTime: x.lastTime })) } }),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('slow')), 8000)),
        ]);
        ai.current = { intro: r.intro, outro: r.outro, cues: Object.fromEntries(r.exercises.map((e) => [e.name, e.cues])) };
        setAiState('Personal coaching on');
      } catch { setAiState(''); }
    }
    // Make sure the first exercise's form cues are ready before the intro.
    if (!cues[i.exercises[0]?.name] && i.exercises[0]) { const c = await cuesFor(i.exercises[0].name); setCues((m) => ({ ...m, [i.exercises[0].name]: c })); firstCues.current = c; }
    const first = currentUser()?.name?.split(' ')[0];
    say(briefLine({ first, planName: i.planName, dayName: i.dayName, exercises: i.exercises.map((_, xi) => ex(xi)), ...style() }), true);
    say(exerciseLine(ex(0), { ...style(), first: true }));
    say(setLine(ex(0), 1, style()));
  };

  /** After a set is ticked. `next` is the next set to do, if any. */
  const afterSet = (o: { xi: number; missed: boolean; record?: string | null; restSec: number; nextKg?: number | null; next: { xi: number; si: number } | null; doneN: number; total: number }) => {
    if (!on) return;
    stopCount();
    seed.current++;
    const lastOfEx = !o.next || o.next.xi !== o.xi;
    say(afterSetLine({ missed: o.missed, record: o.record, restSec: o.next ? o.restSec : 0, nextKg: o.nextKg, style: inp.current.prefs.style, seed: seed.current, lastOfExercise: lastOfEx, finished: !o.next }), true);
    if (!halfSaid.current && o.next && o.doneN >= o.total / 2 && o.total >= 6) { halfSaid.current = true; say(halfwayLine(inp.current.prefs.style)); }
    if (!o.next) return;
    // New exercise: introduce it during the rest so there's time to set up.
    if (lastOfEx) say(exerciseLine(ex(o.next.xi), { ...style(), first: false }));
    if (o.restSec <= 0) say(setLine(ex(o.next.xi), o.next.si + 1, style()));
    lastRest.current = -1;
  };

  /** Each tick of the rest timer. */
  const restTick = (left: number, total: number, next: { xi: number; si: number } | null) => {
    if (!on || left === lastRest.current) return;
    lastRest.current = left;
    const nx = next ? ex(next.xi) : null;
    const nextName = nx ? (next!.si === 0 ? nx.name : `set ${next!.si + 1}`) : null;
    const c = restCue(left, total, nextName, inp.current.prefs.style);
    if (c) say(c, left <= 3);
  };
  const restOver = (next: { xi: number; si: number } | null) => {
    if (!on || !next) return;
    say(setLine(ex(next.xi), next.si + 1, style()), true);
  };
  const finish = (o: { sets: number; missed: number; volumeKg: number; records: number; minutes: number }) => { if (on) say(finishLine({ ...o, style: inp.current.prefs.style, ai: ai.current }), true); };
  const whatsNext = (next: { xi: number; si: number } | null) => { if (!on) return; if (!next) { say('Every set is done. Tap Finish and save.', true); return; } say(`${ex(next.xi).name}, set ${next.si + 1} of ${ex(next.xi).sets}: ${setLine(ex(next.xi), next.si + 1, style()).split('. ').slice(1).join('. ')}`, true); };
  const repeat = () => { if (on && lastLine()) speak(lastLine(), inp.current.prefs, { cut: true }); };

  // Counting holds and reps.
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopCount = () => { if (timer.current) clearInterval(timer.current); timer.current = null; setCounting(null); };
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); hush(); }, []);
  /** Start a set: holds count down (and call `onHoldDone`), reps are counted at the tempo if asked. */
  const startSet = (xi: number, target: number | null, onHoldDone: () => void) => {
    stopCount();
    const x = ex(xi);
    const hold = holdSeconds(x.reps);
    if (hold != null) {
      const total = target ?? hold;
      let left = total;
      setCounting({ xi, kind: 'hold', n: left, total });
      say(holdCue(left, total) ?? '', true);
      timer.current = setInterval(() => {
        left--;
        setCounting({ xi, kind: 'hold', n: left, total });
        const c = holdCue(left, total);
        if (c) say(c, left <= 3);
        if (left <= 0) { if (timer.current) clearInterval(timer.current); timer.current = null; setCounting(null); onHoldDone(); }
      }, 1000);
      return;
    }
    const reps = target ?? 0;
    if (!reps) { say(inp.current.prefs.style === 'tough' ? 'Go.' : 'Go when ready.', true); return; }
    let n = 0;
    setCounting({ xi, kind: 'reps', n, total: reps });
    say('Ready. Go.', true);
    timer.current = setInterval(() => {
      n++;
      setCounting({ xi, kind: 'reps', n, total: reps });
      say(repCue(n, reps, inp.current.prefs.style), true);
      if (n >= reps) { if (timer.current) clearInterval(timer.current); timer.current = null; setTimeout(() => setCounting(null), 1500); }
    }, Math.max(1.5, inp.current.prefs.tempo) * 1000);
  };

  return { on, aiState, counting, start, afterSet, restTick, restOver, finish, whatsNext, repeat, startSet, stopCount };
}

/** Listen for spoken commands while a voice session runs. */
export function useVoicePtCommands(active: boolean, prefs: VoicePrefs, handlers: Record<keyof typeof VOICE_COMMANDS, () => void>) {
  return useVoiceCommands(active && prefs.on && prefs.listen, VOICE_COMMANDS, handlers, true);
}
