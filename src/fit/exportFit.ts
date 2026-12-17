import { Encoder, Profile } from '@garmin/fitsdk';

export interface Sample {
  time: Date;
  power?: number;
  cadence?: number;
  heartRate?: number;
  speed: number;     // m/s
  distance: number;  // m
  altitude: number;  // m
  lat?: number;
  lon?: number;
  /** Steps so far in the session (walks and runs). */
  steps?: number;
}

const toSemicircles = (deg: number) => Math.round(deg * (2 ** 31 / 180));

/** Encode recorded samples as a FIT activity file that Garmin Connect, Strava etc. accept. */
export function encodeActivity(samples: Sample[], sport: 'cycling' | 'running' | 'rowing' | 'walking' = 'cycling', outdoor = false): Uint8Array {
  if (samples.length === 0) throw new Error('Nothing recorded yet');
  const start = samples[0].time;
  const end = samples[samples.length - 1].time;
  const elapsed = (end.getTime() - start.getTime()) / 1000;
  const last = samples[samples.length - 1];
  const avg = (k: 'power' | 'cadence' | 'heartRate') => {
    const v = samples.map((s) => s[k]).filter((x): x is number => x !== undefined);
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : undefined;
  };
  const max = (k: 'power' | 'heartRate') => {
    const v = samples.map((s) => s[k]).filter((x): x is number => x !== undefined);
    return v.length ? Math.max(...v) : undefined;
  };

  const enc = new Encoder();
  // The SDK's typings are strict per message type; our plain objects match the FIT profile field names.
  const put = (num: number, m: Record<string, unknown>) => enc.onMesg(num as never, m as never);
  put(Profile.MesgNum.FILE_ID, { manufacturer: 'development', product: 1, type: 'activity', timeCreated: start, serialNumber: 1234 });
  put(Profile.MesgNum.EVENT, { timestamp: start, event: 'timer', eventType: 'start' });
  for (const s of samples) {
    const rec: Record<string, unknown> = {
      timestamp: s.time, distance: s.distance, speed: s.speed, altitude: s.altitude,
    };
    if (s.power !== undefined) rec.power = s.power;
    if (s.cadence !== undefined) rec.cadence = Math.round(s.cadence);
    if (s.heartRate !== undefined) rec.heartRate = s.heartRate;
    if (s.lat !== undefined && s.lon !== undefined) { rec.positionLat = toSemicircles(s.lat); rec.positionLong = toSemicircles(s.lon); }
    put(Profile.MesgNum.RECORD, rec);
  }
  put(Profile.MesgNum.EVENT, { timestamp: end, event: 'timer', eventType: 'stopAll' });
  const summary = {
    timestamp: end, startTime: start, totalElapsedTime: elapsed, totalTimerTime: elapsed,
    totalDistance: last.distance, avgPower: avg('power'), maxPower: max('power'),
    avgHeartRate: avg('heartRate'), maxHeartRate: max('heartRate'), avgCadence: avg('cadence'),
    sport, subSport: outdoor ? (sport === 'cycling' ? 'road' : 'generic') : sport === 'cycling' ? 'virtualActivity' : sport === 'rowing' ? 'indoorRowing' : sport === 'walking' ? 'indoorWalking' : 'treadmill',
  };
  put(Profile.MesgNum.LAP, { ...summary, messageIndex: 0 });
  put(Profile.MesgNum.SESSION, { ...summary, messageIndex: 0, firstLapIndex: 0, numLaps: 1 });
  put(Profile.MesgNum.ACTIVITY, { timestamp: end, numSessions: 1, totalTimerTime: elapsed, type: 'manual', event: 'activity', eventType: 'stop', localTimestamp: Math.round(end.getTime() / 1000) - 631065600 });
  return enc.close();
}
