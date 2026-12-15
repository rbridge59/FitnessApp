# My week, zones, coach tips and rowing

## My week (#/week)
Pick a goal, the minutes you have on each day, your machines and how many weeks.
The plan generator (`src/plan/weekPlan.ts`):
- puts the long session on your longest day and keeps hard days apart
- builds for three weeks, then has an easier fourth week; the last week has tests (FTP ramp, 30-minute run, 2K row)
- picks the machine for key sessions from your goal and rotates the others on easy days

Each session has coach tips, Start, Mark done, Send to Garmin and a .FIT workout download.
Missed sessions from the last 7 days can be moved to a free day. The plan is stored on the server
(`/api/weekplan`, per user) with a local copy.

## Sending workouts to devices
- **Garmin**: `POST /api/garmin/workout` creates the workout in Garmin Connect and schedules it on its date,
  using the same Garmin sign-in as "Upload to Garmin" (Settings → Connections or your own Garmin sign-in).
  It then syncs to your watch. Bike steps use power targets, run steps pace targets.
- **Other devices** (Wahoo, Zwift, etc.): download the .FIT workout and import it.
- **Calendar**: download an .ics file.

## Zones (`src/sim/zones.ts`)
7 power zones from FTP, 5 run pace zones from threshold pace, 5 row zones from your 2K split.
With "Update automatically" on, a workout whose best 20 minutes beats your settings raises them
(FTP = 95% of best 20-min power; run = 97% of best 20-min speed; row = 93% of best 20-min split).
They only drop through tests: ramp test (Bike), a 30-minute run test, or a 2K row test.

## Coach tips (`src/coach/tips.ts`)
Before each workout: the purpose, pacing tips for the session type, machine tips, and fuel advice,
adjusted for your readiness score and the time of day. After: short feedback (finished or cut short,
power against target, heart-rate drift).

## Rower (#/row)
- Any rower with **Bluetooth FTMS** (Rower Data 0x2AD1): many Merach, Domyos, Xebex, VirtuFit and
  similar "Kinomap compatible" models. Resistance is set through the FTMS control point where supported.
- **Concept2 with a PM5 monitor**, through Concept2's published Bluetooth interface.
- Rowers locked to their own app/subscription and with no FTMS are not supported.
Workouts drive split and stroke-rate targets from your 2K split. Routes become a river in the game world,
a blue line on the map views. Race bots, FIT export, Garmin and Strava upload all work as on the other pages.
Untested on a real rower.
