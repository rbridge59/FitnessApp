// The Thames through central London, for rowing. The loop, riverbanks and bridges come from
// shared/routes/thames-london.json (made from OpenStreetMap by scripts/routes/thames_london.py), which the game
// engine version reads too. In the scene, units are metres: x east, z south, y up, with the water at 0.
import data from '../../shared/routes/thames-london.json';
import { buildRoute, type Route } from './route';

export const THAMES_ID = 'thames-london';
const at = ([x, y]: number[]) => ({ x, z: -y });
export type Spot = { x: number; z: number };
export type BridgeKey = 'lambeth' | 'westminster' | 'hungerford' | 'waterloo' | 'blackfriars' | 'blackfriars_rail' | 'millennium' | 'southwark' | 'cannon_street' | 'london' | 'tower';
export interface Bridge { key: BridgeKey; name: string; deck: number; width: number; left: Spot; right: Spot; piers: Spot[]; passedAt: number[] }

export const THAMES = {
  lengthM: data.lengthM, land: data.landLevel,
  line: data.points.map((p): Spot => at([p.x, p.y])),
  banks: data.river.outline.map(at),
  bridges: data.bridges.map((b): Bridge => ({ key: b.key as BridgeKey, name: b.name, deck: b.deckM, width: b.widthM, left: at(b.left), right: at(b.right), piers: b.piers.map(at), passedAt: b.passedAt })),
  piers: data.piers.map((p) => p.outline.map(at)),
  eye: { a: at(data.eye.a), b: at(data.eye.b), diameter: data.eye.diameterM, top: data.eye.topM },
};

let route: Route | null = null;
export function thamesRoute(): Route {
  route ??= { ...buildRoute(data.name, data.points.map((p) => ({ d: p.d, ele: 0, lat: p.lat, lon: p.lon }))), world: 'thames' };
  return route;
}
