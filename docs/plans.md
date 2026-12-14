# Training plans

- **Walk to 5K** (Treadmill page): 9 weeks x 3 runs, walk/jog intervals building to 30 min, then a 5 km run. `src/sim/plan5k.ts`.
- **Stamina 10** (Home > Stamina 10, `#/stamina`): 10 weeks x 4 sessions alternating bike and treadmill.
  Base (1-3), recovery (4), build with tempo/threshold (5-7), recovery (8), peak intervals (9), taper + FTP test + 30-min run (10).
  Bike targets are % of FTP (ERG); treadmill speeds scale with the Intensity setting. `src/sim/stamina.ts`.

Progress is stored on the server (`data/plans.json`, `GET/POST /api/plans`, needs the app key) with a local copy,
so either computer shows the same place. A session counts as done when it runs to the end (or Finish after 90%).

# History (#/history)
Every finished Bike/Treadmill session is saved on the server: the summary in `data/workouts.json` and the
second-by-second data in `data/streams/<start>.json` (`/api/activity/stream`). The History page lists them,
charts speed/power/HR/cadence, and can rebuild the .FIT file or upload it to Strava later. Sessions recorded
before 14 Dec 2026 only have summaries.
