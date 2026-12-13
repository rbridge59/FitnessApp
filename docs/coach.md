# Coach features: goals, readiness, alerts, food, insights

All of this lives behind the app key and is stored in the server's `data/` folder (JSON files).

## Settings (#/settings)
Profile (height, year of birth, sex, activity level, max HR, FTP), phone alerts, voice commands, data export (CSV per type or everything as JSON).

## Health > Today
- **Readiness (0–100):** sleep (or sleep score), resting HR vs your 14-day median, HRV vs median, training load (this week vs your 4-week average, once you have 3+ weeks of workouts) and today's check-in energy.
- **Today's suggestion:** intensity from readiness, type from what you've done in the last two days, with a link to the right screen.
- **Goals:** weekly cycling/running km, workouts, training minutes, kg lifted, average steps, average sleep, and a target weight. *Adaptive* goals go up 5% after a week you beat them, down 5% after a week under 60%. A weight goal shows your trend (kg/week) and sets the suggested daily calories (Mifflin–St Jeor × activity, −500 kcal to lose).
- **This week:** compared with last week. **AI review** (optional): needs `ANTHROPIC_API_KEY` in `.env`; only the weekly numbers are sent, not raw records.
- **Check-in:** mood, stress, energy (1–5) and a note.

## Food (#/food, works on iPhone Safari)
- **Scan barcode:** phone camera → Open Food Facts → grams or servings → added.
- **Photo of meal:** AI estimate of each item (needs `ANTHROPIC_API_KEY`); edit before adding.
- **Type it in**, and one-tap "Add again" for recent foods.

## Alerts (through Home Assistant)
Pick your phone's `notify.mobile_app_*` service in Settings. The server checks every 15 minutes (quiet hours respected, each alert once a day):
raised resting HR (≥7 bpm over usual), low HRV (<75% of usual), short sleep (<6 h), no workout for N days, behind on a weekly goal (from Thursday), weekly review ready (Sunday 7 pm), check-in reminder (8 pm).

## Offline
The app installs to the home screen (Share > Add to Home Screen on iPhone, install icon in Chrome). The app, routes and map tiles you've seen are cached. Finished workouts, check-ins and food entries made while the server is unreachable are kept on the device and sent when it's back.

## Voice commands
Turn on in Settings. Trainer: next, skip rest, heavier, lighter, how many, finish. Treadmill: faster, slower, steeper, flatter, pause, resume, stop, finish.
