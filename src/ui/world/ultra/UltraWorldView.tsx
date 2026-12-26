// The game world at Ultra quality, for computers with a graphics card. Loaded only when chosen.
import { useEffect, useRef } from 'react';
import type { ViewProps } from '../../Flyover';
import type { Weather } from '../../WorldView';
import { loadBody } from './body';
import { loadCity } from './city';
import { createUltraWorld } from './world';

export default function UltraWorldView(props: ViewProps & { weather: Weather; onSlow: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const live = useRef({ ...props, at: 0 });
  useEffect(() => { live.current = { ...props, at: performance.now() }; },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.distance, props.speedMs, props.cadence, props.mode, props.gradePct, props.others]);
  const { route, kind, time, weather, onFail, onSlow } = props;

  useEffect(() => {
    const box = el.current; if (!box) return;
    let stop = false, cleanup = () => {};
    // If the body model can't be fetched, the simpler riders are used.
    Promise.all([loadBody().catch(() => null), route.world === 'thames' ? loadCity().catch(() => null) : null]).then(([body, city]) => {
      if (stop) return;
      let world: ReturnType<typeof createUltraWorld>;
      try { world = createUltraWorld(box, { route, kind, time, weather, body, city, live: () => live.current, onSlow }); }
      catch (e) { console.error(e); box.replaceChildren(); onFail("Ultra graphics couldn't start on this device, so this is High detail."); return; }
      let raf = 0, last = performance.now();
      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        const ms = now - last; last = now;
        world.frame(Math.min(0.1, ms / 1000), now); world.pace(ms);
      };
      raf = requestAnimationFrame(loop);
      const ro = new ResizeObserver(() => world.resize()); ro.observe(box);
      cleanup = () => { cancelAnimationFrame(raf); ro.disconnect(); world.dispose(); };
    });
    return () => { stop = true; cleanup(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, kind, time, weather]);

  return <div ref={el} className="flyover world ultra" />;
}
