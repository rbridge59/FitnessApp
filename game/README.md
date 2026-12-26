# Pulse Ride for Windows

A separate PC program for virtual rides and treadmill runs, made in Godot 4.8. The first route is British Coast, the same 8.4 km loop the web app uses (`shared/routes/british-coast.json`).

## Using it

Unzip the folder, keep `PulseRide.exe` and `ride-bridge.exe` together, and run `PulseRide.exe`. Windows may warn that the program is from an unknown publisher, because it isn't signed. Close Zwift, the Wahoo app and the web app first, since a trainer or treadmill only listens to one at a time.

Choose Ride or Run on the start page. On a run your speed is the treadmill's own belt speed, and the game never starts, stops or changes the belt. It can tilt the treadmill with the hills, but only if you choose "Follows the hills" in Settings.

### Linked to the fitness app

Press **Play in Pulse Ride** on the web app's Bike, Treadmill or My week page, on the same PC. The game opens with your profile and that workout, and finished sessions go to your History. See [docs/pulse-ride.md](../docs/pulse-ride.md).

Rides and runs are saved as FIT files in `Documents/Pulse Ride`.

| Key | Does |
|---|---|
| + and − | Change gear (Zwift buttons do too) |
| C | Camera: behind, side, rider's eyes, high |
| H | Hide the numbers |
| Esc | Menu |
| W and S | More or less power or speed, without a trainer or treadmill |

## Building

The world is made by scripts, so nothing large is stored in git. Surface textures are photo scans from Poly Haven (CC0), downloaded by `tools/scans.py`.

```
npm pack ara3d-data@1.4.0        # CC0 MakeHuman body; unpack it somewhere
ARA=/path/to/package/assets game/build_world.sh
(cd bridge && cargo build)
godot --headless --path game --import
godot --headless --path game --script tests/run.gd
game/tests/link.sh                                      # the link, against a real server
godot --headless --path game --export-release Windows   # then copy ride-bridge.exe beside it
```

- `tools/`: Python and Blender scripts that make the land, road, textures, rider, trees and buildings into `gen/`.
- `scripts/`: the game. `main.gd` starts it, `ride.gd` is the ride, `runner.gd` moves the runner's body, `devices.gd` talks to `../bridge`.
- `look_ui.gd`: takes screenshots of the real game without a monitor.

Physics and gears must stay in step with `src/sim/physics.ts` and `src/sim/gears.ts`.
