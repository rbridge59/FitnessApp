import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { positionAt, type Route } from '../sim/route';
import { bearing, lerpAngle } from '../sim/bearing';
import { createRiderLayer } from './riderLayer';

// The bundler moves files around, so tell MapLibre where its background worker ended up.
maplibregl.setWorkerUrl(workerUrl);

// Keyless sources: Esri World Imagery for satellite photos and AWS open terrain tiles for elevation.
const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    satellite: {
      type: 'raster',
      tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    },
    terrain: {
      type: 'raster-dem',
      tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 15,
      encoding: 'terrarium',
      attribution: 'Terrain: Mapzen, AWS Open Data',
    },
  },
  layers: [{ id: 'satellite', type: 'raster', source: 'satellite' }],
  sky: { 'sky-color': '#7fb2e5', 'horizon-color': '#dbe8f5', 'fog-color': '#dbe8f5', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.7 },
};

export type CameraMode = 'chase' | 'overhead';

/** 3D satellite view that follows the rider along a GPX route. */
export function Flyover({ route, distance, gradePct, mode, cadence, speedMs }: { route: Route; distance: number; gradePct: number; mode: CameraMode; cadence: number; speedMs: number }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const heading = useRef<number | null>(null);
  const riderLayer = useRef<ReturnType<typeof createRiderLayer> | null>(null);

  // Create the map once per route.
  useEffect(() => {
    if (!el.current) return;
    const coords = route.points.filter((p) => p.lat !== undefined).map((p) => [p.lon!, p.lat!]);
    const start = positionAt(route, 0)!;
    const m = new maplibregl.Map({
      container: el.current, style: STYLE, center: [start.lon, start.lat], zoom: 16, pitch: 70,
      maxPitch: 85, attributionControl: { compact: true },
    });
    map.current = m;
    heading.current = null;
    m.on('load', () => {
      m.setTerrain({ source: 'terrain', exaggeration: 1.3 });
      m.addSource('route', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } });
      m.addLayer({ id: 'route-casing', type: 'line', source: 'route', paint: { 'line-color': '#000', 'line-width': 9, 'line-opacity': 0.35 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
      m.addLayer({ id: 'route-line', type: 'line', source: 'route', paint: { 'line-color': '#ff7a1a', 'line-width': 5 }, layout: { 'line-join': 'round', 'line-cap': 'round' } });
      m.addSource('rider', { type: 'geojson', data: { type: 'Point', coordinates: [start.lon, start.lat] } });
      // Flat marker for the overhead view; the 3D rider is drawn on top.
      m.addLayer({ id: 'rider-halo', type: 'circle', source: 'rider', paint: { 'circle-radius': 12, 'circle-color': '#2b6fff', 'circle-opacity': 0.25, 'circle-pitch-alignment': 'map' } });
      riderLayer.current = createRiderLayer();
      m.addLayer(riderLayer.current);
      ready.current = true;
    });
    return () => { ready.current = false; riderLayer.current = null; m.remove(); map.current = null; };
  }, [route]);

  // Move the rider and camera whenever distance changes (about 4 times a second).
  useEffect(() => {
    const m = map.current;
    if (!m || !ready.current) return;
    const here = positionAt(route, distance);
    const ahead = positionAt(route, Math.min(route.lengthM, distance + 40));
    if (!here || !ahead) return;
    (m.getSource('rider') as GeoJSONSource | undefined)?.setData({ type: 'Point', coordinates: [here.lon, here.lat] });

    const target = distance + 40 >= route.lengthM ? heading.current ?? 0 : bearing(here, ahead);
    heading.current = heading.current === null ? target : lerpAngle(heading.current, target, 0.15); // smooth out GPS wobble
    riderLayer.current?.update({ lng: here.lon, lat: here.lat, headingDeg: heading.current, cadence, speedMs });
    if (mode === 'chase') {
      // Look up the climb, down the descent.
      const pitch = Math.max(55, Math.min(80, 72 - gradePct * 1.5));
      m.easeTo({ center: [here.lon, here.lat], bearing: heading.current, pitch, zoom: 18.3, duration: 260, easing: (t: number) => t });
    } else {
      m.easeTo({ center: [here.lon, here.lat], bearing: 0, pitch: 45, zoom: 14.5, duration: 260, easing: (t: number) => t });
    }
  }, [route, distance, gradePct, mode, cadence, speedMs]);

  return <div ref={el} className="flyover" />;
}
