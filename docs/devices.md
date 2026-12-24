# Your devices (no Home Assistant needed)

Each person links their own health accounts in **Settings → Your devices**. The server pulls new data every 2 hours (and when you press Sync now) and keeps it in `data/users/<id>/metrics.json`. It's stored under the same sensor names Home Assistant uses (`sensor.garmin_connect_*`, `sensor.withings_*`, `sensor.apple_*`), so the Health page, recovery/strain/sleep scores, goals, alerts and My week all use it without changes.

Home Assistant still works as before for anyone allowed to see it. Where both have the same reading, your own device wins.

| Device | How it connects | What comes in |
| --- | --- | --- |
| Garmin | Your own Garmin API key (Settings → Your Garmin account), then tick "Sync sleep, HRV…" | Steps, active calories, intensity minutes, resting HR, HRV, sleep (stages and score), body battery, stress, SpO2, respiration, weight |
| Withings | Official Withings sign-in ("Link Withings") | Weight, fat, muscle, bone, hydration, blood pressure, pulse, SpO2, temperature, steps, active calories, sleep |
| Apple Health | The Pulse iPhone app sends it each time you open the app (at most hourly; 60 days the first time) | Steps, active energy, exercise, resting HR, HRV, respiration, SpO2, VO2 max, weight, body fat, BMI, lean mass, blood pressure, sleep and stages, dietary energy |
| Hume | Through Apple Health: in the Hume app turn on Apple Health sharing; Pulse then sends it | Weight and body composition from the Body Pod, plus whatever the band writes to Health |

## One-time setup (admin)

**Withings:** create a free app at [developer.withings.com](https://developer.withings.com) (Public API integration). Set the callback URL to `https://<your site>/api/withings/callback`, then put the client ID and secret in Settings → Connections (or `WITHINGS_CLIENT_ID` / `WITHINGS_CLIENT_SECRET` in `.env`). The free plan covers up to 100 people.

**Garmin:** nothing for the admin to set up. Garmin is used in two ways:

- **Reading** (health sync, activity import, all-day heart rate, dashboard activities) uses Garmin's official [Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api) (`server/garminapi.mjs`). Each person makes a key in [Garmin Connect on the web](https://connect.garmin.com/app/settings/personalApiToken) and saves it in Settings → Your Garmin account (or the admin's goes in Connections / `GARMIN_PERSONAL_API_KEY`). The first sync brings in 90 days. A key lasts up to a year; when it ends, syncing stops with a message asking for a new one. It works with two-step verification.
- **Uploading activities and sending workouts** isn't part of the Personal API, so those still use the unofficial Garmin Connect sign-in (`server/garmin.mjs`), which doesn't support two-step verification. Without a key, reading uses this sign-in too.

Garmin allows personal keys for non-commercial use of your own data only. A public launch needs its business programme instead.

**Pulse (Apple Health):** with accounts on, each person makes a **phone key** in Settings → Your devices and pastes it into Pulse → More → Settings (the "Phone key or app key" box). Before accounts exist, use the app key. Keys are stored only as hashes and can be removed at any time.

## API

- `GET /api/devices/status` – what's linked and when it last synced
- `POST /api/devices/sync?source=garmin|withings` – sync now
- `PUT /api/garmin/key` `{ key }` – save this person's Garmin API key (checked with Garmin first; empty removes it)
- `PUT /api/devices/garmin` `{ enabled }` – Garmin health sync on/off
- `GET /api/withings/connect` → `{ url }`, `GET /api/withings/callback`, `POST /api/withings/disconnect`
- `POST /api/devices/apple` `{ metrics: { steps: [["2026-12-16", 7000]], weight: [[<ms>, 81.4]], … } }` – keys are the `sensor.apple_*` names without the prefix
- `DELETE /api/devices/data?source=garmin|withings|apple` – forget synced data
- `POST /api/devices/phone-key` → `{ key }` (shown once), `DELETE /api/devices/phone-key?id=`
- `/api/hass/states` and `/api/hass/history` now return your own devices merged with Home Assistant (the names are kept for the Pulse app)
