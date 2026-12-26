# ride-bridge

The Bluetooth helper for Pulse Ride (the PC game in `game/`). Godot has no Bluetooth of its own, so the game starts this small program and talks to it over a local connection.

- Trainer: FTMS, the same commands as `src/ble/ftms.ts`, aimed at a Wahoo KICKR V4. It sends slope, rolling and wind load, so a paired KICKR CLIMB follows the road.
- Treadmill: FTMS speed and incline, as in `src/ble/treadmill.ts`. The only thing it ever sends is a target incline, and only after an `incline` command. It never sends speed, start or stop.
- Rower: FTMS rowers and the Concept2 PM5, as in `src/ble/rower.ts`.
- Heart rate: any standard strap or watch broadcast.
- Gear buttons: Zwift Click, Play and Ride, unencrypted mode, as in `src/ble/`.

`ride-bridge <port>` connects to `127.0.0.1:<port>` and swaps one JSON object per line. Add `--fake` for pretend devices. When the game closes the connection, it levels the trainer (and a treadmill it tilted) and exits.

| To the helper | From the helper |
|---|---|
| `{"cmd":"scan"}`, `{"cmd":"stop_scan"}` | `ready`, `found`, `error` |
| `{"cmd":"connect","id","kind","name"}`, `{"cmd":"disconnect","id"}` | `connected`, `lost` |
| `{"cmd":"sim","grade","crr","cw"}`, `{"cmd":"erg","watts"}`, `{"cmd":"incline","pct"}` | `bike`, `treadmill`, `rower`, `hr`, `shift` |

## Build

```
cargo test
cargo build                                              # Linux needs libdbus-1-dev
cargo build --release --target x86_64-pc-windows-gnu     # from Linux, needs mingw-w64
```
