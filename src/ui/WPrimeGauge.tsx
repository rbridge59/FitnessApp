// Live W′ balance: how much hard effort is left in the tank, and whether it will last this interval.
import { sustainable, timeToEmpty } from '../sim/wbal';

const fmt = (s: number) => (s >= 600 ? '10:00+' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

export function WPrimeGauge({ bal, w0, cp, power, target, remainingS }: { bal: number; w0: number; cp: number; power: number; target?: number; remainingS?: number }) {
  const pct = Math.max(0, Math.min(100, (bal / w0) * 100));
  const tone = pct > 50 ? 'good' : pct > 25 ? 'ok' : 'bad';
  const tte = timeToEmpty(bal, power, cp);
  let hint = power > cp ? `Empty in ${fmt(tte ?? 0)} at ${Math.round(power)} W` : bal < w0 * 0.98 ? 'Refilling' : 'Full';
  if (target && remainingS && target > cp) {
    const can = sustainable(bal, remainingS, cp)!;
    hint = can >= target ? `Enough for this interval (up to ${can} W)` : `Won't last at ${target} W: about ${can} W will see it out`;
  }
  return (
    <section className={`panel wbal ${tone}`} title="W′ is the energy you can spend above your threshold (CP, taken as your FTP). It refills when you ride below it.">
      <div className="wbal-head"><strong>W′ balance</strong><span>{Math.round(pct)}% · {(Math.max(0, bal) / 1000).toFixed(1)} of {(w0 / 1000).toFixed(1)} kJ</span></div>
      <div className="wbal-bar"><div style={{ width: `${pct}%` }} /></div>
      <div className="muted small">{hint}</div>
    </section>
  );
}
