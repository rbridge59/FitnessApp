import { useEffect, useMemo, useRef, useState } from 'react';
import { CamFeed, cameraNames, listCameras } from './darts/cameras';
import { DartEngine, type EngineEvent } from './darts/engine';
import { calibrateCamera, calibrateFromBoard, intersect, projectUV, rayAt, type CamParams } from './darts/camModel';
import type { CamSetup } from './darts/detect';
import { BOARD_POINTS, CAL_MARKS, R, positionOf, scoreAt, turned, type Hit } from './darts/board';
import { DartBoard, type Marker } from './darts/Board';
import { autoCalibrate, orient, twentyFromOld, twentyFromTap, type AutoCal } from './darts/autoCal';
import {
  CRICKET_TARGETS, checkout, endTurn, newAtc, newCricket, newX01, throwDart, x01Average, x01Live, type GameState,
} from './darts/games';

type Click = { u: number; v: number } | null;
// width: picture width the calibration was made at. clicks: board points clicked for board-point calibration (pixels at that width).
// turn: segments (18 degrees each, clockwise; halves allowed) the clicked points are turned by, to fix points clicked off the wires.
interface SavedCam { deviceId: string; setup: CamSetup; params?: CamParams; rms?: number; width?: number; clicks?: Click[]; turn?: number }
/** A calibration made at one picture width, used at another (pixel positions scale with the width). */
const scaleParams = (p: CamParams | undefined, from: number, to: number): CamParams | undefined => {
  if (!p || from === to) return p;
  const s = to / from;
  return { ...p, f: p.f * s, u0: p.u0 * s, h: p.h ? [p.h[0] * s, p.h[1] * s, p.h[2] * s, p.h[3], p.h[4]] : undefined, hv: p.hv ? p.hv.map((x) => x * s) : undefined, iw: p.iw && p.iw * s, ih: p.ih && p.ih * s };
};
const DEFAULT_SETUP: CamSetup = { surfaceY: 0.62, band: 0.4, up: true };
const SLOTS = 3;
const load = (): (SavedCam | null)[] => { try { const v = JSON.parse(localStorage.getItem('darts.cams') ?? '[]'); return Array.from({ length: SLOTS }, (_, i) => v[i] ?? null); } catch { return [null, null, null]; } };

type Tab = 'play' | 'cameras' | 'calibrate' | 'sridu';
const TAB_NAMES: Record<Tab, string> = { play: 'Play', cameras: 'Cameras', calibrate: 'Calibrate', sridu: 'Sridu' };
type GameKind = 'x01-501' | 'x01-301' | 'x01-501-straight' | 'cricket' | 'atc';
const GAME_NAMES: Record<GameKind, string> = { 'x01-501': '501 (double out)', 'x01-301': '301 (double out)', 'x01-501-straight': '501 (straight out)', cricket: 'Cricket', atc: 'Around the clock' };

import { announce as say, callTurn, fanfareFor, type Fanfare } from './darts/caller';
import { Mascot } from './darts/Mascot';
import { SriduTab } from './darts/SriduTab';

export function DartsPage() {
  const [tab, setTab] = useState<Tab>('play');
  const [saved, setSaved] = useState<(SavedCam | null)[]>(load);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [feeds, setFeeds] = useState<(CamFeed | null)[]>([null, null, null]);
  const [error, setError] = useState('');
  const [moving, setMoving] = useState(false);
  const engine = useRef<DartEngine | null>(null);
  const handler = useRef<(e: EngineEvent) => void>(() => {});

  useEffect(() => { localStorage.setItem('darts.cams', JSON.stringify(saved)); }, [saved]);

  const findCameras = async () => {
    setError('');
    try { setDevices(await listCameras()); } catch (e) { setError((e as Error).message); }
  };

  // Start the saved cameras when the page opens. Sridu runs in its own tab and needs the cameras,
  // and Windows only lets one page have them, so let go of them while its tab is showing.
  const camerasOn = tab !== 'sridu';
  useEffect(() => {
    if (!camerasOn) { setFeeds([null, null, null]); setMoving(false); return; }
    const ids = load().map((s) => s?.deviceId);
    if (!ids.some(Boolean)) return;
    let stop = false;
    (async () => {
      try {
        setDevices(await listCameras());
        // Start cameras one at a time: starting them together can overload the USB bus.
        const fs: (CamFeed | null)[] = [];
        for (const [i, id] of ids.entries()) { if (!id) { fs.push(null); continue; } const f = new CamFeed(id); try { await f.start(); fs.push(f); } catch (e) { fs.push(null); setError(`Camera ${i + 1} ${(e as Error).message}`); } }
        if (stop) fs.forEach((f) => f?.stop()); else setFeeds(fs);
      } catch (e) { setError((e as Error).message); }
    })();
    return () => { stop = true; };
  }, [camerasOn]);
  useEffect(() => () => feeds.forEach((f) => f?.stop()), [feeds]);

  const pickCamera = async (slot: number, deviceId: string) => {
    feeds[slot]?.stop();
    let f: CamFeed | null = null;
    if (deviceId) {
      f = new CamFeed(deviceId);
      try { await f.start(); } catch (e) { setError(`Camera ${slot + 1} ${(e as Error).message}`); f = null; }
    }
    setFeeds((fs) => fs.map((x, i) => (i === slot ? f : x)));
    setSaved((s) => s.map((x, i) => (i === slot ? (deviceId ? { deviceId, setup: x?.setup ?? DEFAULT_SETUP } : null) : x)));
  };
  const setSetup = (slot: number, patch: Partial<CamSetup>) =>
    setSaved((s) => s.map((x, i) => (i === slot && x ? { ...x, setup: { ...x.setup, ...patch }, params: x.params } : x)));

  // (Re)build the detection engine whenever cameras or their settings change.
  useEffect(() => {
    const cams = feeds.flatMap((f, i) => (f && saved[i] ? [{ feed: f, setup: saved[i]!.setup, params: scaleParams(saved[i]!.params, saved[i]!.width ?? 320, f.width), slot: i }] : []));
    if (!cams.length) { engine.current?.stop(); engine.current = null; return; }
    const e = new DartEngine(cams);
    e.onEvent = (ev) => { if (ev.type === 'motion') setMoving(ev.moving); handler.current(ev); };
    const t = setTimeout(() => e.start(), 800); // let exposure settle
    engine.current = e;
    return () => { clearTimeout(t); e.stop(); };
  }, [feeds, saved]);

  // Calibration measures one dart at a time against the empty board.
  useEffect(() => { if (engine.current) engine.current.calibrating = tab === 'calibrate'; });
  useEffect(() => { if (tab === 'calibrate') engine.current?.resetReference(); }, [tab]);

  const slotsInEngine = feeds.flatMap((f, i) => (f && saved[i] ? [i] : []));
  const calibrated = slotsInEngine.filter((i) => saved[i]?.params).length >= 2;

  return (
    <>
      <header>
        <h1>Darts</h1>
        <div className="devices">
          {[0, 1, 2].map((i) => <span key={i} className={`pill ${feeds[i] ? 'on' : ''}`}>Cam {i + 1}{saved[i]?.params ? ' ✓' : ''}</span>)}
          <span className={`pill ${moving ? 'warnpill' : ''}`}>{moving ? 'Movement' : 'Still'}</span>
        </div>
      </header>
      <nav className="subtabs">
        {(Object.keys(TAB_NAMES) as Tab[]).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{TAB_NAMES[t]}</button>)}
      </nav>
      {error && <p className="warn" onClick={() => setError('')}>{error}</p>}
      {tab === 'cameras' && <CamerasTab devices={devices} feeds={feeds} saved={saved} onFind={findCameras} onPick={pickCamera} onSetup={setSetup} engine={engine} />}
      {tab === 'calibrate' && <CalibrateTab handler={handler} engine={engine} slots={slotsInEngine} feeds={feeds} saved={saved}
        onSolved={(params) => setSaved((s) => s.map((x, i) => (x && params[i] ? { ...x, params: params[i]!.params, rms: params[i]!.rms, width: feeds[i]?.width } : x)))}
        onBoardSaved={(slot, params, rms, clicks, width, turn) => setSaved((s) => s.map((x, i) => (x && i === slot ? { ...x, params, rms, width, clicks, turn } : x)))} />}
      {tab === 'sridu' && <SriduTab />}
      {tab === 'play' && <PlayTab handler={handler} auto={calibrated} engine={engine} slots={slotsInEngine} />}
    </>
  );
}

