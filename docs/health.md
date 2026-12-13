# Health dashboard

The Health page reads your Garmin Connect, Withings and Apple Health (Hume scales/band via Apple Health) sensors from Home Assistant.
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
