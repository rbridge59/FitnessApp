# Accounts

The app starts in single-user mode (the app key unlocks private pages). To turn on accounts:

1. Settings → **Accounts** → fill in your name, email, a password and the app key (`APP_KEY` from `.env`).
2. You become the admin. Everything saved so far (history, plans, profile, weigh-ins, food, Strava/Garmin tokens) moves into `data/users/<your id>/`.
3. Settings → **People** → **+ Add person** to add others. Give them their email and starting password.

Per person: workout history and streams, plans, profile (FTP, weight, phone alerts), weigh-ins, food, goals, Garmin API key and sign-in (Settings → Your Garmin account), linked health devices (Settings → Your devices, see devices.md), phone keys for the Pulse app, and Strava link.
Shared: routes, the server connections (admin only), and the Home Assistant health sensors (only people ticked "HA health data").

Roles: **admin** (manages people and connections), **coach** (sees their clients), **member**.

Sign-in uses an HttpOnly session cookie (90 days). Passwords are hashed with scrypt. 10 failed sign-ins per 15 minutes per address are allowed.
The `X-App-Key` header still works and acts as the first admin (used by the Pulse iPhone app).
Deleting a person moves their folder to `data/users/deleted-<id>-<time>` rather than erasing it.
