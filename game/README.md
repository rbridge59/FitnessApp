# Pulse Ride for Windows

A separate PC program for virtual rides, treadmill runs and rows, made in Godot 4.8. Rides and runs are on British Coast, an 8.4 km loop. Rows are on the Thames through central London, a 10 km loop. Both are the web app's own routes (`shared/routes`).

## Using it

Unzip the folder, keep `PulseRide.exe` and `ride-bridge.exe` together, and run `PulseRide.exe`. Windows may warn that the program is from an unknown publisher, because it isn't signed. Close Zwift, the Wahoo app and the web app first, since a trainer or treadmill only listens to one at a time.

Choose Ride, Run or Row on the start page. On a run your speed is the treadmill's own belt speed, and the game never starts, stops or changes the belt. It can tilt the treadmill with the hills, but only if you choose "Follows the hills" in Settings.

Rows need a Bluetooth rowing machine: one that uses the standard fitness machine service, or a Concept2 PM5. Your speed is the machine's own split.

### Linked to the fitness app

Press **Play in Pulse Ride** on the web app's Bike, Treadmill, Rower or My week page, on the same PC. The game opens with your profile and that workout, and finished sessions go to your History. See [docs/pulse-ride.md](../docs/pulse-ride.md).

Sessions are saved as FIT files in `Documents/Pulse Ride`.

| Key | Does |
|---|---|
| + and − | Change gear (Zwift buttons do too) |
| C | Camera: behind, side, rider's eyes, high |
| H | Hide the numbers |
| Esc | Menu |
| W and S | More or less power or speed, without a machine |

## Building

The world is made by scripts, so nothing large is stored in git. Surface textures are photo scans from Poly Haven (CC0), downloaded by `tools/scans.py`.

```
npm pack ara3d-data@1.4.0        # CC0 MakeHuman body; unpack it somewhere
ARA=/path/to/package/assets game/build_world.sh
npm ci                           # three.js, for London
(cd bridge && cargo build)
godot --headless --path game --import
godot --headless --path game --script tests/run.gd
game/tests/link.sh                                      # the link, against a real server
godot --headless --path game --export-release Windows   # then copy ride-bridge.exe beside it
```

- `tools/`: Python and Blender scripts that make the land, road, textures, rider, trees and buildings into `gen/`.
- `tools/london.mjs`: runs the web app's own model of London (`src/ui/world/ultra/london.ts`) without a browser and saves its shapes, so both look the same. It needs a checkout with the web app's Thames route: set `WEB` to one if this branch hasn't got it. The buildings are OpenStreetMap data, so "© OpenStreetMap contributors" must stay on screen.
- `scripts/`: the game. `main.gd` starts it, `ride.gd` is the ride, `runner.gd` and `rower.gd` move the body, `world.gd` and `london.gd` build the places, `devices.gd` talks to `../bridge`.
- `look_ui.gd`: takes screenshots of the real game without a monitor.

Physics and gears must stay in step with `src/sim/physics.ts` and `src/sim/gears.ts`.
