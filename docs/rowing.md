# Rower extras

The Rower page (`#/row`) has three ways to row:

- **Workout**: 101 built-in sessions in 13 types (Beginner, Steady, Long, Tempo, Threshold, Intervals, Sprints,
  Pyramids, Rate work, Mixed, Technique, Recovery, Tests), plus your own from **Build your own**.
  Targets are a percentage of your 2K split, so every workout fits you.
- **Distance piece**: 500 m, 1K, 2K, 5K, 6K, 10K or a half marathon, with a finish line.
- **Famous course**: Henley Regatta course (2,112 m), the Championship Course Putney to Mortlake (6,779 m),
  Dorney Lake (2,000 m), the Charles River head course in Boston (4,800 m) and the Rotsee in Lucerne (2,000 m).
  The lines are traced from OpenStreetMap river and lake data (© OpenStreetMap contributors). Pick "Satellite"
  in the map menu to see the real water.

## Ghosts and personal bests
Every row saves your best time for each standard distance it passes from the start, and for a course when you
finish it. In Distance and Course modes, tick **Race your best** to row against a see-through ghost boat of
that best. The screen shows how many seconds and metres you are up or down, and the coach calls the gap every minute.

## Levels, challenges, badges and boats
The panel under the setup shows your rowing level (1 XP per 10 m, 100 per badge, plus challenge XP), two daily,
two weekly and two monthly challenges (they change each day, week and month), 15 rowing badges, your
personal bests, and 11 boats. Boats unlock with levels or badges (for example finish Henley for "Regatta").
The boat you choose is drawn in the 3D views. Your custom workouts, boat, bests and courses are saved
on the server (`/api/rowing`) and in the browser, so they follow you between devices.

## Sync
After a row: **Save .FIT**, **Upload to Garmin**, **Upload to Strava** and **Send to Concept2 Logbook**.
In "Sync your rows" you can tick services to send every finished row to automatically.

### Concept2 Logbook (one-time setup)
1. Sign in at https://log.concept2.com, then open https://log.concept2.com/developers/keys and create an app.
   Redirect URI: `https://fitness.russellbridge.co.uk/api/concept2/callback`.
2. Concept2 asks new apps to start on their test server. Until they approve the app, use
   https://log-dev.concept2.com/developers/keys instead and set the server setting below to `https://log-dev.concept2.com`.
3. In the app's Settings (admin), fill in **Concept2 Logbook client ID**, **client secret** and, while testing,
   **Concept2 Logbook server**. Save (the server restarts).
4. On the Rower page, click **Connect Concept2 Logbook** and approve. Choose your weight class.

### Apple Health and TrainingPeaks
Neither lets a web app send workouts to it directly (Apple Health needs an iPhone app; TrainingPeaks' API is for
approved partners only). Rows reach both through Garmin Connect:
- Apple Health: Garmin Connect phone app > More > Settings > Connected Apps > Apple Health, allow workouts.
- TrainingPeaks: Settings > Apps & Devices > Garmin, connect. Uploaded rows then appear automatically.
Tick **Garmin Connect** under automatic sending so every row goes there.
