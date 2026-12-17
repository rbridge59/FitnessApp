# Challenges and exercise library

## Challenges (#/challenges)
Needs accounts (Settings > Accounts). Anyone signed in can start a challenge, join or leave one, and cheer other members (👏, once a day per person).

- **Measures:** cycling, running/walking, rowing or total distance; training minutes; number of workouts; weight lifted; climbing.
- **Target** is optional. With one, everyone races to reach it (progress bars, ✅ when done). Without, the highest total at the end wins.
- Totals are worked out from each member's saved workouts in the date range, so nothing has to be entered by hand.
- **Privacy:** only members' totals for that challenge's measure are shown. People who haven't joined share nothing.
- Stored in `DATA_DIR/challenges.json` (shared by all accounts). Finished challenges stay listed for 60 days. The creator or an admin can delete one.

API: `GET /api/challenges`, `POST /api/challenges` `{ name, metric, target, start, end, note }`, `POST /api/challenges/:id/join|leave`, `POST /api/challenges/:id/cheer` `{ to }`, `DELETE /api/challenges/:id`.

## Exercise library (#/exercises)
Every move in the built-in PT programmes and the camera trainer: muscles, kit, level, step-by-step how-to, common mistakes, easier/harder versions and an animated figure showing the movement. "Watch a video" opens a YouTube search for the exercise. In a PT session, **How to ▸** next to each exercise opens the same card in place. Data: `src/library/exercises.ts`; demo poses: `src/library/ExerciseDemo.tsx`.
