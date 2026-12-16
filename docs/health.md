# Health dashboard

The Health page reads Garmin Connect, Withings and Apple Health (Hume via Apple Health) from each person's own linked devices (see [devices.md](devices.md)) and, optionally, from Home Assistant as described below.
The server holds the Home Assistant token and only ever reads `sensor.*garmin_connect*`, `sensor.*withings*` and `sensor.apple_*`; nothing else in Home Assistant can be reached through the app.

Setup (once):
1. In Home Assistant: your profile (bottom left) > Security > Long-lived access tokens > Create token. Name it "fitness app" and copy it.
2. On the Proxmox host shell: `pct enter 106`, then `nano /opt/fitness-app/.env` and add:
   ```
   HASS_URL=http://<home assistant LAN address>:8123
   HASS_TOKEN=<the token>
   ```
3. Run `/opt/fitness-app/deploy/update.sh`.
4. Open the Health page and enter your app key (the same one as Strava).

## Recovery, strain and sleep (Health > Today)

The Health page opens on three daily scores, each 0–100, with their own tabs:

- **Recovery**: last night's sleep, resting heart rate and HRV against your 14-day usual, training load (this week vs your 4-week average) and the energy you log in the journal. 75+ ready to push, 50–74 take it steady, under 50 rest.
- **Strain**: heart-rate weighted load from today's bike, treadmill and trainer workouts (TRIMP-style, using max HR from Settings or 208 − 0.7 × age) plus everyday movement from active calories not already explained by workouts. It saturates, so 100 is a very hard day. The outer arc shows the strain to aim for given today's recovery.
- **Sleep**: your watch's sleep score when it has one, otherwise hours vs need plus deep and REM share. Sleep need = 7.75 h (or `sleepNeedH` in the profile), more after a high-strain day, plus a third of the last three nights' debt (up to 1.5 h).

Also on Today: nutrition from the food log, water and caffeine (with caffeine still active at 10 pm, 5-hour half-life), energy from Garmin body battery and stress, vitals against your 30-day range, the journal check-in, goals and the weekly review.

Server: `GET /api/insights` returns these under `scores` (additive). Water, caffeine and alcohol go to `/api/log/habit` (`{ time, kind, amount }`), same app key as the other logs, and are included in the export.
