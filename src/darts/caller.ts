// The announcer: a British voice calling scores, in a classic darts-caller style.
let voice: SpeechSynthesisVoice | null = null;
const PREFERRED = [/Daniel/i, /Google UK English Male/i, /Microsoft (Ryan|George|Thomas)/i, /Arthur/i, /Oliver/i, /en-GB/i];
function pickVoice() {
  const all = speechSynthesis.getVoices();
  for (const re of PREFERRED) { const v = all.find((x) => re.test(x.name) || re.test(x.lang)); if (v) return v; }
  return all.find((v) => v.lang.startsWith('en')) ?? null;
}
if (typeof speechSynthesis !== 'undefined') { voice = pickVoice(); speechSynthesis.onvoiceschanged = () => { voice = pickVoice(); }; }

export const callerOn = () => localStorage.getItem('darts.caller') !== '0';

export function announce(text: string, opts: { rate?: number; pitch?: number; queue?: boolean } = {}) {
  if (!callerOn() || typeof speechSynthesis === 'undefined') return;
  if (!opts.queue) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.lang = 'en-GB'; u.rate = opts.rate ?? 0.92; u.pitch = opts.pitch ?? 0.85;
  speechSynthesis.speak(u);
}

/** What the caller says after a visit. */
export function callTurn(total: number, bust: boolean): string {
  if (bust) return 'No score!';
  if (total === 180) return 'One hundred... and... eighty!';
  if (total === 0) return 'No score.';
  return String(total);
}

export type Fanfare = { big: string; small?: string; tone: 'gold' | 'red' | 'green' } | null;
export function fanfareFor(total: number, bust: boolean, won: boolean, name: string): Fanfare {
  if (won) return { big: 'GAME SHOT!', small: `${name} takes the leg`, tone: 'green' };
  if (bust) return { big: 'BUST!', tone: 'red' };
  if (total === 180) return { big: '180!', small: 'Maximum!', tone: 'gold' };
  if (total >= 140) return { big: `${total}!`, small: 'Ton forty plus', tone: 'gold' };
  if (total >= 100) return { big: `${total}`, small: 'The ton', tone: 'gold' };
  return null;
}
