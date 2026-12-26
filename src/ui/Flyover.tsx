import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import { styleFor, type MapLook } from './mapStyle';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { elevationAt, positionAt, type Route } from '../sim/route';
import { bearing, lerpAngle } from '../sim/bearing';
import { createRiderLayer } from './riderLayer';
import { createTreeLayer } from './treeLayer';
import { skyFor, sunFor, type TimeOfDay } from './sun';
import * as THREE from 'three';
import { PhotorealView } from './PhotorealView';
import { WorldView, type Weather } from './WorldView';

// Ultra graphics are only downloaded by devices that use them.
const UltraWorldView = lazy(() => import('./world/ultra/UltraWorldView'));

// The bundler moves files around, so tell MapLibre where its background worker ended up.
maplibregl.setWorkerUrl(workerUrl);

export type { MapLook } from './mapStyle';

export type CameraMode = 'chase' | 'overhead';

interface Live { distance: number; speedMs: number; at: number; cadence: number; mode: CameraMode; grade: number; others: Other[] }

/** Someone else on the same route (shown as a 3D rider or runner with a name tag). */
export interface Other { id: string; kind: 'bike' | 'run' | 'row'; distance: number; speedMs: number; label: string }

export type ViewStyle = MapLook | 'photoreal' | 'world';
export type Quality = 'ultra' | 'high' | 'balanced';
export interface ViewProps { route: Route; distance: number; gradePct: number; mode: CameraMode; cadence: number; speedMs: number; kind: 'bike' | 'run' | 'row'; others: Other[]; time: TimeOfDay; quality: Quality; onFail: (why: string) => void }

const VIEWS: { id: ViewStyle; label: string }[] = [
  { id: 'cartoon', label: 'Cartoon map' }, { id: 'satellite', label: 'Satellite map' },
  { id: 'photoreal', label: 'Photoreal 3D (Google)' }, { id: 'world', label: 'Game world' },
];
const WEATHER: { id: Weather; label: string }[] = [{ id: 'clear', label: 'Sunny' }, { id: 'cloudy', label: 'Cloudy' }, { id: 'rain', label: 'Rain' }, { id: 'fog', label: 'Fog' }];
const QUALITIES: { id: Quality; label: string }[] = [{ id: 'ultra', label: 'Ultra (graphics card)' }, { id: 'high', label: 'High detail' }, { id: 'balanced', label: 'Balanced (faster)' }];
const TIMES: { id: TimeOfDay; label: string }[] = [{ id: 'now', label: 'Real time' }, { id: 'morning', label: 'Morning' }, { id: 'midday', label: 'Midday' }, { id: 'evening', label: 'Golden hour' }, { id: 'night', label: 'Night' }];
const stored = <T extends string>(k: string, ok: readonly T[], d: T): T => { const v = localStorage.getItem(k) as T; return ok.includes(v) ? v : d; };

