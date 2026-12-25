import catalogue from '../../server/routes.json';
import { COAST_ID, coastRoute } from './coast';
import { routeFromLatLon, type Route } from './route';

export interface WorldRouteInfo { id: string; name: string; region: string; blurb: string }

/** Real-world routes built into the app. Their road geometry comes from the server (which snaps them to roads). */
export const MAP_ROUTES: WorldRouteInfo[] = catalogue.map(({ id, name, region, blurb }) => ({ id, name, region, blurb }));

/** Everything to ride or run: the designed coast loop (always drawn as the Game world), then the real places. */
export const WORLD_ROUTES: WorldRouteInfo[] = [
  { id: COAST_ID, name: 'British coast (showcase loop)', region: 'Game world', blurb: 'An 8.4 km loop made for the app: harbour village, beach and pier, chalk cliffs with a lighthouse, woods and a river. Looks best with Ultra graphics.' },
  ...MAP_ROUTES,
];

const cache = new Map<string, Route>();

export async function loadWorldRoute(id: string): Promise<Route> {
  if (id === COAST_ID) return coastRoute();
  const hit = cache.get(id);
  if (hit) return hit;
  const res = await fetch(`/api/routes/${id}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Couldn't load route (${res.status})`);
  const route = routeFromLatLon(body.name, body.points);
  cache.set(id, route);
  return route;
}
