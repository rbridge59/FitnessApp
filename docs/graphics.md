# 3D views

The view menu (top right of the 3D view) picks the style; your choice is remembered on that device.

- **Cartoon map** / **Satellite map**: MapLibre with OpenStreetMap (OpenFreeMap) or Esri imagery, AWS terrain, 3D buildings, and instanced 3D trees in woods and parks within ~400 m of you.
- **Photoreal 3D (Google)**: Google Photorealistic 3D Tiles via `3d-tiles-renderer`. Needs `GOOGLE_MAPS_KEY` (Settings → Connections, or `.env`). Without a key, or if the tiles fail, it falls back to a map view with a message. Google attribution is shown bottom-left (required).
- **Time of day**: real sun position for the route (Real time), or Morning / Midday / Golden hour / Night. Sets the sky, haze and lighting.
- **Quality**: Ultra (for a computer with a graphics card), High detail (antialiasing, retina, 6,000 trees) or Balanced (faster). High is the default; the choice is remembered per device. In the map and photoreal views Ultra means full screen resolution, more trees and finer Google tiles. Its real difference is in the Game world, below.

Riders, runners, pace partners and AI racers appear in every view (`src/ui/models.ts`, `src/ui/scene3d.ts`).

## Getting a Google key
1. console.cloud.google.com → create a project and turn on billing (the Map Tiles API has a monthly free allowance; add a budget alert).
2. APIs & Services → Library → **Map Tiles API** → Enable.
3. Credentials → Create credentials → API key. Restrict it: Websites → `https://fitness.russellbridge.co.uk/*`; API restrictions → Map Tiles API.
4. Paste it into Settings → Connections → Google Maps key.

## Game world view

"Game world" in the view menu is an original, stylised low-poly landscape built in the browser around the route's real shape and hills: a road with lane markings, rolling hills that rise away from the road, forests, rocks, kilometre boards, clouds and a ring of distant peaks. It needs no map tiles or keys, so it works offline. Weather (Sunny, Cloudy, Rain, Fog) is picked next to the view menu. You, the AI bots and Duel opponents all appear in it. "Balanced" quality uses coarser ground, fewer trees and no shadows for slower PCs. Code: `src/ui/WorldView.tsx`, `src/ui/world/`.

### Ultra

With Ultra selected the Game world is drawn by `src/ui/world/ultra/` instead (downloaded only when used): a physically based sky that lights the scene, long soft shadows, contact shading, bloom and a filmic finish; grass blades, two levels of tree detail out to 1.7 km, textured tarmac, puddles in the rain; and a skinned rider or runner on a detailed road bike. Rowers still use the simple model.

It renders at 1.5x the screen's resolution on ordinary monitors, up to 4K. If frames take longer than about 24 ms it lowers the resolution in two steps, and if that isn't enough it offers to switch to High detail. If it can't start at all it drops to High by itself. A frame is roughly 3 to 4 million triangles. It has not been measured on a real graphics card yet.

On a laptop with two graphics chips, Windows may give Chrome the slow one: Settings → System → Display → Graphics → Chrome → High performance.

The body (`public/models/body.bin`) is made by `scripts/body/build_body.py` from MakeHuman's base mesh, which is CC0 (public domain).

## British coast route

An 8.4 km loop with 96 m of climbing, made for the app and listed first under Bike, Treadmill and Duel (not Rowing, as it is a road). It isn't a real place, so it is always drawn as the Game world, at any quality setting.

- `shared/routes/british-coast.json`: the road, coastline, river, zones and landmarks. The game engine version reads the same file, so change both together.
- `src/sim/coast.ts`: turns the file into a route and the height of the land around it.
- `src/ui/world/ultra/coast.ts`: the village, harbour, pier, beach huts, lighthouse, church, windmill, castle, bridges and boats, all built in code.
