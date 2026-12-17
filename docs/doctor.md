# Doctor (#/doctor): blood tests, health review, health assistant

A virtual-doctor style section modelled on preventive-health memberships (e.g. Arc): your tests, wearables and history in one place, with a review and a plan. Unlike those services there is **no real clinician**: it's an AI health assistant that explains and flags, and points you to your GP / NHS 111 / 999. It never diagnoses or tells you to change prescribed medicine.

Needs `ANTHROPIC_API_KEY` (Settings > Connections) for reading reports, the review and chat. Typing results in and keeping your history work without it.

## Tabs
- **Overview:** "Write my health review": blood tests + Garmin/Withings/Apple Health averages (14 days) + training (28 days) + food log + medical history -> areas marked *needs action / keep an eye on / looking good* with the numbers behind them, a plan (exercise, nutrition, sleep, lifestyle, supplements to discuss), questions for your GP, what to re-test and when, and what data is missing. Also lists flagged markers from the latest test.
- **Blood tests:** upload a lab PDF (Medichecks, Thriva, Randox, NHS App export…) or photos of the pages. Every result, unit and reference range is read out for you to check and correct before saving. Or type results in. All markers with a trend line across tests and % change since last time.
- **Ask:** chat that knows your data. Emergency wording (chest pain, stroke signs, trouble breathing, collapse, severe allergic reaction, self-harm) is answered by the server straight away with 999 / A&E / Samaritans advice, without the AI.
- **My history:** conditions, medicines, supplements, allergies, family history, lifestyle, goals.

## Data
Per person, in `data/users/<id>/`: `labs.json`, `medical.json`, `doctor-report.json`, `doctor-chat.json`. Coaches can't see them. Only a summary (averages, results, history text) is sent to the Claude API when you ask for a review or a question.

## API
`GET /api/doctor` · `POST /api/doctor/labs/read` (files: PDF/images, base64) · `POST /api/doctor/labs` · `PUT|DELETE /api/doctor/labs/:id` · `PUT /api/doctor/medical` · `POST /api/doctor/report` · `POST|DELETE /api/doctor/chat`. Code: `server/labs.mjs` (pure helpers, tested in `src/__tests__/doctor.test.ts`), `server/ai.mjs`, `src/DoctorPage.tsx`.
