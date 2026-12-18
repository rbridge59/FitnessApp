# PT sessions and coaching

**PT sessions** (#/pt, Home tile): choose one of three built-in programmes (Full-body foundations, Upper/lower strength, Dumbbell & bench at home), build your own, or paste a plan as text. Start a session to log every set (reps and kg). Mark a set **Done** or **Missed**: a missed set starts a longer recovery rest and drops the next set's weight by about 10%. Weights for next time come from the last session (+2.5 kg when every set hit the top of the range). Sessions also go into History as strength workouts. Notes go to your coach.

**Coach** (#/coach, admins and coaches): client list with plan, last session, sessions this week, missed-set % (last 10 sessions; 20%+ highlighted) and latest note. Open a client to tailor or replace their plan (builder or paste), see every logged set, and message them.

Set someone's coach in Settings → People. Data: `data/users/<id>/pt.json` (plan, logs, notes). Code: `src/pt/programme.ts` (programmes, parser, progression), `src/PtPage.tsx`, `src/CoachPage.tsx`, server `/api/pt*` and `/api/coach/*`.

Paste format: one heading per day ("Day 1 - Push", "Legs:", "## Upper"), then lines like `Bench press 4x8 @ 60kg rest 90`, `Squat: 3 sets of 10-12, 2 min rest`, `Plank 3x45s`, `Lunges 3x10 each leg`, `Curl 3x12 @ 25lb`. Unread lines are listed so you can add them by hand.


## Strength extras (Dec 2026)

- **Targets that explain themselves** (`src/pt/progress.ts`): double progression for a rep range (add reps until every set hits the top, then add load and drop to the bottom), linear for a fixed number, reps-only for bodyweight and holds. Missed sets never add load; three sessions stuck at the same weight trigger a 10% deload. Each exercise can set its own rule (Plan editor › Progression).
- **Plate maths and gyms** (`src/pt/plates.ts`, PT › My gyms): plates (pairs owned), barbell / EZ / trap / Smith bar weights, dumbbells and machine stacks per gym. Targets round to what you can load there; barbell sets show the plates per side. "I'm here now" saves the gym's location so a session started there picks it.
- **Backup exercises**: Plan editor › Backup. In a session, "Machine taken?" swaps it in with the same sets and reps; without a backup, "Swap exercise" suggests moves for the same main muscle from the library. Logged with `swappedFrom`.
- **Effort**: RPE or reps in reserve per set (stored as RPE). **Records** pop up during a session. **Live volume** next to the progress bar.
- **Progress** tab: estimated 1RM curve per exercise (Epley, sets up to 12 reps), best and latest, lifts as % of body weight, total ever lifted.
- **Muscle map** tab: sets per muscle in 7 days (main muscle 1, helpers 0.5), recovering (72 h), untrained 10+ days.
- **Import** tab: Strong and Hevy CSV exports into the PT log and History (same start time is skipped). Warm-up sets are kept but not counted.
- **Exercise library**: 33 Pulse guides plus 871 exercises from the public-domain Free Exercise DB (`public/exdb/exercises.json`, photos proxied and cached by the server at `/api/exdb/img/<id>/<n>.jpg` in `DATA_DIR/exdb-img`).
- **Body** page (#/body): weight from the scale, manual entries and Home Assistant (Withings/Garmin/Apple), 7-day average, goal line or hold band, 4-week rate and an ETA; progress photos (front/side/back, resized on the device, stored in `data/users/<id>/photos/`) with a before/after slider.
- **iPhone and Watch**: see `apple/README.md` (Watch strength logging, Live Activity, widgets).
