# PT sessions and coaching

**PT sessions** (#/pt, Home tile): choose one of three built-in programmes (Full-body foundations, Upper/lower strength, Dumbbell & bench at home), build your own, or paste a plan as text. Start a session to log every set (reps and kg). Mark a set **Done** or **Missed**: a missed set starts a longer recovery rest and drops the next set's weight by about 10%. Weights for next time come from the last session (+2.5 kg when every set hit the top of the range). Sessions also go into History as strength workouts. Notes go to your coach.

**Coach** (#/coach, admins and coaches): client list with plan, last session, sessions this week, missed-set % (last 10 sessions; 20%+ highlighted) and latest note. Open a client to tailor or replace their plan (builder or paste), see every logged set, and message them.

Set someone's coach in Settings → People. Data: `data/users/<id>/pt.json` (plan, logs, notes). Code: `src/pt/programme.ts` (programmes, parser, progression), `src/PtPage.tsx`, `src/CoachPage.tsx`, server `/api/pt*` and `/api/coach/*`.

Paste format: one heading per day ("Day 1 - Push", "Legs:", "## Upper"), then lines like `Bench press 4x8 @ 60kg rest 90`, `Squat: 3 sets of 10-12, 2 min rest`, `Plank 3x45s`, `Lunges 3x10 each leg`, `Curl 3x12 @ 25lb`. Unread lines are listed so you can add them by hand.
