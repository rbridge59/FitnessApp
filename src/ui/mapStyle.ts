import type { StyleSpecification } from 'maplibre-gl';

// Keyless sources: AWS open terrain tiles (elevation), OpenFreeMap vector tiles (OpenStreetMap data)
// and, for the satellite look, Esri World Imagery.
export type MapLook = 'cartoon' | 'satellite';

const SOURCES: StyleSpecification['sources'] = {
  satellite: {
    type: 'raster',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256, maxzoom: 19,
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
  },
  terrain: {
    type: 'raster-dem',
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    tileSize: 256, maxzoom: 15, encoding: 'terrarium',
    attribution: 'Terrain: Mapzen, AWS Open Data',
  },
  osm: {
    type: 'vector',
    url: 'https://tiles.openfreemap.org/planet',
    attribution: '© OpenStreetMap contributors, OpenFreeMap',
  },
};

const hgt = ['coalesce', ['get', 'render_height'], 8] as const;
const BUILDINGS = (cartoon: boolean) => ({
  id: 'buildings', type: 'fill-extrusion' as const, source: 'osm', 'source-layer': 'building', minzoom: 13,
  paint: {
    'fill-extrusion-color': cartoon
      ? ['match', ['%', ['coalesce', ['to-number', ['id']], 0], 5], 0, '#f6c28b', 1, '#f2a7a0', 2, '#a9d3f5', 3, '#f7e09a', '#d9c3f0']
      : ['interpolate', ['linear'], hgt, 0, '#d8d2c8', 40, '#c9cdd4', 150, '#aeb8c6'],
    'fill-extrusion-height': hgt,
    'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
    'fill-extrusion-opacity': cartoon ? 1 : 0.92,
    'fill-extrusion-vertical-gradient': true,
  },
}) as never;

// Bright, flat colours drawn from map data: sharp at any distance, unlike photos.
const CARTOON_LAYERS = [
  { id: 'bg', type: 'background', paint: { 'background-color': '#b7e07a' } },
  { id: 'landuse', type: 'fill', source: 'osm', 'source-layer': 'landuse', paint: { 'fill-color': ['match', ['get', 'class'],
    'residential', '#d6e8a8', 'suburb', '#d6e8a8', 'neighbourhood', '#d6e8a8', 'commercial', '#efe0c4', 'retail', '#efe0c4', 'industrial', '#e2dccf',
    'farmland', '#d9e98f', 'cemetery', '#a8d68a', 'pitch', '#7fd36a', 'stadium', '#7fd36a', 'school', '#f0e2b6', '#c9e58c'] } },
  { id: 'landcover', type: 'fill', source: 'osm', 'source-layer': 'landcover', paint: { 'fill-color': ['match', ['get', 'class'],
    'wood', '#5fbf5a', 'grass', '#9edb6b', 'farmland', '#d9e98f', 'sand', '#f5e3a6', 'ice', '#f4fbff', 'rock', '#cfc8bd', 'wetland', '#9fd8b8', '#a6dc74'] } },
  { id: 'park', type: 'fill', source: 'osm', 'source-layer': 'park', paint: { 'fill-color': '#8fd768' } },
  { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': '#5ec4f2' } },
  { id: 'waterway', type: 'line', source: 'osm', 'source-layer': 'waterway', paint: { 'line-color': '#5ec4f2', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 1, 20, 40] } },
  { id: 'hills', type: 'hillshade', source: 'terrain', paint: { 'hillshade-shadow-color': '#4f7a3a', 'hillshade-highlight-color': '#fffbe0', 'hillshade-exaggeration': 0.35 } },
  { id: 'trees', type: 'fill-extrusion', source: 'osm', 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'wood'], minzoom: 13,
    paint: { 'fill-extrusion-color': '#3f9e45', 'fill-extrusion-height': 9, 'fill-extrusion-opacity': 0.95, 'fill-extrusion-vertical-gradient': true } },
  { id: 'paths', type: 'line', source: 'osm', 'source-layer': 'transportation', filter: ['match', ['get', 'class'], ['path', 'track'], true, false],
    paint: { 'line-color': '#e8cf98', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 1, 20, 40], 'line-dasharray': [2, 1] } },
  { id: 'road-edge', type: 'line', source: 'osm', 'source-layer': 'transportation', filter: ['match', ['get', 'class'], ['path', 'track', 'rail', 'transit', 'ferry'], false, true],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 2, 20, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 520, ['secondary', 'tertiary'], 420, 300]] } },
  { id: 'road', type: 'line', source: 'osm', 'source-layer': 'transportation', filter: ['match', ['get', 'class'], ['path', 'track', 'rail', 'transit', 'ferry'], false, true],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': ['match', ['get', 'class'], ['motorway', 'trunk'], '#8a93a6', '#9aa3b2'], 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 1.4, 20, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 470, ['secondary', 'tertiary'], 380, 270]] } },
  { id: 'road-centre', type: 'line', source: 'osm', 'source-layer': 'transportation', minzoom: 16, filter: ['match', ['get', 'class'], ['primary', 'secondary', 'tertiary', 'minor', 'trunk'], true, false],
    paint: { 'line-color': '#fff4c2', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 16, 0.5, 20, 8], 'line-dasharray': [4, 4] } },
] as never[];

export function styleFor(look: MapLook): StyleSpecification {
  const cartoon = look === 'cartoon';
  return {
    version: 8,
    sources: SOURCES,
    layers: cartoon ? [...CARTOON_LAYERS, BUILDINGS(true)] : [
      { id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-saturation': -0.1, 'raster-contrast': 0.05 } }, BUILDINGS(false)],
    sky: cartoon
      ? { 'sky-color': '#5fb4ff', 'horizon-color': '#d9f1ff', 'fog-color': '#e6f6ff', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.9, 'atmosphere-blend': 0.4 }
      : { 'sky-color': '#79a8dd', 'horizon-color': '#dfe9f3', 'fog-color': '#e3ebf2', 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.85, 'atmosphere-blend': 0.6 },
    light: { anchor: 'map', position: [1.3, 210, 40], intensity: cartoon ? 0.45 : 0.35 },
  };
}

