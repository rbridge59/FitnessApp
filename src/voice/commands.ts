// Hands-free voice commands using the browser's speech recognition (Chrome, Edge, Safari).
import { useEffect, useRef, useState } from 'react';

type Rec = { continuous: boolean; interimResults: boolean; lang: string; start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const Ctor = (): (new () => Rec) | undefined => (window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Rec }).webkitSpeechRecognition;
export const voiceSupported = () => typeof window !== 'undefined' && !!Ctor();
export const voiceCommandsOn = () => localStorage.getItem('voiceCommands') === '1';

/** Find which command a phrase matches. Commands map a name to the words that trigger it. */
export function matchCommand(phrase: string, commands: Record<string, string[]>): string | null {
  const p = ` ${phrase.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ')} `;
  for (const [name, words] of Object.entries(commands)) if (words.some((w) => p.includes(` ${w} `))) return name;
  return null;
}

/** Listen while `active`; call handlers[name] when a command is heard. Returns status for the UI. */
export function useVoiceCommands(active: boolean, commands: Record<string, string[]>, handlers: Record<string, () => void>, force = false) {
  const [status, setStatus] = useState<'off' | 'listening' | 'error'>('off');
  const [heard, setHeard] = useState('');
  const h = useRef(handlers); h.current = handlers;
  const c = useRef(commands); c.current = commands;
  useEffect(() => {
    const C = Ctor();
    if (!active || !C || !(force || voiceCommandsOn())) { setStatus('off'); return; }
    let stopped = false;
    // Don't obey our own coach: ignore anything heard while (or just after) the app is speaking.
    let lastSpoke = 0;
    const poll = setInterval(() => { if (typeof speechSynthesis !== 'undefined' && (speechSynthesis.speaking || speechSynthesis.pending)) lastSpoke = Date.now(); }, 150);
    const rec = new C();
    rec.continuous = true; rec.interimResults = false; rec.lang = 'en-GB';
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (!r.isFinal || Date.now() - lastSpoke < 1500) continue;
        const text = r[0].transcript;
        const cmd = matchCommand(text, c.current);
        if (cmd) { setHeard(cmd); h.current[cmd]?.(); }
      }
    };
    rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { stopped = true; setStatus('error'); } };
    rec.onend = () => { if (!stopped) { try { rec.start(); } catch { /* already started */ } } };
    try { rec.start(); setStatus('listening'); } catch { setStatus('error'); }
    return () => { stopped = true; clearInterval(poll); rec.onend = null; try { rec.abort(); } catch { /* ignore */ } };
  }, [active, force]);
  return { status, heard };
}
