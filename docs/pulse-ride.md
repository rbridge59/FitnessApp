# Pulse Ride link

Pulse Ride is the separate Windows game in `game/`. This is how it works with the web app.

## Linking

1. Open the game once on the PC, so Windows knows what `pulseride://` links are for (`ride-bridge --register`, for that Windows user only).
2. In the web app on that PC, press **Play in Pulse Ride** on Bike, Treadmill, Rower or My week. The button only shows on Windows, and needs accounts to be on.
3. The first time, the game shows the app's address and asks before linking.

The button makes a one-time code that lasts 10 minutes. The game swaps it for its own personal key, the same kind the iPhone app uses. It's listed in Settings > Your devices as "Pulse Ride" and can be removed there, or with Unlink in the game.

## What goes across

| To the game | To the app |
|---|---|
| Weight, bike weight, FTP, run threshold, 2K split | A summary and second-by-second data for History |
| The workout you picked, and today's sessions from My week, with targets already worked out | The planned session ticked off, if you did at least 80% of it |

- On the bike the trainer holds each step's power, unless that's turned off in the game's Settings. On the treadmill the game shows the target speed, and you set it on the treadmill. On the rower it shows the target split and stroke rate.
- Distance pieces and courses on the Rower page stay in the web app. The game opens for a free row instead.
- The FTP ramp test stays in the web app.
- Sessions wait on the PC if the app can't be reached, and are sent next time.
- Zones aren't raised automatically by sessions done in the game, and those sessions have no workout score.

## API

- `POST /api/game/link` (signed in) saves the hand-over and returns `{ code }`; `PUT /api/game` only saves it.
- `POST /api/game/claim` `{ code, key? }` returns `{ key, name, profile, date, workouts }`. No sign-in: the code is the proof, and works once.
- `GET /api/game/me` and `POST /api/game/unlink`, with the game's key as `X-App-Key`.

Sessions use the ordinary `/api/activity/*` and `/api/plans` routes. The code is `server/game.mjs`, `src/game.ts` and `game/scripts/app_link.gd`.
