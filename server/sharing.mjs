// Family sharing: each person chooses who may see (or also log) each part of their data.
// A grant lives in the owner's folder (sharing.json). The web app sends "X-View-As: <owner id>" and the
// server answers as the owner, but only for the parts that owner shared, and only read-only unless they
// allowed logging. Settings, connections, devices and sharing itself are never reachable this way.

export const CATEGORIES = {
  workouts: { label: 'Workouts and plans', text: 'History, PT sessions, My week and plans' },
  health: { label: 'Health and sleep', text: 'Recovery, sleep, heart rate, steps and the dashboard' },
  body: { label: 'Body and weight', text: 'Weigh-ins, body goal, goals and progress photos' },
  food: { label: 'Food and drink', text: 'Food log, meals, water and fasting' },
  mood: { label: 'Mood', text: 'Daily mood, stress and energy' },
  meds: { label: 'Medicines', text: 'What they take and whether doses were taken' },
  doctor: { label: 'Doctor and blood tests', text: 'Blood test results, medical history and health reports' },
  cycle: { label: 'Cycle', text: 'Periods and predictions' },
};
export const LEVELS = ['view', 'log'];

const PATHS = [
  [/^\/api\/(activity\/(workouts|stream)|pt($|\/)|weekplan($|\/report$)|plans$|rowing$)/, 'workouts'],
  [/^\/api\/(hass\/|insights$|dashboard($|\/prefs$))/, 'health'],
  [/^\/api\/(body$|bodygoal$|photos($|\/)|goals$)/, 'body'],
  [/^\/api\/(log\/(food|habit)$|food\/|fasting($|\/))/, 'food'],
  [/^\/api\/log\/mood$/, 'mood'],
  [/^\/api\/meds($|\/)/, 'meds'],
  [/^\/api\/doctor($|\/)/, 'doctor'],
  [/^\/api\/cycle($|\/)/, 'cycle'],
];
/** Paths anyone you share with may read whatever you shared (the pages need them to draw). */
const ALWAYS_READ = /^\/api\/(profile|features)$/;

export function categoryFor(path) { for (const [re, c] of PATHS) if (re.test(path)) return c; return null; }

export function cleanPerms(p) {
  return Object.fromEntries(Object.entries(p ?? {}).filter(([k, v]) => CATEGORIES[k] && LEVELS.includes(v)));
}

/** May this grant do `method` on `path`? */
export function allowed(perms, path, method) {
  if (!perms || !Object.keys(perms).length) return false;
  if (ALWAYS_READ.test(path)) return method === 'GET';
  const c = categoryFor(path);
  if (!c || !perms[c]) return false;
  if (method === 'GET') return true;
  // Logging on someone's behalf: adding and removing entries, but never AI calls that cost them money.
  if (/^\/api\/(doctor\/(report|chat|labs\/read)|food\/(photo|label)|insights\/ai|weekplan\/ai)$/.test(path)) return false;
  return perms[c] === 'log';
}

/** The grant `owner` gave `viewer`, from the owner's sharing document. */
export const grantFor = (sharing, viewerId) => (sharing?.grants ?? []).find((g) => g.to === viewerId)?.perms ?? null;

export function setGrant(sharing, to, perms, now = new Date().toISOString()) {
  const clean = cleanPerms(perms);
  const rest = (sharing?.grants ?? []).filter((g) => g.to !== to);
  return { grants: Object.keys(clean).length ? [...rest, { to, perms: clean, at: now }] : rest };
}
