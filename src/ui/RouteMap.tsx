// A flat map of an outdoor session: the route coloured by a vital (heart rate, pace, height…),
// a marker for the point you're looking at, stage markers, and the selected stage highlighted.
// Also used live while recording (follows you as you move).
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, LngLatBoundsLike } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { styleFor, type MapLook } from './mapStyle';
import { heatColour } from '../outdoor/track';

maplibregl.setWorkerUrl(workerUrl);

export interface MapPoint { lat?: number; lon?: number }
interface Props {
  points: MapPoint[];
  /** Value to colour each point by (undefined = plain line). */
  values?: (number | undefined)[];
  /** Index of the point to mark (hovered on a chart). */
  marker?: number | null;
  /** Range [from, to] of indexes to highlight (a selected stage). */
  highlight?: [number, number] | null;
  /** Labelled markers (stage ends). */
  labels?: { i: number; text: string }[];
  /** Follow the latest point (live recording). */
  follow?: boolean;
  height?: number | string;
}

type Feat = { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: 'LineString'; coordinates: number[][] } | { type: 'Point'; coordinates: number[] } };
const valid = (p: MapPoint): p is { lat: number; lon: number } => p.lat !== undefined && p.lon !== undefined;

function segments(points: MapPoint[], values?: (number | undefined)[]) {
  const idx = points.map((p, i) => (valid(p) ? i : -1)).filter((i) => i >= 0);
  const nums = (values ?? []).filter((v): v is number => v !== undefined && isFinite(v)).sort((a, b) => a - b);
  // Colour range from the 5th to 95th percentile so a single spike doesn't wash out the rest.
  const lo = nums.length ? nums[Math.floor(nums.length * 0.05)] : 0, hi = nums.length ? nums[Math.floor(nums.length * 0.95)] : 1;
  const step = Math.max(1, Math.ceil(idx.length / 1500));
  const features: Feat[] = [];
  for (let k = 0; k < idx.length - 1; k += step) {
    const run = idx.slice(k, Math.min(idx.length, k + step + 1));
    const v = values?.[run[0]];
    features.push({ type: 'Feature', properties: { c: values && v !== undefined ? heatColour(v, lo, hi) : '#ff6b2c' }, geometry: { type: 'LineString', coordinates: run.map((i) => [points[i].lon!, points[i].lat!]) } });
  }
  return { type: 'FeatureCollection' as const, features, lo, hi };
}

const line = (points: MapPoint[], from = 0, to = points.length - 1) => ({
  type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: points.slice(from, to + 1).filter(valid).map((p) => [p.lon, p.lat]) },
});

function bounds(points: MapPoint[]): LngLatBoundsLike | null {
  const v = points.filter(valid);
  if (!v.length) return null;
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of v) { w = Math.min(w, p.lon); e = Math.max(e, p.lon); s = Math.min(s, p.lat); n = Math.max(n, p.lat); }
  return [[w, s], [e, n]];
}

export function RouteMap({ points, values, marker = null, highlight = null, labels = [], follow = false, height = 360 }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [look, setLook] = useState<MapLook>(() => (localStorage.getItem('outdoorMap') as MapLook) || 'cartoon');
  const labelMarkers = useRef<maplibregl.Marker[]>([]);
  const fitted = useRef(false);

  useEffect(() => {
    if (!el.current) return;
    const b = bounds(points);
    const m = new maplibregl.Map({
      container: el.current, style: styleFor(look), attributionControl: { compact: true },
      ...(b ? { bounds: b, fitBoundsOptions: { padding: 40, maxZoom: 17 } } : { center: [-1.5, 53], zoom: 5 }),
    });
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
    m.on('load', () => {
      m.addSource('route', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addSource('hl', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addSource('pt', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addSource('ends', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#1b1f27', 'line-width': 8, 'line-opacity': 0.55 } });
      m.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 5 } });
      m.addLayer({ id: 'hl', type: 'line', source: 'hl', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 10, 'line-opacity': 0.75 } }, 'route');
      m.addLayer({ id: 'ends', type: 'circle', source: 'ends', paint: { 'circle-radius': 7, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      m.addLayer({ id: 'pt', type: 'circle', source: 'pt', paint: { 'circle-radius': 8, 'circle-color': '#2b6fff', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
      setReady(true);
    });
    map.current = m;
    return () => { labelMarkers.current.forEach((x) => x.remove()); labelMarkers.current = []; m.remove(); map.current = null; setReady(false); fitted.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look]);

  // Route and its colours.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    const seg = segments(points, values);
    (m.getSource('route') as GeoJSONSource).setData(seg);
    const v = points.filter(valid);
    const ends: Feat[] = [];
    if (v.length) ends.push({ type: 'Feature', properties: { c: '#22c55e' }, geometry: { type: 'Point', coordinates: [v[0].lon, v[0].lat] } });
    if (v.length > 1 && !follow) ends.push({ type: 'Feature', properties: { c: '#ef4444' }, geometry: { type: 'Point', coordinates: [v[v.length - 1].lon, v[v.length - 1].lat] } });
    (m.getSource('ends') as GeoJSONSource).setData({ type: 'FeatureCollection', features: ends });
    if (follow && v.length) {
      const last = v[v.length - 1];
      (m.getSource('pt') as GeoJSONSource).setData({ type: 'Point', coordinates: [last.lon, last.lat] });
      if (!fitted.current) { m.jumpTo({ center: [last.lon, last.lat], zoom: 16 }); fitted.current = true; }
      else m.easeTo({ center: [last.lon, last.lat], duration: 800 });
    } else if (!fitted.current && v.length > 1) { const b = bounds(points); if (b) m.fitBounds(b, { padding: 40, maxZoom: 17, duration: 0 }); fitted.current = true; }
  }, [points, values, ready, follow]);

  // Stage labels.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    labelMarkers.current.forEach((x) => x.remove());
    labelMarkers.current = labels.filter((l) => valid(points[l.i] ?? {})).map((l) => {
      const d = document.createElement('div'); d.className = 'map-km'; d.textContent = l.text;
      return new maplibregl.Marker({ element: d }).setLngLat([points[l.i].lon!, points[l.i].lat!]).addTo(m);
    });
  }, [labels, points, ready]);

  // Hover marker and highlighted stage.
  useEffect(() => {
    const m = map.current;
    if (!m || !ready || follow) return;
    const p = marker !== null ? points[marker] : undefined;
    (m.getSource('pt') as GeoJSONSource).setData(p && valid(p) ? { type: 'Point', coordinates: [p.lon, p.lat] } : { type: 'FeatureCollection', features: [] });
  }, [marker, points, ready, follow]);
  useEffect(() => {
    const m = map.current;
    if (!m || !ready) return;
    (m.getSource('hl') as GeoJSONSource).setData(highlight ? line(points, highlight[0], highlight[1]) : { type: 'FeatureCollection', features: [] });
    if (highlight) { const b = bounds(points.slice(highlight[0], highlight[1] + 1)); if (b) m.fitBounds(b, { padding: 60, maxZoom: 17 }); }
  }, [highlight, points, ready]);

  const toggle = () => { const n: MapLook = look === 'cartoon' ? 'satellite' : 'cartoon'; localStorage.setItem('outdoorMap', n); setLook(n); };
  return (
    <div className="route-map" style={{ height }}>
      <div ref={el} className="route-map-canvas" />
      <button className="secondary route-map-look" onClick={toggle}>{look === 'cartoon' ? '🛰️ Satellite' : '🗺️ Map'}</button>
    </div>
  );
}
