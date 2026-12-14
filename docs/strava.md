# Strava upload

The **Upload to Strava** button sends a finished (or paused) ride straight to Strava. The Strava secret and sign-in stay on your server; the browser never sees them.

## 1. Create your Strava API app (once)
1. Go to https://www.strava.com/settings/api while logged in to Strava.
2. Fill in: Application Name `Fitness App` (anything), Category `Training`, Website `https://fitness.russellbridge.co.uk`,
   **Authorization Callback Domain** `fitness.russellbridge.co.uk`. Upload any icon if asked.
3. You'll see a **Client ID** (a number) and a **Client Secret** (click "show").

## 2. Put the details on the server
In the Proxmox host Shell:
```bash
pct enter 106
nano /opt/fitness-app/.env
```
Add these lines below the existing TUNNEL_TOKEN line (use your own values):
```
APP_KEY=choose-a-long-password-here
STRAVA_CLIENT_ID=12345
STRAVA_CLIENT_SECRET=abcdef0123...
```
Save with Ctrl+O, Enter, then Ctrl+X. Then run `/opt/fitness-app/deploy/update.sh`.

`APP_KEY` is your own password for the app's Strava actions. The site is public, so without it anyone could post to your Strava.

## 3. Connect in the app
1. Open https://fitness.russellbridge.co.uk, find the **Strava** panel, type your APP_KEY and click **Save key** (remembered in that browser).
2. Click **Connect with Strava** and approve, leaving "Upload your activities" ticked.
3. After a ride, click **Pause** (or finish the route), then **Upload to Strava**.

## Garmin Connect instead of Strava
Strava's API needs a paid subscription for new apps, so the app can send sessions to Garmin Connect instead;
if Garmin is linked to Strava, they reach Strava from there. Add to `/opt/fitness-app/.env`:

    GARMIN_EMAIL=you@example.com
    GARMIN_PASSWORD=...

then run the update. The first upload signs in and stores a token in `data/garmin_tokens.json`; you can then
blank GARMIN_PASSWORD. This uses Garmin's unofficial sign-in (as Home Assistant's garmin_connect does);
accounts with two-step verification can't use it.
