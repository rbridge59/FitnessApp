import { useState } from 'react';
import { canPlay, playInGame, type GameKind } from '../game';

/** Opens the Windows game with your profile and, if one is chosen, this workout. Hidden on other computers and phones. */
export function PlayInGame({ kind, chosen }: { kind: GameKind; chosen?: Parameters<typeof playInGame>[1] }) {
  const [msg, setMsg] = useState('');
  if (!canPlay()) return null;
  const play = async () => {
    try { await playInGame(kind, chosen); setMsg('Opening Pulse Ride. If nothing happens, open the game yourself once on this PC, then press this again.'); }
    catch (e) { setMsg((e as Error).message); }
  };
  return <><button className="secondary" onClick={() => void play()}>Play in Pulse Ride</button>{msg && <span className="muted small" onClick={() => setMsg('')}>{msg}</span>}</>;
}
