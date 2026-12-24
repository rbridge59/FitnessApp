// Read your own Garmin data through Garmin's official Personal API (pull only: activities and health data).
// You make a key at connect.garmin.com (Settings > Personal API token); it is swapped for a token that lasts up
// to 24 hours. Sending workouts and uploading activities isn't part of this API, so garmin.mjs still does those.
// Endpoints follow Garmin's own client: https://github.com/garmin/connect-personal-api-python
// Replies are returned in the shapes garmin.mjs gives, so the rest of the app doesn't care which one is used.
import { fitFromZip, activitySummary } from './garmin.mjs';

const BASE = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const RENEW_EARLY = 60 * 60_000;
const MAX_RANGE = 28; // days per request; Garmin's limits are 28 to 31 depending on the data

export const KEY_REJECTED = 'Garmin didn’t accept the API key. It may have expired or been deleted: make a new one in Garmin Connect and save it in Settings.';
const fail = (message, status) => Object.assign(new Error(message), { garminStatus: status });

/** When a token runs out (ms), from its own contents; an hour from now if it doesn't say. */
export function tokenExpiry(jwt, now = Date.now()) {
  try {
    const exp = Number(JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).exp);
    if (Number.isFinite(exp)) return exp * 1000;
  } catch { /* not readable */ }
  return now + RENEW_EARLY * 2;
}

/** One day from /v2/dailysummaries in the field names parseGarminDay (devices.mjs) reads. */
export function flatSummary(d) {
  return {
    totalSteps: d.movement?.steps?.value,
    activeKilocalories: d.calories?.burnedActive,
    moderateIntensityMinutes: d.intensityMinutes?.moderate,
    vigorousIntensityMinutes: d.intensityMinutes?.vigorous,
    restingHeartRate: d.heartRate?.restingValue,
    bodyBatteryMostRecentValue: d.bodyBattery?.latestValue,
    averageStressLevel: d.stress?.avgLevel,
    averageSpo2: d.pulseOx?.avgValue,
    avgWakingRespirationValue: d.respiration?.avgValue,
  };
}

/** Garmin's reference says kilograms but real replies have been seen in grams. Nobody weighs 1,000 kg. */
const grams = (w) => (w > 1000 ? w : w * 1000);

