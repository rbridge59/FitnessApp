// The Voice PT's speaker: the browser's speech voice, with a chosen voice and speed.
// Through headphones this talks over your music; most phones lower the music while it speaks.
import type { VoicePrefs } from './voicePt';

export const speechAvailable = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export function voices(): SpeechSynthesisVoice[] {
  if (!speechAvailable()) return [];
  return speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en')).sort((a, b) => Number(b.lang === 'en-GB') - Number(a.lang === 'en-GB') || a.name.localeCompare(b.name));
}
const PREFERRED = [/Google UK English (Male|Female)/i, /Microsoft (Ryan|Sonia|Libby|Thomas)/i, /Daniel|Serena|Kate|Arthur|Martha/i, /en-GB/i];
function pickVoice(name: string): SpeechSynthesisVoice | null {
  const all = voices();
  if (name) { const v = all.find((x) => x.name === name); if (v) return v; }
  for (const re of PREFERRED) { const v = all.find((x) => re.test(x.name) || re.test(x.lang)); if (v) return v; }
  return all[0] ?? null;
}

let last = '';
export const lastLine = () => last;

/** Say a line. `cut` stops whatever is being said first (for counts that must land on time). */
export function speak(text: string, prefs: Pick<VoicePrefs, 'voiceName' | 'rate'>, opts: { cut?: boolean; onEnd?: () => void; remember?: boolean } = {}) {
  if (!speechAvailable() || !text) { opts.onEnd?.(); return; }
  if (opts.cut) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice(prefs.voiceName);
  if (v) u.voice = v;
  u.lang = v?.lang ?? 'en-GB';
  u.rate = Math.min(1.6, Math.max(0.7, prefs.rate || 1));
  if (opts.onEnd) { const f = opts.onEnd; u.onend = () => f(); u.onerror = () => f(); }
  if (opts.remember !== false) last = text;
  speechSynthesis.speak(u);
}
export const hush = () => { if (speechAvailable()) speechSynthesis.cancel(); };
