# 3D views

The view menu (top right of the 3D view) picks the style; your choice is remembered on that device.

- **Cartoon map** / **Satellite map**: MapLibre with OpenStreetMap (OpenFreeMap) or Esri imagery, AWS terrain, 3D buildings, and instanced 3D trees in woods and parks within ~400 m of you.
- **Photoreal 3D (Google)**: Google Photorealistic 3D Tiles via `3d-tiles-renderer`. Needs `GOOGLE_MAPS_KEY` (Settings → Connections, or `.env`). Without a key, or if the tiles fail, it falls back to a map view with a message. Google attribution is shown bottom-left (required).
- **Time of day**: real sun position for the route (Real time), or Morning / Midday / Golden hour / Night. Sets the sky, haze and lighting.
- **Quality**: High detail (antialiasing, retina, 6,000 trees) or Balanced (faster).

Riders, runners, pace partners and AI racers appear in every view (`src/ui/models.ts`, `src/ui/scene3d.ts`).

## Getting a Google key
1. console.cloud.google.com → create a project and turn on billing (the Map Tiles API has a monthly free allowance; add a budget alert).
2. APIs & Services → Library → **Map Tiles API** → Enable.
3. Credentials → Create credentials → API key. Restrict it: Websites → `https://fitness.russellbridge.co.uk/*`; API restrictions → Map Tiles API.
4. Paste it into Settings → Connections → Google Maps key.

## Game world view

"Game world" in the view menu is an original, stylised low-poly landscape built in the browser around the route's real shape and hills: a road with lane markings, rolling hills that rise away from the road, forests, rocks, kilometre boards, clouds and a ring of distant peaks. It needs no map tiles or keys, so it works offline. Weather (Sunny, Cloudy, Rain, Fog) is picked next to the view menu. You, the AI bots and Duel opponents all appear in it. "Balanced" quality uses coarser ground, fewer trees and no shadows for slower PCs. Code: `src/ui/WorldView.tsx`, `src/ui/world/`.