/** sun direction in model space (x east, y up, z south). */
export function sunVector(az: number, alt: number) {
  const a = (az * Math.PI) / 180, e = (Math.max(alt, 3) * Math.PI) / 180;
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

/** 3D view that follows the rider along a real-world route, in one of several styles. */
export function Flyover({ route, distance, gradePct, mode, cadence, speedMs, kind = 'bike', others = [] }: { route: Route; distance: number; gradePct: number; mode: CameraMode; cadence: number; speedMs: number; kind?: 'bike' | 'run' | 'row'; others?: Other[] }) {
  const [chosen, setView] = useState<ViewStyle>(() => stored('mapLook', ['cartoon', 'satellite', 'photoreal', 'world'] as const, 'cartoon'));
  const [time, setTime] = useState<TimeOfDay>(() => stored('viewTime', ['now', 'morning', 'midday', 'evening', 'night'] as const, 'midday'));
  const [quality, setQuality] = useState<Quality>(() => stored('gfx', ['ultra', 'high', 'balanced'] as const, 'high'));
  const [weather, setWeather] = useState<Weather>(() => stored('weather', ['clear', 'cloudy', 'rain', 'fog'] as const, 'clear'));
  const [notice, setNotice] = useState('');
  const [slow, setSlow] = useState(false);
  const [treeHint, setTreeHint] = useState(false);
  // Routes designed for the app are only drawn as the Game world.
  const designed = !!route.world, view: ViewStyle = designed ? 'world' : chosen;
  const grade = (q: Quality) => { localStorage.setItem('gfx', q); setQuality(q); setSlow(false); };
  const pick = (v: ViewStyle) => { localStorage.setItem('mapLook', v); setView(v); setNotice(''); setTreeHint(false); };
  const props: ViewProps = { route, distance, gradePct, mode, cadence, speedMs, kind, others, time, quality, onFail: (why) => { if (view === 'world' && quality === 'ultra') { grade('high'); setNotice(why); return; } if (designed) { setNotice(why); return; } const n: ViewStyle = view === 'cartoon' ? 'satellite' : 'cartoon'; localStorage.setItem('mapLook', n); setView(n); setNotice(why); } };
  return (
    <>
      {view === 'photoreal' ? <PhotorealView key="p" {...props} onTreeCover={() => setTreeHint(true)} /> : view === 'world' && quality === 'ultra' && positionAt(route, 0) ? <Suspense fallback={<div className="flyover world ultra" />}><UltraWorldView key="u" {...props} weather={weather} onSlow={() => setSlow(true)} /></Suspense> : view === 'world' ? <WorldView key="w" {...props} weather={weather} /> : <MapView key={view} look={view} {...props} />}
      {notice && <div className="map-notice" onClick={() => setNotice('')}>{notice}</div>}
      {slow && quality === 'ultra' && view === 'world' && (
        <div className="map-notice">
          Ultra graphics are running slowly on this device.{' '}
          <button className="secondary" onClick={() => grade('high')}>Switch to High detail</button>{' '}
          <button className="secondary" onClick={() => setSlow(false)}>✕</button>
        </div>
      )}
      {treeHint && view === 'photoreal' && (
        <div className="map-notice">
          Trees cover this path in Google's 3D, so the ground under them can't be shown.{' '}
          <button className="secondary" onClick={() => pick('world')}>Switch to Game world</button>{' '}
          <button className="secondary" onClick={() => setTreeHint(false)}>✕</button>
        </div>
      )}
      {route.world === 'thames' && <a className="map-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>}
      <div className="view-controls">
        <select value={view} disabled={designed} onChange={(e) => pick(e.target.value as ViewStyle)} title={designed ? 'This route is only drawn as the Game world' : 'View'}>{VIEWS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select>
        <select value={time} onChange={(e) => { localStorage.setItem('viewTime', e.target.value); setTime(e.target.value as TimeOfDay); }} title="Time of day">{TIMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
        {view === 'world' && <select value={weather} onChange={(e) => { localStorage.setItem('weather', e.target.value); setWeather(e.target.value as Weather); }} title="Weather">{WEATHER.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</select>}
        <select value={quality} onChange={(e) => grade(e.target.value as Quality)} title="Graphics quality">{QUALITIES.map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}</select>
      </div>
    </>
  );
}

function MapView({ look, route, distance, gradePct, mode, cadence, speedMs, kind, others, time, quality, onFail }: ViewProps & { look: MapLook }) {
  const el = useRef<HTMLDivElement>(null);
  const live = useRef<Live>({ distance, speedMs, at: 0, cadence, mode, grade: gradePct, others });

  // Latest values from the ride loop (4 times a second); the animation loop fills in between.
  useEffect(() => {
    live.current = { distance, speedMs, at: performance.now(), cadence, mode, grade: gradePct, others };
  }, [distance, speedMs, cadence, mode, gradePct, others]);

  useEffect(() => {
    if (!el.current) return;
    const coords = route.points.filter((p) => p.lat !== undefined).map((p) => [p.lon!, p.lat!]);
    const start = positionAt(route, 0)!;
    const sun = sunFor(time, start.lat, start.lon), sky = skyFor(sun, look === 'cartoon');
    const m = new maplibregl.Map({
      container: el.current, style: styleFor(look, sun), center: [start.lon, start.lat], zoom: 18, pitch: 75,
      maxPitch: 85, maxZoom: 22, attributionControl: { compact: true }, interactive: false,
      canvasContextAttributes: { antialias: quality !== 'balanced' }, pixelRatio: quality === 'ultra' ? Math.max(1.5, devicePixelRatio) : quality === 'high' ? Math.min(2, devicePixelRatio) : 1,
    });
    const sunDir = sunVector(sun.azimuthDeg, sun.altitudeDeg);
    const rider = createRiderLayer(kind);
    rider.setSun(sunDir, sky.sunColor, sky.sunIntensity, sky.ambient);
    const trees = createTreeLayer(quality === 'ultra' ? 15000 : quality === 'high' ? 6000 : 2000);
    trees.setSun(sunDir, sky.sunColor, sky.sunIntensity, sky.ambient);
    let treeTick = 0;
    let raf = 0, ready = false, shown = live.current.distance, heading: number | null = null, last = performance.now();

    m.on('load', () => {
      m.setTerrain({ source: 'terrain', exaggeration: 1 });
      m.addSource('route', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } });
      m.addLayer({
        id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': kind === 'row' ? '#2f7fd8' : '#ff8a2a', 'line-opacity': kind === 'row' ? 0.85 : 0.55, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, kind === 'row' ? 6 : 3, 18, kind === 'row' ? 22 : 10, 21, kind === 'row' ? 140 : 60] },
      }, 'buildings');
      m.addSource('rider', { type: 'geojson', data: { type: 'Point', coordinates: [start.lon, start.lat] } });
      m.addLayer({ id: 'rider-dot', type: 'circle', source: 'rider', maxzoom: 17, paint: { 'circle-radius': 7, 'circle-color': '#2b6fff', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      m.addLayer(trees);
      m.addLayer(rider);
      ready = true;
    });

    // If the street map tiles can't be loaded, the cartoon view would be plain green: switch to satellite.
    let osmErrors = 0;
    m.on('error', (e) => {
      const src = (e as unknown as { sourceId?: string }).sourceId;
      if (src === 'osm' && look === 'cartoon' && ++osmErrors >= 4) {
        osmErrors = -1e9;
        onFail("The street map couldn't be loaded, so this is the satellite view.");
      }
    });

    const groundAt = (lon: number, lat: number, d: number) => m.queryTerrainElevation([lon, lat]) ?? elevationAt(route, d);

    // Other athletes: a 3D model and a name tag each, eased along the route like the main rider.
    const extra = new Map<string, { layer: ReturnType<typeof createRiderLayer>; tag: maplibregl.Marker; shown: number; heading: number | null; phase: number }>();
    const drawOthers = (dt: number, now: number) => {
      const list = live.current.others;
      for (const [id, x] of extra) if (!list.some((o) => o.id === id)) { if (m.getLayer(`other-${id}`)) m.removeLayer(`other-${id}`); x.tag.remove(); extra.delete(id); }
      for (const o of list) {
        let x = extra.get(o.id);
        if (!x) {
          const tagEl = document.createElement('div'); tagEl.className = `map-tag ${o.kind}`; tagEl.textContent = o.label;
          const layer = createRiderLayer(o.kind, `other-${o.id}`); layer.setSun(sunDir, sky.sunColor, sky.sunIntensity, sky.ambient);
          x = { layer, tag: new maplibregl.Marker({ element: tagEl, anchor: 'bottom', offset: [0, -40] }).setLngLat([0, 0]).addTo(m), shown: o.distance, heading: null, phase: 0 };
          m.addLayer(x.layer);
          extra.set(o.id, x);
        }
        const target = Math.min(route.lengthM, o.distance + o.speedMs * Math.min(0.5, (now - live.current.at) / 1000));
        x.shown += (target - x.shown) * Math.min(1, dt * 6);
        const p = positionAt(route, x.shown), b = positionAt(route, Math.max(0, x.shown - 8)), a = positionAt(route, Math.min(route.lengthM, x.shown + 20));
        if (!p || !b || !a) continue;
        const want = bearing(b, a);
        x.heading = x.heading === null ? want : lerpAngle(x.heading, want, Math.min(1, dt * 2.5));
        const cad = o.speedMs < 0.3 ? 0 : o.kind === 'bike' ? 85 : o.kind === 'row' ? 24 : 70 + o.speedMs * 2;
        x.layer.update({ lng: p.lon, lat: p.lat, headingDeg: x.heading, cadence: cad, speedMs: o.speedMs, elevation: groundAt(p.lon, p.lat, x.shown), scale: live.current.mode === 'chase' ? 1 : 10 });
        x.tag.setLngLat([p.lon, p.lat]);
        (x.tag.getElement() as HTMLElement).textContent = o.label;
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!ready) return;
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const L = live.current;
      // Extrapolate from the last update at the current speed, then ease towards it (no jumps).
      const target = Math.min(route.lengthM, L.distance + L.speedMs * Math.min(0.5, (now - L.at) / 1000));
      shown += (target - shown) * Math.min(1, dt * 6);
      const here = positionAt(route, shown), back = positionAt(route, Math.max(0, shown - 8)), ahead = positionAt(route, Math.min(route.lengthM, shown + 20));
      if (!here || !back || !ahead) return;
      const want = bearing(back, ahead);
      heading = heading === null ? want : lerpAngle(heading, want, Math.min(1, dt * 2.5));
      const ground = groundAt(here.lon, here.lat, shown);

      drawOthers(dt, now);
      if (now - treeTick > 1500) { treeTick = now; trees.refresh(here.lon, here.lat); }
      rider.update({ lng: here.lon, lat: here.lat, headingDeg: heading, cadence: L.cadence, speedMs: L.speedMs, elevation: ground, scale: L.mode === 'chase' ? 1 : 10 });
      (m.getSource('rider') as GeoJSONSource | undefined)?.setData({ type: 'Point', coordinates: [here.lon, here.lat] });

      if (L.mode === 'chase') {
        // Third-person camera: a few metres behind and above the rider, looking down the road.
        const BACK = 11, UP = 4;
        const rad = (heading * Math.PI) / 180;
        const mPerDegLat = 111320, mPerDegLon = 111320 * Math.cos((here.lat * Math.PI) / 180);
        const camLat = here.lat - (Math.cos(rad) * BACK) / mPerDegLat;
        const camLon = here.lon - (Math.sin(rad) * BACK) / mPerDegLon;
        const camGround = Math.max(groundAt(camLon, camLat, Math.max(0, shown - BACK)), ground);
        const pitch = Math.max(68, Math.min(84, 79 - L.grade * 0.6));
        m.jumpTo(m.calculateCameraOptionsFromCameraLngLatAltRotation([camLon, camLat], camGround + UP, heading, pitch));
      } else {
        m.jumpTo({ center: [here.lon, here.lat], zoom: 16, pitch: 50, bearing: heading });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, kind, look, time, quality]);

  return <div ref={el} className="flyover" />;
}
