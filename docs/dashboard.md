# 2027 dashboard (`#/dashboard`)

A training and health dashboard built only from your own data: Garmin, Withings and Apple Health
through Home Assistant (or your own linked devices), plus the workouts and food you log in the app.
It was designed from Russell's answers on 18 Dec 2026 (goal: train 3 days a week and run 5K without
stopping by September 2027).

## Where the numbers come from

`GET /api/dashboard` returns one DATA object (`server/dashboard.mjs`, `buildDashboard`) with the time
it was pulled. It's built fresh each time you open the page, so nothing needs a manual refresh.

- **Sensors** (`DASH_SIGNALS`): the first numeric sensor for each signal. Weight prefers Withings,
  because the Garmin weight sensor was stuck at 92.08 kg. Resting heart rate falls back to Apple Health
  when Garmin's reads "unknown".
- **History**: 90 days from Home Assistant, one value per day. Home Assistant only stores changes and
  writes the old value again after a restart, so a repeat of the previous value is dropped. Without
  that, a blood pressure reading would look like it was taken the day HA restarted.
- **Garmin activities**: from Garmin's official API when there's a key, otherwise from the attributes of `sensor.garmin_connect_last_activities`, with the start
  location removed. Activities that were also imported into the app are only counted once.
- **Workouts and food**: from the app's own files (workouts.json, food.json).
- **Readiness**: the app's existing readiness score and suggestion.

Every card's footer names its sources. Cards that use Garmin data show the device name and
"Derived in part from Garmin device data", as Garmin's terms require. A card with no data is left out.

## Settings

`GET/PUT /api/dashboard/prefs` (per person, `dashboard.json`): look, colours, photo, goal and date,
training days, food targets, daily checklist and the coach's notes. The owner/admin starts with
Russell's interview answers (`OWNER_DEFAULTS`); everyone else starts with `GENERIC_DEFAULTS`.
Ticks on the daily checklist are kept in the browser (`dash.check.<date>`). Steps, protein, food,
weigh-in and blood pressure items also tick themselves when the data shows them done.

## Screens and looks

Six screens in the left rail (a bottom tab bar on phones): Today, Health, Workouts, Nutrition,
5K plan and Coach's memory. The palette button switches between five looks (Glass, Calm, Editorial,
Night, Kinetic) and the main and second colours. Calm with Ocean and Earth is the default.

Glass and Editorial use a real photo: Beacon Hill on the South Downs by Sebastian S
(https://unsplash.com/photos/k9j2Df-Bx4U, Unsplash licence), loaded from images.unsplash.com.

Motion: cards fade up 50 ms apart, numbers count up, rings sweep, lines draw and bars grow each time
you switch screens. Cards tilt toward the cursor. Every chart has a hover readout. All of this is off
when the device asks for reduced motion.

## 5K plan phases

From 1 January (or today, if later) to the goal date: a 4-week walking base, the app's 9-week
Walk to 5K plan (27 sessions), a build phase of easy continuous running, then 6 weeks to hold and
test. These are suggested phases, not data.
