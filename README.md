# Fitness app: indoor ride (milestone 1)

A browser app for indoor riding on a Wahoo KICKR with a KICKR CLIMB. It reads power, cadence and speed over Bluetooth (FTMS), simulates your speed on a route from your power and weight, and sends the road gradient to the trainer, which tilts the Climb.

## What works
- Connect a KICKR (or any FTMS smart trainer) and a Bluetooth heart-rate strap or Garmin watch in broadcast mode
- Four original built-in routes, or load any `.gpx` file (Strava, Komoot, Garmin Connect routes)
- Built-in real-world routes (London, New York, Paris, San Francisco, Alpe d'Huez, Mont Ventoux, Box Hill): waypoints in `server/routes.json`, snapped to roads with elevation by the BRouter bike router and cached on the server
- Zwift Click / Play / Ride controllers (unofficial protocol, unencrypted mode) with a "set button" learning mode, plus keyboard shifting (+/− or ↑/↓)
- 24 virtual gears: the gear scales the rolling and wind resistance sent to the trainer, leaving the gradient untouched so the KICKR CLIMB still shows the real road
- A 3D rider on the map that pedals at your cadence
- 3D flyover for GPX routes: satellite imagery on real terrain (MapLibre, Esri World Imagery, AWS terrain tiles) with a chase camera that follows the road and tilts with the gradient
- Live power, W/kg, cadence, heart rate, speed, distance, time and gradient, with an elevation profile
- Trainer difficulty slider (scales the gradient sent to the trainer and Climb)
- Save the ride as a `.FIT` file to upload to Garmin Connect or Strava
- Simulator mode to try everything without the bike

## Run it
1. Install [Node.js](https://nodejs.org) 20 or newer.
2. In this folder: `npm install` then `npm run dev`.
3. Open http://localhost:5173 in **Chrome or Edge** on Windows or Mac (Safari and Firefox have no Web Bluetooth).

Before connecting: close Zwift, the Wahoo app and any other app using the trainer, since a trainer accepts only one controlling app. Pair the Climb to the KICKR in the Wahoo app first; the KICKR then passes gradient to it. To use a Garmin watch for heart rate, turn on "Broadcast Heart Rate" on the watch.

## Strava
See [docs/strava.md](docs/strava.md) to turn on the Upload to Strava button.

## Host it
See [docs/proxmox.md](docs/proxmox.md) to run it on a Proxmox server behind a Cloudflare Tunnel (`docker compose up -d --build`).

## Develop
- `npm test` runs unit tests (FTMS parsing, physics, routes, FIT export, Strava)
- `npm run build` type-checks and builds to `dist/`

## PC game
`game/` is a separate Windows program with much richer graphics, made in Godot, with its Bluetooth helper in `bridge/`. See [game/README.md](game/README.md).

## Layout
- `src/ble/` Bluetooth: FTMS trainer, heart rate
- `src/sim/` physics model, routes and GPX import, simulated trainer
- `src/fit/` FIT activity export (Garmin FIT SDK)
- `src/ui/` components
- `server/` small API service (Strava sign-in and upload), runs beside the web app in Docker
