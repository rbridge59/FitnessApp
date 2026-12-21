// Offline support. The app shell and routes are cached so a session can start without internet;
// map tiles you've seen are kept too. Private API data is never cached here.
const SHELL = 'shell-v2', RUNTIME = 'runtime-v1', TILES = 'tiles-v2';
const MAX_TILES = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => ![SHELL, RUNTIME, TILES].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function trimTiles() {
  const c = await caches.open(TILES); const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}
const networkFirst = async (req, cacheName) => {
  try { const res = await fetch(req); if (res.ok) (await caches.open(cacheName)).put(req, res.clone()); return res; }
  catch { const hit = await caches.match(req); if (hit) return hit; throw new Error('offline'); }
};
const cacheFirst = async (req, cacheName) => {
  const hit = await caches.match(req); if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) { (await caches.open(cacheName)).put(req, res.clone()); if (cacheName === TILES) trimTiles(); }
  return res;
};

self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.startsWith('/api/routes/')) return e.respondWith(networkFirst(req, RUNTIME));
    if (url.pathname.startsWith('/api/')) return; // private data: always live
    if (req.mode === 'navigate') return e.respondWith(networkFirst(new Request('/'), SHELL));
    if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/models/') || url.pathname.startsWith('/mediapipe/')) return e.respondWith(cacheFirst(req, RUNTIME));
    return e.respondWith(networkFirst(req, RUNTIME));
  }
  // Map tiles, styles, fonts and terrain from the keyless map services.
  if (/openfreemap|arcgisonline|elevation-tiles|amazonaws\.com|openfoodfacts/.test(url.hostname)) {
    if (url.hostname.includes('openfoodfacts')) return e.respondWith(networkFirst(req, RUNTIME));
    // Tile sets are re-published regularly, so their index (TileJSON) must always be fresh.
    if (!/\/\d+\/\d+\/\d+(@2x)?\.(pbf|png|jpg|jpeg|webp)$|\/tile\/\d+\/\d+\/\d+$/.test(url.pathname)) return e.respondWith(networkFirst(req, RUNTIME));
    return e.respondWith(cacheFirst(req, TILES));
  }
});
