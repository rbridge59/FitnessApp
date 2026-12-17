# Outdoor walks, runs and rides (#/outdoor)

Record with the phone's GPS in the web app (works in Safari on iPhone; open https://fitness.russellbridge.co.uk/#/outdoor).

- **Sport**: Walk, Run or Ride. Walks and runs are filed in History as `kind: 'run'`, rides as `'bike'`, with
  `outdoor: 'walk' | 'run' | 'ride'` and `source: 'phone' | 'garmin' | 'file'` on the summary.
- **Every second** a sample is kept: time, GPS position, distance, speed, smoothed height, heart rate, steps, cadence.
  GPS clean-up (`src/outdoor/track.ts`): fixes worse than 35 m are dropped, impossible jumps ignored, standing-still
  jitter not counted, climb counted in 3 m steps.
- **Auto-pause** when you stop (speed under 0.35 / 0.6 / 1.2 m/s for walk / run / ride), resumes when you move.
- **Steps** from the phone's motion sensor (iPhone asks for Motion permission on Start); if there's no motion data,
  estimated from speed. Rides have no steps.
- **Heart rate**: a Bluetooth strap where the browser has Web Bluetooth (not iPhone Safari). Otherwise, on Finish
  the app fills heart rate from the Garmin watch's all-day readings (`GET /api/garmin/hr?date=`, about every 2 min,
  interpolated). If Garmin hasn't synced yet, History has "Fill in from my Garmin watch".
- **Calories**: ACSM walking/running equations with the slope; rides from estimated power (kJ ≈ kcal).
- **Spoken update** every km (pace or speed, and heart rate).
- **Keep the page open**: phones stop giving web pages GPS when the screen locks, so the screen is kept on
  (Wake Lock). A copy is saved in the browser every 15 s; reopening the page offers to carry on.

## History: map and stages
Sessions with GPS show the route on a map (cartoon or satellite) coloured by heart rate, pace/speed, height,
cadence or power. Hovering a chart moves a marker on the map. The **Stages** table cuts the session every km,
500 m, mile or 1,000 steps, with time, pace, average/max heart rate, steps, cadence, power and climb; tap a row to
highlight that stage on the map. The fastest full stage gets a star.

## Import from Garmin or a file
History › "Import a walk, run or ride": lists recent outdoor activities on Garmin Connect
(`GET /api/garmin/activities`) and imports the watch's original FIT file (`GET /api/garmin/activity?id=`, unzipped
on the server) with heart rate every second, cadence (steps = 2 × FIT cadence), power, height and GPS.
Any .FIT or .GPX file can be imported too (`src/outdoor/importFile.ts`).

## Apple Watch (Pulse app)
`apple/Watch/OutdoorRecorder.swift` runs an `HKWorkoutSession` (outdoor) with a live builder and an
`HKWorkoutRouteBuilder`, so recording carries on with the screen off. It keeps one point a second (same fields
as the web stream) for the watch's map and stages, saves the workout and route to Apple Health, and posts the
session to `/api/activity/workouts` + `/api/activity/stream` with `source: 'watch'`. On the iPhone,
More › Outdoor (`apple/iOS/OutdoorView.swift`) rebuilds points from Health (route, heart rate, step samples,
power, cadence) for any outdoor workout and can send it to History.
