// The trainer's voice: an upbeat British voice for counts and form cues.
let voice: SpeechSynthesisVoice | null = null;
const PREFERRED = [/Google UK English Female/i, /Microsoft (Libby|Sonia|Hazel|Maisie)/i, /Serena|Kate|Martha|Stephanie/i, /en-GB/i];
function pick() {
  const all = speechSynthesis.getVoices();
  for (const re of PREFERRED) { const v = all.find((x) => re.test(x.name) || re.test(x.lang)); if (v) return v; }
  return all.find((v) => v.lang.startsWith('en')) ?? null;
}
if (typeof speechSynthesis !== 'undefined') { voice = pick(); speechSynthesis.addEventListener?.('voiceschanged', () => { voice = pick(); }); }

export const voiceOn = () => localStorage.getItem('trainer.voice') !== '0';
const lastSaid = new Map<string, number>();

/** Say something. `urgent` cuts off whatever is being said; `gapMs` stops the same line repeating too often. */
export function say(text: string, opts: { urgent?: boolean; gapMs?: number } = {}) {
  if (!voiceOn() || typeof speechSynthesis === 'undefined') return;
  const now = Date.now();
  if (opts.gapMs && now - (lastSaid.get(text) ?? 0) < opts.gapMs) return;
  lastSaid.set(text, now);
  if (opts.urgent) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.lang = 'en-GB'; u.rate = 1.05; u.pitch = 1.05;
  speechSynthesis.speak(u);
}
export const busy = () => typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;

const PRAISE = ['Nice work', 'Great form', 'Lovely', 'Strong', 'Keep it up', "That's it"];
export const praise = () => PRAISE[Math.floor(Math.random() * PRAISE.length)];
