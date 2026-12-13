// Turns a list of waypoints into a road-following route with elevation, using the BRouter
// open-source bike router (brouter.de). Results are cached on disk so each route is fetched once.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

export function brouterUrl(waypoints, profile = 'fastbike') {
  const lonlats = waypoints.map(([lon, lat]) => `${lon},${lat}`).join('|');
  return `https://brouter.de/brouter?lonlats=${lonlats}&profile=${profile}&alternativeidx=0&format=geojson`;
}

/** Extract [{lat, lon, ele}] from BRouter's GeoJSON answer. */
export function pointsFromBrouter(geo) {
  const coords = geo?.features?.[0]?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) throw new Error('Router returned no route');
  return coords.map(([lon, lat, ele]) => ({ lat: +lat.toFixed(6), lon: +lon.toFixed(6), ele: ele ?? null }));
}

export async function loadRoute(route, { dataDir, fetchFn = fetch, retryDelayMs = 2000 }) {
  const file = `${dataDir}/routes/${route.id}.json`;
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { /* not cached yet */ }
  let res;
  for (let attempt = 0; attempt < 3; attempt++) { // brouter.de sometimes refuses work when busy
    res = await fetchFn(brouterUrl(route.waypoints), { headers: { 'User-Agent': 'home-fitness-app' } });
    if (res.ok) break;
    if (attempt < 2) await new Promise((r) => setTimeout(r, retryDelayMs * (attempt + 1)));
  }
  if (!res.ok) throw new Error(`Route server busy, try again in a minute (${res.status}: ${(await res.text()).slice(0, 120)})`);
  const result = { id: route.id, name: route.name, points: pointsFromBrouter(await res.json()) };
  await mkdir(`${dataDir}/routes`, { recursive: true });
  await writeFile(file, JSON.stringify(result));
  return result;
}