// ---------------- Cameras ----------------
function CamerasTab({ devices, feeds, saved, onFind, onPick, onSetup, engine }: {
  devices: MediaDeviceInfo[]; feeds: (CamFeed | null)[]; saved: (SavedCam | null)[]; onFind: () => void;
  onPick: (slot: number, id: string) => void; onSetup: (slot: number, p: Partial<CamSetup>) => void; engine: React.RefObject<DartEngine | null>;
}) {
  return (
    <div className="panel">
      <p>Connect the three USB cameras to this PC, then click <strong>Find cameras</strong> and choose one for each slot. The blue area is where the app looks for darts. If the camera looks across the board from the side, <strong>click on the board's surface line</strong> (where the darts go into it). If it looks down at the board face, click just below the bottom of the board and slide <strong>Search height</strong> until the blue area covers the whole board. The app works out which end of a dart is the point by itself; "Darts point up" only settles it when it can't tell. Avoid a lamp that throws sharp dart shadows onto the board.</p>
      <button onClick={onFind}>Find cameras</button>{' '}
      <button className="secondary" onClick={() => engine.current?.resetReference()}>Board is empty: reset</button>
      <div className="cam-grid">
        {[0, 1, 2].map((i) => (
          <div key={i} className="cam-cell">
            <select value={saved[i]?.deviceId ?? ''} onChange={(e) => onPick(i, e.target.value)}>
              <option value="">Camera {i + 1}: none</option>
              {devices.map((d, k) => <option key={d.deviceId} value={d.deviceId} disabled={saved.some((x, j) => j !== i && x?.deviceId === d.deviceId)}>{cameraNames(devices)[k]}</option>)}
            </select>
            {feeds[i] && saved[i] ? <Preview feed={feeds[i]!} setup={saved[i]!.setup} slot={i} engine={engine} onSetup={(p) => onSetup(i, p)} /> : <div className="cam-empty">No camera</div>}
            {saved[i] && (
              <div className="adjust">
                <label><input type="checkbox" checked={saved[i]!.setup.up} onChange={(e) => onSetup(i, { up: e.target.checked })} /> Darts point up</label>
                <label>Search height <input type="range" min={0.1} max={0.98} step={0.02} value={saved[i]!.setup.band} onChange={(e) => onSetup(i, { band: +e.target.value })} /></label>
                {saved[i]!.rms !== undefined && <span className="muted">calibrated, {saved[i]!.rms!.toFixed(1)} px fit</span>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Preview({ feed, setup, slot, engine, onSetup }: { feed: CamFeed; setup: CamSetup; slot: number; engine: React.RefObject<DartEngine | null>; onSetup: (p: Partial<CamSetup>) => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = cv.current; if (!c || !feed.ready) return;
      const w = c.width = 480, h = c.height = Math.round(480 * feed.video.videoHeight / feed.video.videoWidth);
      const g = c.getContext('2d')!;
      g.drawImage(feed.video, 0, 0, w, h);
      const sy = setup.surfaceY * h, bh = setup.band * h;
      g.fillStyle = 'rgba(43,111,255,0.15)'; g.fillRect(0, setup.up ? sy - bh : sy, w, bh);
      g.strokeStyle = '#ffd166'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, sy); g.lineTo(w, sy); g.stroke();
      const e = engine.current; const k = e?.cams.findIndex((c) => c.feed === feed) ?? -1;
      const u = k >= 0 ? e!.lastTips[k] : null;
      if (u !== null && u !== undefined) {
        const x = (u / feed.width) * w, v = e!.lastRows[k], vy = v !== null && v !== undefined ? (v / feed.height) * h : sy;
        g.strokeStyle = '#ff4d4d'; g.beginPath(); g.moveTo(x, vy - 30); g.lineTo(x, vy + 10); g.stroke();
        g.fillStyle = '#ff4d4d'; g.beginPath(); g.arc(x, vy, 4, 0, 7); g.fill();
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [feed, setup, engine, slot]);
  return <canvas ref={cv} className="cam-preview" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onSetup({ surfaceY: (e.clientY - r.top) / r.height }); }} />;
}

// ---------------- Calibrate ----------------
/** A picture of what one camera saw for a calibration dart, cropped to the search band. vy: tip height (0-1). */
interface Shot { src: string; vy: number; top: number; bottom: number } // top/bottom: crop edges, 0-1 of the full picture height
function snap(feed: CamFeed | null, setup: CamSetup | undefined, u: number | null, v: number | null): Shot | null {
  if (!feed?.ready || !setup || u === null) return null;
  const W = 480, H = Math.round((W * feed.video.videoHeight) / feed.video.videoWidth);
  const sy = setup.surfaceY * H, bh = setup.band * H;
  const top = Math.max(0, Math.round(setup.up ? sy - bh : sy - 20)), bottom = Math.min(H, Math.round(setup.up ? sy + 20 : sy + bh));
  const c = document.createElement('canvas'); c.width = W; c.height = Math.max(10, bottom - top);
  c.getContext('2d')!.drawImage(feed.video, 0, -top, W, H);
  const vy = ((v !== null ? (v / feed.height) * H : sy) - top) / c.height;
  return { src: c.toDataURL('image/jpeg', 0.85), vy, top: top / H, bottom: (top + c.height) / H };
}

// ---------------- Calibrate (screen) ----------------
function CalibrateTab(props: {
  handler: React.RefObject<(e: EngineEvent) => void>; engine: React.RefObject<DartEngine | null>; slots: number[];
  feeds: (CamFeed | null)[]; saved: (SavedCam | null)[]; onSolved: (p: ({ params: CamParams; rms: number } | null)[]) => void;
  onBoardSaved: (slot: number, params: CamParams, rms: number, clicks: Click[], width: number, turn: number) => void;
}) {
  const [mode, setMode] = useState<'board' | 'darts'>('board');
  return (
    <>
      <nav className="subtabs">
        <button className={mode === 'board' ? 'on' : ''} onClick={() => setMode('board')}>Find the board (recommended)</button>
        <button className={mode === 'darts' ? 'on' : ''} onClick={() => setMode('darts')}>With darts</button>
      </nav>
      {mode === 'board' ? <BoardPointsCal slots={props.slots} feeds={props.feeds} saved={props.saved} onSave={props.onBoardSaved} /> : <DartCalibration {...props} />}
    </>
  );
}

/** A still picture from a camera at the size the app analyses. */
function still(feed: CamFeed | null): { src: string; w: number; h: number } | null {
  if (!feed?.ready) return null;
  const w = feed.width, h = feed.height, c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(feed.video, 0, 0, w, h);
  return { src: c.toDataURL('image/jpeg', 0.92), w, h };
}

/** A still picture plus its pixels (colour), for finding the board automatically. */
function stillData(feed: CamFeed | null): { pic: { src: string; w: number; h: number }; img: ImageData } | null {
  if (!feed?.ready) return null;
  const w = feed.width, h = feed.height, c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(feed.video, 0, 0, w, h);
  return { pic: { src: c.toDataURL('image/jpeg', 0.92), w, h }, img: ctx.getImageData(0, 0, w, h) };
}

/** SVG paths of the board's rings and wires as a calibrated camera sees them (picture pixels), and the 20 segment as a filled shape. */
function boardPaths(c: CamParams): { lines: string[]; twenty: string } {
  if (!c.hv) return { lines: [], twenty: '' };
  const lines: string[] = [];
  const toD = (ps: ([number, number] | null)[]) => { const q = ps.filter((p): p is [number, number] => !!p); return q.length > 1 ? 'M' + q.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L') : ''; };
  const at = (deg: number, r: number) => projectUV(c, Math.sin((deg * Math.PI) / 180) * r, Math.cos((deg * Math.PI) / 180) * r);
  for (const r of [R.bull, R.outerBull, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut]) lines.push(toD(Array.from({ length: 97 }, (_, k) => at((k / 96) * 360, r))));
  for (let i = 0; i < 20; i++) lines.push(toD(Array.from({ length: 9 }, (_, k) => at(9 + i * 18, R.outerBull + ((R.doubleOut - R.outerBull) * k) / 8))));
  const edge = Array.from({ length: 7 }, (_, k) => -9 + k * 3);
  const twenty = toD([...edge.map((d) => at(d, R.doubleOut)), ...[...edge].reverse().map((d) => at(d, R.outerBull))]);
  return { lines: lines.filter(Boolean), twenty: twenty && twenty + ' Z' };
}

const CAM_COLOURS = ['#ff9f1c', '#2ec4b6', '#e71d36'];
/** What each camera saw for the last dart in a game, to find out why a dart was scored wrongly. */
interface SeenDart { cams: { slot: number; src: string; w: number; h: number; u: number | null; v: number | null; each: { x: number; y: number } | null; paths: { lines: string[]; twenty: string } }[]; x?: number; y?: number; spread?: number }
function snapSeen(engine: DartEngine | null, slots: number[], e: Extract<EngineEvent, { type: 'dart' }>): SeenDart | null {
  if (!engine) return null;
  const cams = engine.cams.map((c, k) => {
    const f = c.feed, w = f.width, h = f.height, cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    if (f.ready) cv.getContext('2d')!.drawImage(f.video, 0, 0, w, h);
    return { slot: slots[k] ?? k, src: cv.toDataURL('image/jpeg', 0.85), w, h, u: e.tips[k] ?? null, v: e.rows?.[k] ?? null, each: e.each?.[k] ?? null, paths: c.params ? boardPaths(c.params) : { lines: [], twenty: '' } };
  });
  return { cams, x: e.x, y: e.y, spread: e.spread };
}

function SeenView({ seen }: { seen: SeenDart }) {
  const label = (p: { x: number; y: number } | null | undefined) => (p ? scoreAt(p.x, p.y).label : 'no guess');
  return (
    <div className="panel seen">
      <h3>What the cameras saw (last dart): scored {seen.x !== undefined ? label({ x: seen.x, y: seen.y! }) : 'nothing'}</h3>
      <p className="muted">The red dot is where each camera thinks the point of the dart goes into the board; the blue lines are the board as that camera was calibrated, with the 20 shaded yellow. If the red dot is on the flight or a shadow, tip finding is wrong; if the blue lines don't sit on the wires or the yellow isn't on your 20, calibration is wrong.</p>
      <div className="seen-grid">
        {seen.cams.map((c) => (
          <figure key={c.slot}>
            <div className="bp-pic">
              <img src={c.src} alt={`Camera ${c.slot + 1}`} />
              <svg viewBox={`0 0 ${c.w} ${c.h}`} preserveAspectRatio="none">
                {c.paths.twenty && <path d={c.paths.twenty} fill="#ffd166" opacity={0.3} />}
                {c.paths.lines.map((d, k) => <path key={k} d={d} fill="none" stroke="#00d0ff" strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={0.7} />)}
                {c.u !== null && c.v !== null && <circle cx={c.u} cy={c.v} r={5} fill="none" stroke="#ff2d2d" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
              </svg>
            </div>
            <figcaption><span style={{ color: CAM_COLOURS[c.slot] }}>●</span> Cam {c.slot + 1}: {c.u === null ? "didn't see it" : `thinks ${label(c.each)}`}</figcaption>
          </figure>
        ))}
        <figure>
          <DartBoard size={260} markers={[
            ...seen.cams.flatMap((c) => (c.each ? [{ ...c.each, colour: CAM_COLOURS[c.slot] }] : [])),
            ...(seen.x !== undefined ? [{ x: seen.x, y: seen.y!, colour: '#ffffff', label: 'scored' }] : []),
          ]} />
          <figcaption>Each camera's own guess (coloured) and the score used (white)</figcaption>
        </figure>
      </div>
      <button className="secondary" onClick={() => void navigator.clipboard.writeText(JSON.stringify({ scored: seen.x !== undefined ? { x: seen.x, y: seen.y, spread: seen.spread } : null, cams: seen.cams.map((c) => ({ cam: c.slot + 1, u: c.u, v: c.v, each: c.each, w: c.w, h: c.h })) }))}>Copy dart report</button>
    </div>
  );
}

/** Board-point calibration: click the bull and wire crossings in each camera's picture. */
function BoardPointsCal({ slots, feeds, saved, onSave }: {
  slots: number[]; feeds: (CamFeed | null)[]; saved: (SavedCam | null)[];
  onSave: (slot: number, params: CamParams, rms: number, clicks: Click[], width: number, turn: number) => void;
}) {
  const [cam, setCam] = useState(slots[0] ?? 0);
  const [pic, setPic] = useState<{ src: string; w: number; h: number } | null>(null);
  const [pts, setPts] = useState<Click[]>(() => BOARD_POINTS.map(() => null));
  const [turn, setTurn] = useState(0);
  const [cur, setCur] = useState(0);
  const [hover, setHover] = useState<{ fx: number; fy: number; bw: number; bh: number } | null>(null);
  const [msg, setMsg] = useState('');
  // Automatic: the board found from its red and green rings; twenty is which measured segment is the 20 (null: ask for a tap).
  const [manual, setManual] = useState(false);
  const [auto, setAuto] = useState<{ cal: AutoCal; twenty: number | null } | null>(null);
  const [autoErr, setAutoErr] = useState('');
  const findBoard = () => {
    setAutoErr(''); setMsg('');
    const d = stillData(feeds[cam]); if (!d) { setAuto(null); setAutoErr(`Camera ${cam + 1} isn't running. Check the Cameras tab.`); return; }
    setPic(d.pic);
    try {
      const cal = autoCalibrate({ w: d.img.width, h: d.img.height, data: d.img.data }), s = saved[cam];
      setAuto({ cal, twenty: twentyFromOld(cal, s?.params && s.width ? scaleParams(s.params, s.width, d.pic.w) : undefined) });
    } catch (e) { setAuto(null); setAutoErr((e as Error).message); }
  };
  const autoFit = useMemo(() => {
    if (!auto || auto.twenty === null || !pic) return null;
    try { return orient(auto.cal, auto.twenty, pic.w, pic.h); } catch { return null; }
  }, [auto, pic]);
  const autoOverlay = useMemo(() => (autoFit ? boardPaths(autoFit.params) : auto ? { lines: boardPaths(auto.cal.params).lines, twenty: '' } : { lines: [], twenty: '' }), [auto, autoFit]);
  const tap = (ev: React.MouseEvent<HTMLDivElement>) => {
    if (!pic || !auto) return;
    const r = ev.currentTarget.getBoundingClientRect();
    const s = twentyFromTap(auto.cal, ((ev.clientX - r.left) / r.width) * pic.w, ((ev.clientY - r.top) / r.height) * pic.h);
    if (s === null) { setAutoErr('That spot isn\'t on a black segment. Tap the middle of your 20: the black segment under the number 20.'); return; }
    setAutoErr(''); setAuto({ ...auto, twenty: s });
  };

  // Switching camera: take a fresh picture and bring back the points clicked for it last time.
  useEffect(() => {
    setMsg(''); setAuto(null); setAutoErr('');
    if (!manual) { findBoard(); return; }
    const p = still(feeds[cam]); setPic(p);
    const s = saved[cam];
    const old = s?.clicks && s.clicks.length === BOARD_POINTS.length && p ? s.clicks.map((c) => (c && s.width ? { u: (c.u * p.w) / s.width, v: (c.v * p.w) / s.width } : null)) : null;
    setPts(old ?? BOARD_POINTS.map(() => null)); setTurn(old ? s?.turn ?? 0 : 0);
    setCur(old ? Math.max(0, old.findIndex((c) => !c)) : 0);
  }, [cam, feeds, manual]); // eslint-disable-line react-hooks/exhaustive-deps

  const placed = BOARD_POINTS.flatMap((b, i) => (pts[i] ? [{ ...turned(b, turn), u: pts[i]!.u, v: pts[i]!.v, i }] : []));
  const fit = useMemo(() => {
    if (!pic || placed.length < 5) return null;
    try { return calibrateFromBoard(placed, pic.w, pic.h); } catch (e) { return { error: (e as Error).message }; }
  }, [pts, pic, turn]); // eslint-disable-line react-hooks/exhaustive-deps
  const good = fit && !('error' in fit) ? fit : null;
  const errOf = (i: number) => { const k = placed.findIndex((p) => p.i === i); return good && k >= 0 ? good.err[k] : null; };

  // The board drawn through the fitted camera, to check it lines up with the picture.
  const overlay = useMemo(() => (good ? boardPaths(good.params) : { lines: [], twenty: '' }), [good]);

  const click = (ev: React.MouseEvent<HTMLDivElement>) => {
    if (!pic) return;
    const r = ev.currentTarget.getBoundingClientRect();
    const u = ((ev.clientX - r.left) / r.width) * pic.w, v = ((ev.clientY - r.top) / r.height) * pic.h;
    const next = pts.map((p, i) => (i === cur ? { u, v } : p));
    setPts(next); setMsg('');
    const after = next.findIndex((p, i) => !p && i > cur), first = next.findIndex((p) => !p);
    setCur(after >= 0 ? after : first >= 0 ? first : cur);
  };
  const move = (ev: React.MouseEvent<HTMLDivElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    setHover({ fx: (ev.clientX - r.left) / r.width, fy: (ev.clientY - r.top) / r.height, bw: r.width, bh: r.height });
  };

  if (slots.length < 1) return <div className="panel"><p className="warn">Choose your cameras on the Cameras tab first.</p></div>;
  const camTabs = (
    <nav className="subtabs">
      {slots.map((sl) => <button key={sl} className={cam === sl ? 'on' : ''} onClick={() => setCam(sl)}>Camera {sl + 1}{saved[sl]?.params?.hv ? ' ✓' : ''}</button>)}
    </nav>
  );
  if (!manual) {
    const allDone = slots.every((sl) => saved[sl]?.params?.hv);
    return (
      <div className="panel">
        <p>Take all the darts out of the board and turn the LED ring on. The app finds the board from its red and green rings by itself. The first time, you tap your 20 once for each camera so it knows which way up the board is.</p>
        {camTabs}
        <div className="adjust">
          <button onClick={findBoard}>Find the board again</button>
          <button className="secondary" onClick={() => setManual(true)}>Click the points myself instead</button>
        </div>
        <h2 className="bp-ask">
          {!auto ? (autoErr ? 'Board not found' : 'Looking for the board…')
            : auto.twenty === null ? 'Tap your 20 segment in the picture'
              : 'Check the blue lines sit on the wires and the yellow covers your 20'}
        </h2>
        {pic ? (
          <div className="bp-pic" onClick={tap}>
            <img src={pic.src} alt={`Camera ${cam + 1}`} draggable={false} />
            <svg viewBox={`0 0 ${pic.w} ${pic.h}`} preserveAspectRatio="none">
              {autoOverlay.twenty && <path d={autoOverlay.twenty} fill="#ffd166" opacity={0.35} />}
              {autoOverlay.lines.map((d, k) => <path key={k} d={d} fill="none" stroke="#00d0ff" strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={0.85} />)}
            </svg>
          </div>
        ) : <div className="cam-empty">Camera {cam + 1} isn't running. Check the Cameras tab.</div>}
        {autoErr && <p className="warn">{autoErr}</p>}
        {auto && auto.twenty !== null && <p className="muted">If the yellow isn't on your 20, tap your 20 in the picture.</p>}
        {autoFit && <p>Found {autoFit.pts.length} points on the wires and rings. Fit: <strong>{autoFit.rmsPx.toFixed(1)} px</strong> {autoFit.rmsPx <= 1.5 ? '(very good)' : autoFit.rmsPx <= 3 ? '(OK)' : '(poor: check the lines, or click the points yourself)'}</p>}
        <button disabled={!autoFit} onClick={() => {
          if (!autoFit || !pic) return;
          onSave(cam, autoFit.params, autoFit.rmsPx, BOARD_POINTS.map(() => null), pic.w, 0);
          setMsg(`Camera ${cam + 1} saved.`);
          const n = slots.find((sl) => sl !== cam && !saved[sl]?.params?.hv); if (n !== undefined) setCam(n);
        }}>Save camera {cam + 1}</button>
        {msg && <span className="muted"> {msg}</span>}
        {allDone && <p>All cameras are calibrated. Go to <strong>Play</strong> and throw a few darts to check the scores.</p>}
      </div>
    );
  }
  const point = BOARD_POINTS[cur];
  const Z = 4, L = 140; // loupe zoom and size
  return (
    <div className="panel">
      <p>For each camera, click the points on the board in its picture. Take your time: each click should be within a pixel or two, so use the magnifier. A point the camera can't see can be left out, but click at least 6 (all {BOARD_POINTS.length} is best). The blue lines show where the app now thinks the board is: they should sit right on the wires, and the <strong>yellow shading must cover your 20</strong>. If the lines fit but the yellow is on 5 or 1, the points were clicked one wire round: use the Move the yellow buttons until it's on your 20, then Save.</p>
      <nav className="subtabs">
        {slots.map((sl) => <button key={sl} className={cam === sl ? 'on' : ''} onClick={() => setCam(sl)}>Camera {sl + 1}{saved[sl]?.params?.hv ? ' ✓' : ''}</button>)}
        <button className="secondary" onClick={() => setPic(still(feeds[cam]))}>Take a new picture</button>
        <button className="secondary" onClick={() => setManual(false)}>Find the board automatically</button>
      </nav>
      <div className="bp">
        <div>
          <h2 className="bp-ask">Click {point.hint} <span className="muted">({cur + 1} of {BOARD_POINTS.length})</span></h2>
          {pic ? (
            <div className="bp-pic" onClick={click} onMouseMove={move} onMouseLeave={() => setHover(null)}>
              <img src={pic.src} alt={`Camera ${cam + 1}`} draggable={false} />
              <svg viewBox={`0 0 ${pic.w} ${pic.h}`} preserveAspectRatio="none">
                {overlay.twenty && <path d={overlay.twenty} fill="#ffd166" opacity={0.3} />}
                {overlay.lines.map((d, k) => <path key={k} d={d} fill="none" stroke="#00d0ff" strokeWidth={1} vectorEffect="non-scaling-stroke" opacity={0.85} />)}
                {good && !pts[cur] && (() => { const tp = turned(point, turn), q = projectUV(good.params, tp.x, tp.y); return q ? <circle cx={q[0]} cy={q[1]} r={6} fill="none" stroke="#ffd166" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" /> : null; })()}
                {pts.map((p, i) => p && (
                  <g key={i}>
                    <circle cx={p.u} cy={p.v} r={3} fill={i === cur ? '#ffd166' : (errOf(i) ?? 0) > 3 ? '#ff4d4d' : '#1fd65f'} stroke="#000" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                  </g>
                ))}
              </svg>
              {hover && (
                <div className="bp-loupe" style={{
                  left: Math.min(hover.bw - L, Math.max(0, hover.fx * hover.bw + 20)), top: Math.max(0, hover.fy * hover.bh - L - 20), width: L, height: L,
                  backgroundImage: `url(${pic.src})`, backgroundSize: `${hover.bw * Z}px ${hover.bh * Z}px`,
                  backgroundPosition: `${L / 2 - hover.fx * hover.bw * Z}px ${L / 2 - hover.fy * hover.bh * Z}px`,
                }} />
              )}
            </div>
          ) : <div className="cam-empty">Camera {cam + 1} isn't running. Check the Cameras tab.</div>}
          <div className="adjust">
            <button className="secondary" onClick={() => { setPts((p) => p.map((x, i) => (i === cur ? null : x))); }}>Clear this point</button>
            <button className="secondary" onClick={() => { setCur((cur + 1) % BOARD_POINTS.length); }}>Skip (can't see it)</button>
            <button className="secondary" onClick={() => { setPts(BOARD_POINTS.map(() => null)); setCur(0); }}>Start this camera again</button>
          </div>
          {fit && 'error' in fit && <p className="warn">{fit.error}</p>}
          {good && (
            <div className="adjust">
              <span>Is the yellow on your 20?</span>
              <button className="secondary" onClick={() => setTurn((t) => t + 0.5)}>Move the yellow ⟲</button>
              <button className="secondary" onClick={() => setTurn((t) => t - 0.5)}>Move the yellow ⟳</button>
              {turn !== 0 && <span className="muted">moved {Math.abs(turn)} segment{Math.abs(turn) === 1 ? '' : 's'}</span>}
              <span className="muted">Each press moves it half a segment: stop when it covers the whole 20 segment and nothing else.</span>
            </div>
          )}
          {good && <p>Fit: <strong>{good.rmsPx.toFixed(1)} px</strong> {good.rmsPx <= 1.5 ? '(very good)' : good.rmsPx <= 3 ? '(OK; check any red points)' : '(a point is probably in the wrong place: check the red ones)'}{good.params.dk ? `, lens bend ${good.params.dk.toFixed(2)}` : ''}</p>}
          <button disabled={!good || placed.length < 6} onClick={() => { if (good && pic) { onSave(cam, good.params, good.rmsPx, pts, pic.w, turn); setMsg(`Camera ${cam + 1} saved.`); const n = slots.find((sl) => sl !== cam && !saved[sl]?.params?.hv); if (n !== undefined) setCam(n); } }}>Save camera {cam + 1}</button>
          {msg && <span className="muted"> {msg}</span>}
          {slots.every((sl) => saved[sl]?.params?.hv) && <p>All cameras are calibrated. Go to <strong>Play</strong> and throw a few darts to check the scores.</p>}
        </div>
        <div>
          <DartBoard size={260} markers={[{ x: point.x, y: point.y, colour: '#ffd166' }]} />
          <table className="steps bp-list"><tbody>
            {BOARD_POINTS.map((b, i) => (
              <tr key={b.label} className={i === cur ? 'on' : ''} onClick={() => setCur(i)}>
                <td>{b.label}</td>
                <td>{pts[i] ? '✓' : ''}</td>
                <td className={(errOf(i) ?? 0) > 3 ? 'warn-text' : 'muted'}>{errOf(i) !== null ? `${errOf(i)!.toFixed(1)} px` : ''}</td>
              </tr>
            ))}
          </tbody></table>
          <p className="muted">Click a row to redo that point.</p>
        </div>
      </div>
    </div>
  );
}

// ---------------- Calibrate with darts ----------------
function DartCalibration({ handler, engine, slots, feeds, saved, onSolved }: {
  handler: React.RefObject<(e: EngineEvent) => void>; engine: React.RefObject<DartEngine | null>; slots: number[];
  feeds: (CamFeed | null)[]; saved: (SavedCam | null)[]; onSolved: (p: ({ params: CamParams; rms: number } | null)[]) => void;
}) {
  const [step, setStep] = useState(0);
  const [waitPull, setWaitPull] = useState(false);
  const [tips, setTips] = useState<((number | null)[] | null)[]>(() => CAL_MARKS.map(() => null));
  const [result, setResult] = useState('');
  const [redo, setRedo] = useState<number | null>(null);
  const [perPoint, setPerPoint] = useState<(number | null)[]>([]);
  const [rows, setRows] = useState<((number | null)[] | null)[]>(() => CAL_MARKS.map(() => null));
  const [shots, setShots] = useState<((Shot | null)[] | null)[]>(() => CAL_MARKS.map(() => null));
  const [open, setOpen] = useState<number | null>(null);
  const done = step >= CAL_MARKS.length;

  useEffect(() => {
    handler.current = (e) => {
      // Every time things go still the dart is measured again, so the last view (hand gone) wins.
      if (e.type === 'dart' && !done) {
        setTips((t) => t.map((x, i) => (i === step ? e.tips : x)));
        setRows((t) => t.map((x, i) => (i === step ? e.rows ?? null : x)));
        setShots((sh) => sh.map((x, i) => (i === step ? slots.map((slot, k) => snap(feeds[slot], saved[slot]?.setup, e.tips[k], e.rows?.[k] ?? null)) : x)));
        setWaitPull(true);
      }
      if (e.type === 'takeout' && waitPull) { setWaitPull(false); setStep((s) => (redo !== null ? CAL_MARKS.length : s + 1)); setRedo(null); if (redo !== null) setResult(''); }
    };
    return () => { handler.current = () => {}; };
  }, [handler, step, waitPull, done, redo, slots, feeds, saved]);

  /** Move a camera's tip mark by hand (click on its picture), then solve again. */
  const fixTip = (i: number, k: number, ev: React.MouseEvent<HTMLImageElement>) => {
    const f = feeds[slots[k]]; if (!f) return;
    const r = ev.currentTarget.getBoundingClientRect();
    const u = ((ev.clientX - r.left) / r.width) * f.width, fy = (ev.clientY - r.top) / r.height;
    const shot = shots[i]?.[k];
    setTips((t) => t.map((x, j) => (j === i ? slots.map((_, q) => (q === k ? u : x?.[q] ?? null)) : x)));
    if (shot) {
      const v = (shot.top + fy * (shot.bottom - shot.top)) * f.height;
      setRows((t) => t.map((x, j) => (j === i ? slots.map((_, q) => (q === k ? v : x?.[q] ?? null)) : x)));
      setShots((sh) => sh.map((x, j) => (j === i && x ? x.map((img, q) => (q === k && img ? { ...img, vy: fy } : img)) : x)));
    }
    setResult('');
  };

  const solve = () => {
    const out: ({ params: CamParams; rms: number } | null)[] = [null, null, null];
    const msgs: string[] = [];
    slots.forEach((slot, k) => {
      const pts = CAL_MARKS.flatMap((m, i) => { const u = tips[i]?.[k]; if (u === null || u === undefined) return []; const p = positionOf(m.segment, m.ring); return [{ ...p, u, v: rows[i]?.[k] ?? undefined }]; });
      try {
        const r = calibrateCamera(pts, feeds[slot]!.width, feeds[slot]!.height); out[slot] = { params: r.params, rms: r.rmsPx };
        const labels = CAL_MARKS.filter((_, i) => tips[i]?.[k] !== null && tips[i]?.[k] !== undefined);
        msgs.push(`Camera ${slot + 1}: ${pts.length} darts, fit ${r.rmsPx.toFixed(1)} px${r.dropped.length ? `, ignored ${r.dropped.map((d) => labels[d]?.label).join(', ')} (didn't fit; redo it)` : ''}`);
      }
      catch (err) { msgs.push(`Camera ${slot + 1}: ${(err as Error).message}`); }
    });
    // Check: where would each calibration dart have been scored?
    let right = 0, total = 0, errSum = 0;
    const errs: (number | null)[] = CAL_MARKS.map(() => null);
    CAL_MARKS.forEach((m, i) => {
      const rays = slots.flatMap((slot, k) => { const u = tips[i]?.[k]; return u !== null && u !== undefined && out[slot] ? [rayAt(out[slot]!.params, u, rows[i]?.[k])] : []; });
      const p = intersect(rays); if (!p) return;
      total++; const want = positionOf(m.segment, m.ring); const err = Math.hypot(p.x - want.x, p.y - want.y); errSum += err; errs[i] = err;
      if (scoreAt(p.x, p.y).label === m.label) right++;
    });
    setPerPoint(errs);
    msgs.push(total ? `Check: ${right} of ${total} calibration darts score correctly, average error ${(errSum / total).toFixed(1)} mm.` : 'Not enough cameras saw the darts.');
    setResult(msgs.join('\n'));
    onSolved(out);
  };
  useEffect(() => { if (done && !result) solve(); }); // eslint-disable-line react-hooks/exhaustive-deps

  const mark = CAL_MARKS[Math.min(step, CAL_MARKS.length - 1)];
  const already = saved.some((s) => s?.params);
  return (
    <div className="panel cal">
      <div>
        {slots.length < 2 ? <p className="warn">Set up at least two cameras on the Cameras tab first.</p> : !done ? (
          <>
            <h2>{redo !== null ? 'Redo' : `Dart ${step + 1} of ${CAL_MARKS.length}`}: <span className="target">{mark.label}</span></h2>
            <p>{waitPull ? 'Got it. Make sure your hand is out of view for a second, then pull the dart out and step back.' : `Push a dart into the middle of ${mark.label} (shown on the board), then step away so the cameras can see it.`}</p>
            <div className="adjust">
              <button className="secondary" onClick={() => { setWaitPull(false); engine.current?.resetReference(); }}>Redo this dart</button>
              <button className="secondary" onClick={() => { setWaitPull(false); setStep((s) => (redo !== null ? CAL_MARKS.length : s + 1)); if (redo !== null) { setRedo(null); setResult(''); } if (!waitPull) engine.current?.resetReference(); }}>{waitPull ? "It's out: next" : 'Skip'}</button>
              <button className="secondary" onClick={() => { setStep(0); setTips(CAL_MARKS.map(() => null)); setRows(CAL_MARKS.map(() => null)); setShots(CAL_MARKS.map(() => null)); setResult(''); setWaitPull(false); engine.current?.resetReference(); }}>Start over</button>
            </div>
            <p className="muted">Seen by: {tips[step] ? tips[step]!.map((u, k) => `Cam ${slots[k] + 1} ${u === null ? '✗' : '✓'}`).join(', ') : 'waiting…'}</p>
            {already && <p className="muted">These cameras are already calibrated. Only redo this if you moved a camera or the board.</p>}
          </>
        ) : (
          <>
            <h2>Calibration done</h2>
            <pre className="cal-result">{result}</pre>
            <button className="secondary" onClick={() => {
              const report = { result, widths: slots.map((sl) => feeds[sl]?.width), marks: CAL_MARKS.map((m, i) => ({ target: m.label, u: tips[i], v: rows[i] })), cams: slots.map((sl) => saved[sl]?.setup) };
              void navigator.clipboard.writeText(JSON.stringify(report));
            }}>Copy calibration report</button>
            <table className="steps"><tbody>
              {CAL_MARKS.map((m, i) => (
                <tr key={m.label}>
                  <td>{m.label}</td>
                  <td className={perPoint[i] !== null && perPoint[i]! > 6 ? 'warn-text' : ''}>{perPoint[i] === null || perPoint[i] === undefined ? 'not seen' : `${perPoint[i]!.toFixed(1)} mm off`}</td>
                  <td>{shots[i] && <button className="secondary" onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'Hide' : 'Show'}</button>}</td>
                  <td><button className="secondary" onClick={() => { setRedo(i); setStep(i); setWaitPull(false); engine.current?.resetReference(); }}>Redo</button></td>
                </tr>
              )).flatMap((row, i) => (open === i && shots[i] ? [row, (
                <tr key={`${i}-shots`}><td colSpan={4}><div className="cal-shots">
                  {shots[i]!.map((img, k) => (
                    <figure key={k}>
                      {img ? (
                        <div className="shot">
                          <img src={img.src} alt={`Camera ${slots[k] + 1}`} onClick={(ev) => fixTip(i, k, ev)} />
                          {tips[i]?.[k] != null && feeds[slots[k]] && <span className="tip-mark" style={{ left: `${(tips[i]![k]! / feeds[slots[k]]!.width) * 100}%`, ['--vy' as string]: `${img.vy * 100}%` }} />}
                        </div>
                      ) : <div className="muted">not seen</div>}
                      <figcaption>Cam {slots[k] + 1}{tips[i]?.[k] != null ? `: ${tips[i]![k]!.toFixed(0)} px` : ''}</figcaption>
                    </figure>
                  ))}
                </div></td></tr>
              )] : [row]))}
            </tbody></table>
            <p className="muted">Anything more than about 6 mm off is worth a look: tap Show to see what each camera saw. The red line should sit exactly where the dart goes into the board. If it doesn't, click exactly where the steel point goes into the board (the end of the dart nearest the board, not the flight) to move it, or Redo the dart.</p>
            <button onClick={() => { setStep(0); setTips(CAL_MARKS.map(() => null)); setRows(CAL_MARKS.map(() => null)); setShots(CAL_MARKS.map(() => null)); setResult(''); engine.current?.resetReference(); }}>Calibrate again</button>
          </>
        )}
      </div>
      <DartBoard size={360} highlight={done ? undefined : mark.label} markers={CAL_MARKS.slice(0, step).map((m) => ({ ...positionOf(m.segment, m.ring), colour: tips[CAL_MARKS.indexOf(m)] ? '#1fa64a' : '#888' }))} />
    </div>
  );
}

// ---------------- Play ----------------
interface ShownDart extends Marker { hit: Hit }

function PlayTab({ handler, auto, engine, slots }: { handler: React.RefObject<(e: EngineEvent) => void>; auto: boolean; engine: React.RefObject<DartEngine | null>; slots: number[] }) {
  const [seen, setSeen] = useState<SeenDart | null>(null);
  const [kind, setKind] = useState<GameKind>(() => (localStorage.getItem('darts.game') as GameKind) ?? 'x01-501');
  const [names, setNames] = useState(() => localStorage.getItem('darts.players') ?? 'Russell');
  const [game, setGame] = useState<GameState | null>(null);
  const [history, setHistory] = useState<GameState[]>([]);
  const [shown, setShown] = useState<ShownDart[]>([]);
  const [caller, setCaller] = useState(() => localStorage.getItem('darts.caller') !== '0');
  const [show, setShow] = useState(() => localStorage.getItem('darts.show') !== '0');
  useEffect(() => { localStorage.setItem('darts.show', show ? '1' : '0'); }, [show]);
  const [note, setNote] = useState('');
  const [fanfare, setFanfare] = useState<Fanfare>(null);
  const [diag, setDiag] = useState('');
  useEffect(() => { if (!fanfare) return; const t = setTimeout(() => setFanfare(null), 2800); return () => clearTimeout(t); }, [fanfare]);

  useEffect(() => { localStorage.setItem('darts.game', kind); localStorage.setItem('darts.players', names); localStorage.setItem('darts.caller', caller ? '1' : '0'); }, [kind, names, caller]);

  const start = () => {
    const players = names.split(',').map((n) => n.trim()).filter(Boolean).map((name) => ({ name }));
    if (!players.length) return;
    const g: GameState = kind === 'cricket' ? newCricket(players) : kind === 'atc' ? newAtc(players)
      : newX01(players, { start: kind === 'x01-301' ? 301 : 501, doubleOut: kind !== 'x01-501-straight', doubleIn: false });
    setGame(g); setHistory([]); setShown([]); setNote('');
    engine.current?.resetReference();
    say(`Ladies and gentlemen, it's showtime! ${players[0].name} to throw first. Game on!`);
  };

  const apply = (hit: Hit, x: number, y: number) => {
    setGame((g) => {
      if (!g || g.winner !== undefined || g.darts.length >= 3) return g;
      const before = g, next = throwDart(g, hit);
      setHistory((h) => [...h, before]);
      setShown((s) => [...s, { x, y, hit, label: hit.label }]);
      const turnEnded = next.darts.length === 0 && next.turns.length > before.turns.length;
      if (next.winner !== undefined) {
        const total = next.darts.length ? next.darts.reduce((a, d) => a + d.score, 0) : next.turns[next.turns.length - 1]?.darts.reduce((a, d) => a + d.score, 0) ?? 0;
        setFanfare(fanfareFor(total, false, true, next.players[next.winner].name));
        say(`Game shot, and the leg! Well thrown, ${next.players[next.winner].name}!`);
      } else if (turnEnded) {
        const t = next.turns[next.turns.length - 1];
        const total = t.darts.reduce((a, d) => a + d.score, 0);
        setFanfare(fanfareFor(total, !!t.bust, false, ''));
        say(callTurn(total, !!t.bust), { rate: total === 180 ? 0.8 : 0.92 });
        const nx = next.players[next.current].name;
        if (next.kind === 'x01') {
          const rem = next.remaining[next.current];
          const co = next.opts.doubleOut && rem <= 170 ? checkout(rem) : null;
          say(co ? `${nx}, you require ${rem}.` : `${nx}, game on.`, { queue: true });
        }
        setNote('Pull your darts out, then the next player throws.');
      }
      return next;
    });
  };

  useEffect(() => {
    handler.current = (e) => {
      if (e.type === 'dart') setSeen(snapSeen(engine.current, slots, e));
      if (e.type === 'dart' && e.x !== undefined && e.y !== undefined) {
        apply(scoreAt(e.x, e.y), e.x, e.y);
        setDiag(`Last dart: seen by ${e.tips.filter((t) => t !== null).length} cameras, which agree within ${Math.round(e.spread ?? 0)} mm`);
      }
      if (e.type === 'dart' && e.x === undefined) setDiag(`A dart was seen by only ${e.tips.filter((t) => t !== null).length} camera, so it couldn't be placed. Tap the board to add it.`);
      if (e.type === 'takeout') {
        setShown([]); setNote('');
        setGame((g) => (g && g.darts.length > 0 && g.winner === undefined ? endTurn(g) : g));
      }
    };
    return () => { handler.current = () => {}; };
  });

  const undo = () => {
    setHistory((h) => { if (!h.length) return h; setGame(h[h.length - 1]); setShown((s) => s.slice(0, -1)); return h.slice(0, -1); });
  };
  const nextPlayer = () => { setGame((g) => (g && g.winner === undefined ? endTurn(g) : g)); setShown([]); setNote(''); engine.current?.resetReference(); };

  if (!game) return (
    <div className="panel">
      <div className="adjust">
        <label>Game <select value={kind} onChange={(e) => setKind(e.target.value as GameKind)}>{(Object.keys(GAME_NAMES) as GameKind[]).map((k) => <option key={k} value={k}>{GAME_NAMES[k]}</option>)}</select></label>
        <div className="players-edit">
          <span>Players</span>
          {names.split(',').map((n, i, all) => (
            <span key={i} className="player-input">
              <input value={n.trim()} placeholder={`Player ${i + 1}`} onChange={(e) => setNames(all.map((x, k) => (k === i ? e.target.value.replace(/,/g, ' ') : x.trim())).join(','))} />
              {all.length > 1 && <button className="secondary" title="Remove" onClick={() => setNames(all.filter((_, k) => k !== i).join(','))}>✕</button>}
            </span>
          ))}
          <button className="secondary" onClick={() => setNames(`${names},`)}>+ Add player</button>
        </div>
        <label><input type="checkbox" checked={caller} onChange={(e) => setCaller(e.target.checked)} /> Announcer voice</label>
        <label><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Game-show look</label>
        <button className="go" onClick={start}>Start game</button>
      </div>
      <p className="muted">{auto ? 'Cameras are calibrated: darts are scored automatically. You can also tap the board to enter or fix a dart.' : 'Cameras are not calibrated yet, so tap the board to score each dart. Set up the Cameras and Calibrate tabs for automatic scoring.'}</p>
    </div>
  );

  const cur = game.current;
  const live = game.kind === 'x01' ? x01Live(game) : null;
  const co = game.kind === 'x01' && game.opts.doubleOut && live && !live.bust && live.remaining <= 170 ? checkout(live.remaining, 3 - game.darts.length) : null;
  const turnTotal = game.darts.reduce((a, d) => a + d.score, 0);

  return (
    <div className={`darts-play ${show ? 'showtime' : ''}`}>
      {show && <div className="show-banner"><Mascot size={64} cheer={!!fanfare} /><div><div className="show-title">OCHE NIGHT</div><div className="show-sub">{game.kind === 'x01' ? `${game.opts.start} · ${game.opts.doubleOut ? 'double out' : 'straight out'}` : game.kind === 'cricket' ? 'Cricket' : 'Around the clock'}</div></div><div className="bulbs" /></div>}
      {fanfare && <div className={`fanfare ${fanfare.tone}`}><div className="fan-big">{fanfare.big}</div>{fanfare.small && <div className="fan-small">{fanfare.small}</div>}</div>}
      <div>
        <div className="scoreboard">
          {game.players.map((p, i) => (
            <div key={i} className={`player ${i === cur && game.winner === undefined ? 'active' : ''} ${game.winner === i ? 'won' : ''}`}>
              <div className="pname">{p.name}{game.winner === i && ' 🏆'}</div>
              {game.kind === 'x01' && <>
                <div className="premain">{i === cur && live ? live.remaining : game.remaining[i]}</div>
                <div className="muted">Avg {x01Average(game, i).toFixed(1)} · Last {(() => { const t = [...game.turns].reverse().find((t) => t.player === i); return t ? (t.bust ? 'bust' : t.darts.reduce((a, d) => a + d.score, 0)) : '–'; })()}</div>
              </>}
              {game.kind === 'cricket' && <>
                <div className="premain">{game.points[i]}</div>
                <div className="cricket-marks">{CRICKET_TARGETS.map((t, k) => <span key={t}><b>{t === 25 ? 'B' : t}</b>{['', '/', 'X', 'Ⓧ'][Math.min(3, game.marks[i][k])]}</span>)}</div>
              </>}
              {game.kind === 'atc' && <div className="premain">{game.target[i] > 25 ? 'Done' : game.target[i] === 25 ? 'Bull' : game.target[i]}</div>}
            </div>
          ))}
        </div>
        <div className="panel">
          <div className="turn">
            <span>{game.winner !== undefined ? `${game.players[game.winner].name} wins!` : `${game.players[cur].name} to throw`}</span>
            <span className="chips">{[0, 1, 2].map((k) => <span key={k} className="chip">{game.darts[k]?.label ?? '·'}</span>)} <b>{turnTotal || ''}</b></span>
          </div>
          {live?.bust && <p className="warn-text">Bust</p>}
          {co && <p className="checkout">Checkout: {co.join('  ')}</p>}
          {note && <p className="muted">{note}</p>}
          {diag && <p className="muted small">{diag}</p>}
          <div className="adjust">
            <button className="secondary" onClick={undo} disabled={!history.length}>Undo dart</button>
            <button className="secondary" onClick={() => apply(scoreAt(0, 999), 0, 200)}>Missed board</button>
            <button className="secondary" onClick={nextPlayer}>Next player</button>
            <button className="secondary" onClick={() => setGame(null)}>New game</button>
          </div>
          <p className="muted">{auto ? 'Auto-scoring is on. Tap the board to add a dart the cameras missed; use Undo to remove a wrong one.' : 'Tap the board where each dart landed.'}</p>
        </div>
      </div>
      <DartBoard size={460} markers={shown} onPick={(h, x, y) => apply(h, x, y)} />
      {seen && <div style={{ gridColumn: '1 / -1' }}><SeenView seen={seen} /></div>}
    </div>
  );
}
