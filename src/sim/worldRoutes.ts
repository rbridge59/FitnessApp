import catalogue from '../../server/routes.json';
import { routeFromLatLon, type Route } from './route';

export interface WorldRouteInfo { id: string; name: string; region: string; blurb: string }

/** Real-world routes built into the app. Their road geometry comes from the server (which snaps them to roads). */
export const WORLD_ROUTES: WorldRouteInfo[] = catalogue.map(({ id, name, region, blurb }) => ({ id, name, region, blurb }));

const cache = new Map<string, Route>();

export async function loadWorldRoute(id: string): Promise<Route> {
  const hit = cache.get(id);
  if (hit) return hit;
  const res = await fetch(`/api/routes/${id}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Couldn't load route (${res.status})`);
  const route = routeFromLatLon(body.name, body.points);
  cache.set(id, route);
  return route;
}
