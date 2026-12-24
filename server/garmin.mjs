// Upload FIT files and send workouts to Garmin Connect, and read from it when there is no official API key
// (see garminapi.mjs). This is the unofficial API, the same sign-in the Home Assistant garmin_connect integration
// uses. Signs in once with GARMIN_EMAIL / GARMIN_PASSWORD and keeps the tokens in the data folder; after that the
// password can be removed from .env. Accounts with two-step verification can't sign in this way.
import { writeFile, readFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import GarminConnectPkg from 'garmin-connect';

const GarminConnect = GarminConnectPkg.GarminConnect ?? GarminConnectPkg.default ?? GarminConnectPkg;

/** First .fit file in a zip (Garmin's "original file" download), without a zip library. */
export function fitFromZip(buf) {
  if (buf.length >= 12 && buf.toString('latin1', 8, 12) === '.FIT') return buf; // already a bare FIT file
  let at = 0;
  while (at + 30 <= buf.length && buf.readUInt32LE(at) === 0x04034b50) {
    const method = buf.readUInt16LE(at + 8), flags = buf.readUInt16LE(at + 6);
    let size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26), extraLen = buf.readUInt16LE(at + 28);
    const name = buf.toString('utf8', at + 30, at + 30 + nameLen);
    const dataAt = at + 30 + nameLen + extraLen;
    if (flags & 8 && size === 0) {
      // Sizes are in the central directory; find this entry there.
      const cd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
      if (cd >= 0) size = buf.readUInt32LE(cd + 20);
    }
    const raw = buf.subarray(dataAt, dataAt + size);
    if (/\.fit$/i.test(name)) return method === 8 ? inflateRawSync(raw) : Buffer.from(raw);
    at = dataAt + size + (flags & 8 ? 16 : 0);
  }
  throw new Error('No FIT file in the download from Garmin');
}

/** One activity from Garmin's list, as the app uses it. */
export const activitySummary = (a) => ({
  id: a.activityId, name: a.activityName, type: a.activityType?.typeKey ?? '', start: a.startTimeGMT ? `${a.startTimeGMT.replace(' ', 'T')}Z` : null,
  distanceM: a.distance ?? 0, durationS: a.duration ?? 0, avgHr: a.averageHR ?? null, steps: a.steps ?? null, gps: Boolean(a.hasPolyline || a.startLatitude),
});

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

  async function call(fn) {
    const gc = await getClient();
    try { const r = await fn(gc); await saveTokens(gc); return r; }
    catch (e) {
      const st = e?.response?.status;
      if (st === 401 || st === 403) { client = null; await rm(TOKENS, { force: true }); throw new Error('Garmin sign-in expired. Try again; it will sign in afresh.'); }
      throw new Error(`Garmin Connect didn't answer (${st ?? e.message})`);
    }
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
    /** Recent activities on Garmin Connect (outdoor ones are the ones with GPS). */
    async activities(start = 0, limit = 30) {
      const list = await call((gc) => gc.getActivities(start, limit));
      return (list ?? []).map(activitySummary);
    },
    /** The activity's original FIT file, as recorded by the watch (heart rate, cadence, GPS…). */
    async activityFit(id) {
      const zip = await call((gc) => gc.client.get(`${gc.url.DOWNLOAD_ZIP}${id}`, { responseType: 'arraybuffer' }));
      return fitFromZip(Buffer.from(zip));
    },
    /** All-day heart rate for a date (the watch's reading every couple of minutes): [[ms, bpm], …]. */
    async heartRate(date) {
      const r = await call((gc) => gc.getHeartRate(new Date(`${date}T12:00:00Z`)));
      return (r?.heartRateValues ?? []).filter((v) => Array.isArray(v) && v[1] > 0);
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
    /** Wellness data for a list of dates: [[date, day], …]. */
    async days(dates) {
      const out = [];
      for (const date of dates) out.push([date, await this.day(date)]);
      return out;
    },
    async signOut() { client = null; displayName = null; await rm(TOKENS, { force: true }); },
  };
}