export function makeGarminApi({ key, fetchImpl = fetch, clock = Date.now }) {
  let token = null, pending = null, recent = { at: 0, list: [] };

  async function send(url, init) {
    try { return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(30_000) }); }
    catch (e) { throw fail(`Couldn’t reach Garmin (${e?.name === 'TimeoutError' ? 'it took too long' : 'connection problem'})`); }
  }
  async function newToken() {
    const res = await send(`${BASE}${TOKEN_PATH}`, { method: 'POST', headers: { Accept: '*/*', Authorization: `ApiKey ${key}` } });
    if (res.status === 401 || res.status === 403) throw fail(KEY_REJECTED, res.status);
    if (!res.ok) throw fail(res.status === 429 ? 'Garmin is limiting requests. Try again later.' : `Garmin didn’t give the app access (${res.status})`, res.status);
    const value = (await res.text()).trim(); // plain text, not JSON
    if (!value) throw fail('Garmin didn’t give the app access (empty reply)');
    token = { value, expiresAt: tokenExpiry(value, clock()) };
    return token;
  }
  /** Several requests at once share one token request. */
  const renew = () => (pending ??= newToken().finally(() => { pending = null; }));
  const getToken = async () => (token && token.expiresAt - clock() > RENEW_EARLY ? token : renew());

  async function get(path, params, accept = 'application/json') {
    const url = `${BASE}${path}${params ? `?${new URLSearchParams(params)}` : ''}`;
    const once = (t) => send(url, { headers: { Accept: accept, Authorization: `Bearer ${t.value}` } });
    const used = await getToken();
    let res = await once(used);
    if (res.status === 401) res = await once(token && token !== used ? token : await renew()); // ended early
    if (res.status === 401) throw fail(KEY_REJECTED, 401);
    if (res.status === 429) throw fail('Garmin is limiting requests. Try again later.', 429);
    if (!res.ok) throw fail(`Garmin didn’t send your data (${res.status})`, res.status);
    return res;
  }
  async function json(path, params) {
    const text = await (await get(path, params)).text();
    return text ? JSON.parse(text) : null;
  }
  /** Data a watch may not record. Only "nothing there" is skipped; a failed request must not look like an empty night. */
  const optional = (p) => p.catch((e) => { if ([400, 403, 404].includes(e.garminStatus)) return null; throw e; });

  return {
    /** Swap the key for a token, to check that Garmin accepts it. */
    async check() { await renew(); },
    async activities(start = 0, limit = 30) {
      return ((await json('/activitylist-service/activities/search/activities', { start, limit })) ?? []).map(activitySummary);
    },
    /** The latest activities for the dashboard, in the shape of Home Assistant's activity list. */
    async recentActivities() {
      if (clock() - recent.at < 5 * 60_000) return recent.list;
      const list = (await json('/activitylist-service/activities/search/activities', { start: 0, limit: 60 })) ?? [];
      recent = { at: clock(), list: list.map((a) => ({ ...a, activityType: a.activityType?.typeKey, startTimeLocal: a.startTimeGMT ? `${a.startTimeGMT.replace(' ', 'T')}Z` : a.startTimeLocal })) };
      return recent.list;
    },
    async activityFit(id) {
      const res = await get(`/download-service/files/activity/${id}`, null, 'application/zip, application/x-zip-compressed, application/octet-stream');
      return fitFromZip(Buffer.from(await res.arrayBuffer()));
    },
    /** All-day heart rate for a date: [[ms, bpm], …]. */
    async heartRate(date) {
      const r = await json('/wellness-service/wellness/dailyHeartRate', { date });
      const col = (name, or) => r?.heartRateValueDescriptors?.find((d) => d.key === name)?.index ?? or;
      const at = col('timestamp', 0), bpm = col('heartrate', 1);
      return (r?.heartRateValues ?? []).filter((v) => Array.isArray(v) && v[bpm] > 0)
        .map((v) => [typeof v[at] === 'string' ? Date.parse(v[at]) : Number(v[at]), Number(v[bpm])]).filter(([t]) => Number.isFinite(t));
    },
    /** Wellness data for a list of dates in order: [[date, { summary, sleep, hrv, weight }], …]. */
    async days(dates) {
      const out = [];
      for (let i = 0; i < dates.length; i += MAX_RANGE) {
        const part = dates.slice(i, i + MAX_RANGE), from = part[0], to = part[part.length - 1];
        const range = { startDate: from, endDate: to };
        const [summaries, sleeps, hrvs, weights] = await Promise.all([
          json('/usersummary-service/v2/dailysummaries', range),
          optional(json('/sleep-service/sleep/dailySleepSummariesByDate', range)),
          optional(json(`/hrv-service/hrv/daily/${from}/${to}`)),
          optional(json(`/weight-service/weight/range/${from}/${to}`, { includeAll: 'true' })),
        ]);
        for (const date of part) {
          const s = summaries?.data?.find((x) => x.calendarDate === date);
          const sleep = sleeps?.find((x) => x.calendarDate === date);
          const hrv = hrvs?.hrvSummaries?.find((x) => x.calendarDate === date);
          const w = weights?.dailyWeightSummaries?.find((x) => x.summaryDate === date)?.latestWeight;
          out.push([date, {
            summary: s && flatSummary(s), sleep: sleep && { dailySleepDTO: sleep }, hrv: hrv && { hrvSummary: hrv },
            weight: w?.weight ? { dateWeightList: [{ weight: grams(w.weight), bodyFat: w.bodyFat }] } : undefined,
          }]);
        }
      }
      return out;
    },
  };
}
