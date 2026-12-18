# Feature switches and the SparkyFitness gap list

Added December 2026 after comparing Pulse with SparkyFitness. SparkyFitness's licence is
non-commercial, so none of its code is used here: everything below is written from scratch.

## Feature switches

**Settings > Features** on the website (and **More > Features on and off** on the iPhone) has a switch
for every part of the app: Bike, Treadmill, Rower, Darts, Doctor, Food, Fasting, Medicines, Cycle
tracking, Family sharing, the Claude connection and so on. Switches are per person and stored on the
server (`features.json` in each person's folder), so one change hides the page on the website, the
iPhone tabs and More rows, and the watch pages. A switched-off feature's API also refuses requests
(403), so the Claude connection and shared viewers can't reach it either. Cycle tracking starts off.

## 1. Food search, saved meals, recipes and micronutrients

- **Food > Search** looks through your own past foods, USDA FoodData Central (plain foods such as
  "banana") and Open Food Facts (packaged food, UK products first). If one database is down the others
  still answer.
- USDA works without a key at a low rate. For more, get a free key at api.data.gov and add it in
  **Settings > Connections > USDA FoodData Central API key**.
- **Meals and recipes**: save a usual meal from any meal group ("Save as a meal"), build one from
  search, or paste a recipe web address. Pages with recipe nutrition (most big recipe sites) import
  exactly; otherwise Claude estimates from the ingredients (needs `ANTHROPIC_API_KEY`). Log a meal in
  one tap, or a recipe by the serving.
- **Vitamins and minerals**: fibre, sugars, saturated fat, salt, potassium, calcium, iron, magnesium,
  zinc, vitamins A, C, D, B12 and folate, against UK reference intakes. Only foods that came with that
  data count, and the panel says how much of the day it covers.

## 2. Medicines and supplements

`#/meds` (website), **More > Medicines** (iPhone), and a watch page with a Take button. Set times,
days, stock and how many per dose; Pulse counts stock down, warns when it's low, and shows 30-day
adherence. Reminders: the iPhone schedules local notifications (work with no signal), and the server
also sends Home Assistant alerts if phone alerts are on.

## 3. Fasting timer

`#/fasting`, **More > Fasting**, a watch page, a Home/Lock Screen widget and a watch face complication.
Presets 13:11 to 36 hours, "I started earlier", stages, streak and history. The server alerts you when
you reach the target (respecting quiet hours).

## 4. Two-step sign-in and passkeys

**Settings > Sign-in security** (needs accounts). Two-step uses any authenticator app (Google
Authenticator, 1Password, Apple Passwords) and gives 10 one-use recovery codes. Passkeys use Face ID,
Touch ID or Windows Hello. Passkeys only work on the real address (`PUBLIC_URL`, e.g.
https://fitness.russellbridge.co.uk), not the LAN IP. An admin can reset someone's two-step in
**Settings > Accounts** if they lose their phone.

## 5. Claude connection (MCP)

**Settings > Claude connection > Create a Claude connection** gives a private URL like
`https://fitness.russellbridge.co.uk/api/mcp/<key>`. In Claude: **Settings > Connectors > Add custom
connector**, paste it. Claude can then read your overview, workouts, health metrics, food, medicines,
blood tests and plan, and log food, drinks, mood, weight, medicine doses and fasts. Each tool follows
your feature switches. To cut Claude off, remove the "Claude" key under Settings > Your devices > Phone keys.

## 6. Family sharing

**Settings > Family sharing > Open Family** (needs accounts). For each person pick, per area (workouts, health, body,
food, mood, medicines, doctor, cycle), **Off**, **See** or **See and log**. They open **Family** and pick
you under "Shared with you"; a banner shows whose data they're viewing. Viewers can never change your settings,
use AI features on your account, or see anything you didn't tick.

## 7. More wearables

**Settings > More wearables**. Each person links their own:

| Service | What comes in | Admin setup |
| --- | --- | --- |
| Oura | sleep, sleep score, HRV, resting HR, readiness, steps | Make an app at cloud.ouraring.com/oauth/applications, redirect `https://<your site>/api/oura/callback`; add client ID and secret in Settings > Connections |
| Fitbit | resting HR, sleep, steps, weight, body fat | dev.fitbit.com, app type Personal, redirect `https://<your site>/api/fitbit/callback` |
| Polar | sleep, sleep score, nightly HRV and HR | admin.polaraccesslink.com, redirect `https://<your site>/api/polar/callback` |
| Intervals.icu | resting HR, HRV, sleep, weight, readiness | none: each person pastes their API key (intervals.icu > Settings > Developer) |
| Hevy | strength workouts | none: Hevy Pro API key from hevy.com/settings?developer |

These feed the same Recovery/Sleep scores as Garmin and Withings (they're used when those are missing).
Sync runs every 2 hours and on **Sync now**. Not done: COROS (no public API for individuals), and
native Android/Wear OS apps (the website works on Android phones; Health Connect would need a native
app).

## 8. Cycle tracking and languages

- **Cycle** (switch it on first): log period days, flow and symptoms; predictions for the next period
  and fertile window from your last six cycles, the current phase with training notes, and which
  symptoms tend to come in which phase. Not a contraceptive.
- **Language** (Settings): 16 languages including Welsh, Polish, Punjabi and Urdu. Claude translates
  the screens the first time each one is seen and the server caches it for everyone, so it needs
  `ANTHROPIC_API_KEY`. Numbers and units aren't translated.

## iPhone and watch

Feature switches, fasting (with widget and complication), medicines (with local reminders) and food
search/saved meals are in the Pulse app. The watch complication is a new Xcode target
(`PulseWatchWidgets`): run `xcodegen` again before building. Two-step, passkeys, family sharing,
wearables, cycle tracking and languages are website-only for now.

## After updating the server

`update.sh` rebuilds the image, which installs the new server package (`@simplewebauthn/server`).
Nothing else is needed; all new data lives in each person's folder.
