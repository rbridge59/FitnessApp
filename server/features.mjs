// Feature switches: every part of the app can be turned on or off per person in Settings > Features.
// Hidden features drop out of the menu, the home screen, the Pulse iPhone and Watch apps and the
// Claude connection. Nothing is deleted when a feature is turned off.

/** id -> label, group, one-line description, and whether it is on for a new person. */
export const FEATURES = [
  // Training
  { id: 'bike', group: 'Training', label: 'Bike', text: 'KICKR rides on real-world routes in 3D', on: true },
  { id: 'treadmill', group: 'Training', label: 'Treadmill', text: 'Walk and run workouts that set speed and incline', on: true },
  { id: 'rower', group: 'Training', label: 'Rower', text: 'Rowing workouts, courses and the Concept2 Logbook', on: true },
  { id: 'outdoor', group: 'Training', label: 'Outdoor', text: 'GPS walks, runs and rides on your phone or watch', on: true },
  { id: 'week', group: 'Training', label: 'My week', text: 'A weekly plan built around your days', on: true },
  { id: 'plans', group: 'Training', label: 'Plans', text: 'Stamina 10 and Walk to 5K', on: true },
  { id: 'history', group: 'Training', label: 'History', text: 'Saved sessions, maps and .FIT files', on: true },
  { id: 'duel', group: 'Training', label: 'Duel', text: 'Bike against treadmill on one screen', on: true },
  { id: 'pt', group: 'Training', label: 'PT sessions', text: 'Strength plans, set logging and records', on: true },
  { id: 'exercises', group: 'Training', label: 'Exercise library', text: 'How-to guides for about 900 exercises', on: true },
  { id: 'trainer', group: 'Training', label: 'Camera trainer', text: 'Counts reps and checks form with the camera', on: true },
  { id: 'challenges', group: 'Training', label: 'Challenges', text: 'Leaderboards with friends and family', on: true },
  { id: 'darts', group: 'Training', label: 'Darts', text: 'Camera scoring for 501, Cricket and more', on: true },
  // Health
  { id: 'dashboard', group: 'Health', label: '2027 dashboard', text: 'Everything on one screen', on: true },
  { id: 'health', group: 'Health', label: 'Health', text: 'Recovery, strain, sleep, vitals and mood', on: true },
  { id: 'body', group: 'Health', label: 'Body', text: 'Weight goal line and progress photos', on: true },
  { id: 'doctor', group: 'Health', label: 'Doctor', text: 'Blood tests, AI health review and questions', on: true },
  { id: 'meds', group: 'Health', label: 'Medicines and supplements', text: 'Doses, reminders and stock', on: true },
  { id: 'cycle', group: 'Health', label: 'Cycle tracking', text: 'Periods, predictions and training by phase', on: false },
  { id: 'mood', group: 'Health', label: 'Mood check-in', text: 'Daily mood, stress and energy', on: true },
  // Food
  { id: 'food', group: 'Food', label: 'Food log', text: 'Calories and macros by barcode, photo, search or meal', on: true },
  { id: 'micros', group: 'Food', label: 'Vitamins and minerals', text: 'Fibre, salt, sugar and micronutrients against UK guidance', on: true },
  { id: 'recipes', group: 'Food', label: 'Saved meals and recipes', text: 'Log a usual meal or a recipe portion in one tap', on: true },
  { id: 'water', group: 'Food', label: 'Water, caffeine and alcohol', text: 'Quick drink logging', on: true },
  { id: 'fasting', group: 'Food', label: 'Fasting timer', text: '16:8 and other fasts, on the phone and watch', on: true },
  { id: 'scan', group: 'Food', label: 'Processed check', text: 'How processed a food is, with swaps', on: true },
  // Connections and extras
  { id: 'sharing', group: 'People and connections', label: 'Family sharing', text: 'Let people you choose see or log parts of your data', on: true },
  { id: 'mcp', group: 'People and connections', label: 'Claude connection', text: 'Ask Claude about your data or log things by chat', on: true },
  { id: 'wearables', group: 'People and connections', label: 'More wearables', text: 'Oura, Fitbit, Polar, Intervals.icu and Hevy', on: true },
  { id: 'strava', group: 'People and connections', label: 'Strava', text: 'Upload rides and runs to Strava', on: true },
  { id: 'alerts', group: 'People and connections', label: 'Phone alerts', text: 'Alerts through Home Assistant', on: true },
  { id: 'ai', group: 'People and connections', label: 'AI features', text: 'Weekly review, meal photos and plan changes by text', on: true },
  { id: 'voice', group: 'People and connections', label: 'Voice commands', text: 'Say "next" or "faster" during workouts', on: true },
  { id: 'languages', group: 'People and connections', label: 'Other languages', text: 'Show the app in another language', on: true },
];
const IDS = new Set(FEATURES.map((f) => f.id));
export const DEFAULTS = Object.fromEntries(FEATURES.map((f) => [f.id, f.on]));

/** Stored switches merged over the defaults; unknown keys are dropped. */
export function resolveFeatures(stored) {
  const out = { ...DEFAULTS };
  for (const [k, v] of Object.entries(stored ?? {})) if (IDS.has(k) && typeof v === 'boolean') out[k] = v;
  return out;
}
export const cleanFeatures = (body) => Object.fromEntries(Object.entries(body ?? {}).filter(([k, v]) => IDS.has(k) && typeof v === 'boolean'));

/** API paths that belong to a feature: a switched-off feature's API refuses requests (so the Claude connection and watch obey it too). */
const PATH_FEATURE = [
  [/^\/api\/meds/, 'meds'], [/^\/api\/fasting/, 'fasting'], [/^\/api\/cycle/, 'cycle'],
  [/^\/api\/food\/(meals|recipes|recipe-import)/, 'recipes'], [/^\/api\/doctor/, 'doctor'], [/^\/api\/sharing/, 'sharing'],
  [/^\/api\/(oura|fitbit|polar|intervals|hevy)\//, 'wearables'], [/^\/api\/translate/, 'languages'],
];
export function featureForPath(path) { for (const [re, id] of PATH_FEATURE) if (re.test(path)) return id; return null; }
