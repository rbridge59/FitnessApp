import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import { styleFor, type MapLook } from './mapStyle';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { elevationAt, positionAt, type Route } from '../sim/route';
import { bearing, lerpAngle } from '../sim/bearing';
import { createRiderLayer } from './riderLayer';

// The bundler moves files around, so tell MapLibre where its background worker ended up.
maplibregl.setWorkerUrl(workerUrl);

export type { MapLook } from './mapStyle';

export type CameraMode = 'chase' | 'overhead';

interface Live { distance: number; speedMs: number; at: number; cadence: number; mode: CameraMode; grade: number }

/** 3D view that follows the rider along a real-world route, animated at the display's frame rate. */
export function Flyover({ route, distance, gradePct, mode, cadence, speedMs, kind = 'bike' }: { route: Route; distance: number; gradePct: number; mode: CameraMode; cadence: number; speedMs: number; kind?: 'bike' | 'run' }) {
  const el = useRef<HTMLDivElement>(null);
  const [look, setLook] = useState<MapLook>(() => (localStorage.getItem('mapLook') === 'satellite' ? 'satellite' : 'cartoon'));
  const toggleLook = () => setLook((l) => { const n = l === 'cartoon' ? 'satellite' : 'cartoon'; localStorage.setItem('mapLook', n); return n; });
  const live = useRef<Live>({ distance, speedMs, at: 0, cadence, mode, grade: gradePct });

  // Latest values from the ride loop (4 times a second); the animation loop fills in between.
  useEffect(() => {
    live.current = { distance, speedMs, at: performance.now(), cadence, mode, grade: gradePct };
  }, [distance, speedMs, cadence, mode, gradePct]);

  useEffect(() => {
    if (!el.current) return;
    const coords = route.points.filter((p) => p.lat !== undefined).map((p) => [p.lon!, p.lat!]);
    const start = positionAt(route, 0)!;
    const m = new maplibregl.Map({
      container: el.current, style: styleFor(look), center: [start.lon, start.lat], zoom: 18, pitch: 75,
      maxPitch: 85, maxZoom: 22, attributionControl: { compact: true }, interactive: false,
    });
    const rider = createRiderLayer(kind);
    let raf = 0, ready = false, shown = live.current.distance, heading: number | null = null, last = performance.now();

    m.on('load', () => {
      m.setTerrain({ source: 'terrain', exaggeration: 1 });
      m.addSource('route', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } });
      m.addLayer({
        id: 'route-line', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#ff8a2a', 'line-opacity': 0.55, 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 3, 18, 10, 21, 60] },
      }, 'buildings');
      m.addSource('rider', { type: 'geojson', data: { type: 'Point', coordinates: [start.lon, start.lat] } });
      m.addLayer({ id: 'rider-dot', type: 'circle', source: 'rider', maxzoom: 17, paint: { 'circle-radius': 7, 'circle-color': '#2b6fff', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      m.addLayer(rider);
      ready = true;
    });

    const groundAt = (lon: number, lat: number, d: number) => m.queryTerrainElevation([lon, lat]) ?? elevationAt(route, d);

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
  }, [route, kind, look]);

  return (
    <>
      <div ref={el} className="flyover" />
      <button className="look-toggle secondary" onClick={toggleLook}>{look === 'cartoon' ? 'Satellite view' : 'Cartoon view'}</button>
    </>
  );
}
