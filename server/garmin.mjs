// Upload FIT files to Garmin Connect (unofficial API, the same sign-in the Home Assistant garmin_connect
// integration uses). Signs in once with GARMIN_EMAIL / GARMIN_PASSWORD and keeps the tokens in the data
// folder; after that the password can be removed from .env. Accounts with two-step verification can't sign in this way.
import { writeFile, readFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import GarminConnectPkg from 'garmin-connect';

const GarminConnect = GarminConnectPkg.GarminConnect ?? GarminConnectPkg.default ?? GarminConnectPkg;

export function makeGarmin({ email, password, dataDir }) {
  const TOKENS = `${dataDir}/garmin_tokens.json`;
  let client = null, displayName = null;
  const loadTokens = async () => { try { return JSON.parse(await readFile(TOKENS, 'utf8')); } catch { return null; } };
  const saveTokens = async (gc) => { try { await writeFile(TOKENS, JSON.stringify(gc.exportToken())); } catch { /* not signed in */ } };

  async function getClient() {
    if (client) return client;
    const gc = new GarminConnect({ username: email || 'x', password: password || 'x' });
    const t = await loadTokens();
    if (t?.oauth1 && t?.oauth2) gc.loadToken(t.oauth1, t.oauth2);
    else {
      if (!email || !password) throw new Error('Garmin is not set up: add GARMIN_EMAIL and GARMIN_PASSWORD to .env');
      try { await gc.login(email, password); }
      catch (e) { throw new Error(`Garmin sign-in failed (${e?.response?.status ?? e.message}). Check the email and password; accounts with two-step verification are not supported.`); }
      await saveTokens(gc);
    }
    client = gc;
    return gc;
  }

  return {
    async status() { return { configured: Boolean((email && password) || (await loadTokens())), signedIn: Boolean(await loadTokens()) }; },
    async upload(fit, name) {
      const gc = await getClient();
      const dir = await mkdtemp(join(tmpdir(), 'gc-'));
      const file = join(dir, `${(name || 'activity').replace(/[^\w-]+/g, '_').slice(0, 60)}.fit`);
      try {
        await writeFile(file, fit);
        const r = await gc.uploadActivity(file, 'fit');
        await saveTokens(gc); // tokens may have been refreshed
        const res = r?.detailedImportResult ?? r;
        const ok = res?.successes?.[0]?.internalId;
        const fail = res?.failures?.[0]?.messages?.[0];
        if (fail && !ok) {
          if (fail.code === 202) return { duplicate: true, url: null, status: 'Garmin already has this activity.' };
          throw new Error(`Garmin rejected the file: ${fail.content ?? JSON.stringify(fail)}`);
        }
        return { duplicate: false, url: ok ? `https://connect.garmin.com/modern/activity/${ok}` : null, status: ok ? 'Uploaded' : 'Uploaded; Garmin is still processing it.' };
      } catch (e) {
        const st = e?.response?.status;
        if (st === 409) return { duplicate: true, url: null, status: 'Garmin already has this activity.' };
        if (st === 401 || st === 403) { client = null; await rm(TOKENS, { force: true }); throw new Error('Garmin sign-in expired. Try again; it will sign in afresh with the details in .env.'); }
        throw e;
      } finally { await rm(dir, { recursive: true, force: true }); }
    },
    /** Create a structured workout in Garmin Connect and, if a date is given, put it on the calendar (it syncs to the watch / Edge). */
    async sendWorkout(dto, date) {
      const gc = await getClient();
      try {
        const w = await gc.addWorkout(dto);
        const id = w?.workoutId;
        if (!id) throw new Error('Garmin did not return a workout id');
        if (date) await gc.post(`${gc.url.GC_API}/workout-service/schedule/${id}`, { date });
        await saveTokens(gc);
        return { id, url: `https://connect.garmin.com/modern/workout/${id}`, scheduled: Boolean(date) };
      } catch (e) {
        const st = e?.response?.status;
        if (st === 401 || st === 403) { client = null; await rm(TOKENS, { force: true }); throw new Error('Garmin sign-in expired. Try again.'); }
        throw new Error(`Garmin didn't accept the workout (${st ?? e.message})`);
      }
    },
    /** One day's wellness data (daily summary, sleep, HRV, weight) as Garmin returns it. Missing parts are left out. */
    async day(date) {
      const gc = await getClient();
      try {
        displayName ??= (await gc.getUserProfile())?.displayName;
        if (!displayName) throw new Error('Garmin did not return your profile');
        const api = gc.url.GC_API, soft = (p) => p.catch(() => undefined);
        const [summary, sleep, hrv, weight] = await Promise.all([
          gc.get(`${api}/usersummary-service/usersummary/daily/${encodeURIComponent(displayName)}`, { params: { calendarDate: date } }),
          soft(gc.get(`${api}/wellness-service/wellness/dailySleepData/${encodeURIComponent(displayName)}`, { params: { date, nonSleepBufferMinutes: 60 } })),
          soft(gc.get(`${api}/hrv-service/hrv/${date}`)),
          soft(gc.get(`${api}/weight-service/weight/dayview/${date}`)),
        ]);
        await saveTokens(gc);
        return { summary, sleep, hrv, weight };
      } catch (e) {
        const st = e?.response?.status;
        if (st === 401 || st === 403) { client = null; await rm(TOKENS, { force: true }); throw new Error('Garmin sign-in expired. Save your Garmin sign-in again.'); }
        throw new Error(`Garmin didn't send your data (${st ?? e.message})`);
      }
    },
    async signOut() { client = null; displayName = null; await rm(TOKENS, { force: true }); },
  };
}
