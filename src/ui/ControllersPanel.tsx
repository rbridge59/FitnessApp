import { useEffect, useRef, useState } from 'react';
import { DEFAULT_BINDINGS, ZwiftController, detectShifts, findChangedSignal, type Bindings, type Signals } from '../ble/zwiftController';
import { GEAR_COUNT, gearFactor } from '../sim/gears';

const BINDINGS_KEY = 'controllerBindings';
function loadBindings(): Bindings {
  try {
    const saved = JSON.parse(localStorage.getItem(BINDINGS_KEY) ?? 'null') as Bindings | null;
    if (saved) {
      // A taught button replaces any built-in default for that same button.
      const taught = new Set([...saved.shiftUp, ...saved.shiftDown].map((b) => b.signal));
      const keep = (l: typeof saved.shiftUp) => l.filter((b) => !taught.has(b.signal));
      return { shiftUp: [...saved.shiftUp, ...keep(DEFAULT_BINDINGS.shiftUp)], shiftDown: [...saved.shiftDown, ...keep(DEFAULT_BINDINGS.shiftDown)] };
    }
  } catch { /* ignore */ }
  return DEFAULT_BINDINGS;
}
function saveLearned(kind: keyof Bindings, b: { signal: string; idle: number }) {
  const saved = (JSON.parse(localStorage.getItem(BINDINGS_KEY) ?? 'null') as Bindings | null) ?? { shiftUp: [], shiftDown: [] };
  const other = kind === 'shiftUp' ? 'shiftDown' : 'shiftUp';
  saved[other] = saved[other].filter((x) => x.signal !== b.signal); // a button can't do both
  saved[kind] = [b, ...saved[kind].filter((x) => x.signal !== b.signal)];
  localStorage.setItem(BINDINGS_KEY, JSON.stringify(saved));
}

interface Connected { c: ZwiftController; battery?: number }

/** Connect Zwift Click/Play/Ride controllers; shows and changes the virtual gear. */
export function ControllersPanel({ gear, onShift, setError }: { gear: number; onShift: (delta: number) => void; setError: (e: string) => void }) {
  const [list, setList] = useState<Connected[]>([]);
  const [learning, setLearning] = useState<keyof Bindings | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [showLog, setShowLog] = useState(false);
  const bindings = useRef<Bindings>(loadBindings());
  const learnIdle = useRef<Signals | null>(null);
  const learningRef = useRef<keyof Bindings | null>(null);
  const shiftRef = useRef(onShift);
  useEffect(() => { shiftRef.current = onShift; }, [onShift]);

  // Keyboard shifting too: + / - or the up / down arrow keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') { shiftRef.current(1); e.preventDefault(); }
      if (e.key === '-' || e.key === 'ArrowDown') { shiftRef.current(-1); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const connect = async () => {
    setError('');
    const addLog = (line: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${line}`, ...l].slice(0, 60));
    try {
      let c!: ZwiftController;
      c = await ZwiftController.connect(() => { addLog(`${c?.name ?? 'Controller'} disconnected`); setList((l) => l.filter((x) => x.c !== c)); }, (line) => addLog(line));
      let prev: Signals = {};
      c.onRaw = (hex) => addLog(`${c.name}: ${hex}`);
      c.onBattery = (pct) => setList((l) => l.map((x) => (x.c === c ? { ...x, battery: pct } : x)));
      c.onSignals = (sig) => {
        const kind = learningRef.current;
        if (kind) {
          if (!learnIdle.current) { learnIdle.current = sig; }
          else {
            const found = findChangedSignal(learnIdle.current, sig);
            if (found) {
              saveLearned(kind, found);
              bindings.current = loadBindings();
              learningRef.current = null; learnIdle.current = null; setLearning(null);
            }
          }
        } else {
          const { up, down } = detectShifts(prev, sig, bindings.current);
          if (up) shiftRef.current(1);
          if (down) shiftRef.current(-1);
        }
        prev = sig;
      };
      setList((l) => [...l, { c }]);
    } catch (e) {
      // Only a cancelled device chooser is silent; every other failure is shown and logged.
      const msg = (e as Error).message;
      if ((e as Error).name === 'NotFoundError' && /cancel/i.test(msg)) return;
      setError(`Controller: ${msg}`); addLog(`error: ${msg}`); setShowLog(true);
    }
  };

  const learn = (kind: keyof Bindings) => {
    // Use the current state of all controllers as "nothing pressed", then wait for a change.
    learnIdle.current = list.reduce<Signals>((acc, x) => ({ ...acc, ...x.c.signals }), {});
    if (Object.keys(learnIdle.current).length === 0) learnIdle.current = null; // first message will be the idle state
    learningRef.current = kind; setLearning(kind);
  };

  const resetLearned = () => { localStorage.removeItem(BINDINGS_KEY); bindings.current = loadBindings(); };

  return (
    <section className="panel controllers">
      <div className="gear">
        <button className="secondary" onClick={() => onShift(-1)} aria-label="Easier gear">−</button>
        <div><span className="label">Gear</span><b>{gear}</b><small>/{GEAR_COUNT} · ×{gearFactor(gear).toFixed(2)}</small></div>
        <button className="secondary" onClick={() => onShift(1)} aria-label="Harder gear">+</button>
      </div>
      <div className="ctl-list">
        <button onClick={connect}>Connect Zwift controller</button>
        {list.map((x, i) => <span key={i} className="pill on">{x.c.name}{x.battery !== undefined ? ` · ${x.battery}%` : ''}</span>)}
        <button className="secondary" onClick={() => setShowLog(!showLog)}>{showLog ? 'Hide' : 'Show'} raw data</button>
        {list.length > 0 && (
          <>
            <button className="secondary" onClick={() => learn('shiftUp')}>{learning === 'shiftUp' ? 'Press your harder-gear button…' : 'Set harder-gear button'}</button>
            <button className="secondary" onClick={() => learn('shiftDown')}>{learning === 'shiftDown' ? 'Press your easier-gear button…' : 'Set easier-gear button'}</button>
            <button className="secondary" onClick={resetLearned}>Reset buttons</button>
          </>
        )}
      </div>
      <small className="hint">Keyboard: + / − or ↑ / ↓ also change gear. Put a Click or Play into pairing mode before connecting, and close the Zwift app so it doesn't grab them.</small>
      {showLog && <pre className="raw">{log.join('\n') || 'Press a button…'}</pre>}
    </section>
  );
}
