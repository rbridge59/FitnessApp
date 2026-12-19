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

## Voice PT (coach in your headphones)

Tick **🎧 Voice PT** at the top of a PT session (web) or in **More › Strength sessions** (iPhone). The coach talks you through the whole session:

- **Brief**: today's session, how many exercises and sets, roughly how long.
- **Each exercise**: name, sets and target ("3 sets of 8 reps at 62 and a half kilos"), the plates for your gym ("20 kilos barbell plus 20 each side") and a form cue from the exercise library. New exercises are introduced during the rest before them so you can set up.
- **Each set**: "Set 2 of 3", a second form cue, "Last set, make it count!" on the final one.
- **After a set**: praise, or a calm word after a missed set and the new lighter weight; records are called out.
- **Rest**: halfway on long rests, "10 seconds, get ready for rows", then 3, 2, 1 and straight into the next set.
- **Holds** (planks etc., reps like `45s`): **▶ Start hold** counts it down and ticks the set off.
- **Count my reps** (web option): ▶ Count says each rep at a steady tempo (2-5 s a rep), "One more, push!" near the end.
- **Wrap-up**: sets, minutes, kilos lifted, records, missed sets.

Options: coach style (Calm, Upbeat, Tough love), full coaching or just the essentials, voice and speed (web), and **Personal lines from the AI coach**: with `ANTHROPIC_API_KEY` set, the server (`POST /api/pt/voice`, `voiceCoachLines` in `server/ai.mjs`) writes the opening brief, two form cues per exercise and the sign-off from today's targets and last session. Without the key (or if it takes more than 8 seconds) the built-in lines are used.

**Hands-free** (web, Chrome/Edge/Safari): say "done", "missed", "skip", "more time", "repeat", "what's next" or "start". The microphone ignores the coach's own voice.

**Headphones and music**: the voice plays over your music. On the iPhone app, music dips while the coach talks and comes back up after, and "Keep talking when the phone is locked" keeps Pulse awake with a silent sound so rest cues still play with the phone in your pocket. In a web browser, a locked phone stops the page, so keep the screen on (the session already asks for that) or use the iPhone app.

Code: `src/coach/voicePt.ts` (the script, tested in `src/__tests__/voicePt.test.ts`), `src/coach/speaker.ts`, `src/pt/VoiceCoach.tsx`, `apple/iOS/VoiceCoach.swift`.
