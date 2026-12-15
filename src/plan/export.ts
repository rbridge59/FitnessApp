// Sending planned sessions to devices: Garmin Connect workouts (synced to watch / Edge), .FIT workout
// files (copy to a Garmin device or open in other apps) and a calendar (.ics) of the plan.
import { Encoder, Profile } from '@garmin/fitsdk';
import type { Planned } from './weekPlan';
import { api } from '../api';

export interface Target { label: string; seconds: number; kind: 'warmup' | 'active' | 'rest' | 'cooldown'; watts?: [number, number]; ms?: [number, number]; spm?: number; incline?: number }

const kindOf = (label: string, i: number, n: number): Target['kind'] => (i === 0 && /warm/i.test(label) ? 'warmup' : i === n - 1 && /cool/i.test(label) ? 'cooldown' : /recover|easy|jog|walk|rest/i.test(label) ? 'rest' : 'active');

/** The session as a list of timed steps with targets in real units. */
export function stepsOf(p: Planned, z: { ftp: number; split2kS?: number }): Target[] {
  if (p.bike) {
    if (p.bike.ramp) return Array.from({ length: 25 }, (_, i) => ({ label: `Ramp ${100 + i * 20} W`, seconds: 60, kind: 'active', watts: [95 + i * 20, 105 + i * 20] }));
    const n = p.bike.intervals.length;
    return p.bike.intervals.map((iv, i) => { const w = Math.round((((iv.pct + (iv.pctEnd ?? iv.pct)) / 2) * z.ftp) / 100); return { label: iv.label, seconds: iv.seconds, kind: kindOf(iv.label, i, n), watts: [Math.round(w * 0.95), Math.round(w * 1.05)] }; });
  }
  if (p.run) { const n = p.run.steps.length; return p.run.steps.map((s, i) => ({ label: s.label, seconds: Math.round(s.minutes * 60), kind: kindOf(s.label, i, n), ms: [(s.speedKmh - 0.3) / 3.6, (s.speedKmh + 0.3) / 3.6], incline: s.inclinePct })); }
  if (p.row) { const split = z.split2kS ?? 125, n = p.row.steps.length; return p.row.steps.map((s, i) => { const sp = (split * s.splitPct) / 100; return { label: s.label, seconds: s.seconds, kind: kindOf(s.label, i, n), ms: [500 / (sp + 2), 500 / (sp - 2)], spm: s.spm }; }); }
  return [{ label: 'Strength session', seconds: p.minutes * 60, kind: 'active' }];
}

// ---- Garmin Connect workout (workout-service JSON) ----
const SPORT = { bike: { sportTypeId: 2, sportTypeKey: 'cycling' }, run: { sportTypeId: 1, sportTypeKey: 'running' }, row: { sportTypeId: 3, sportTypeKey: 'other' }, strength: { sportTypeId: 5, sportTypeKey: 'strength_training' } } as const;
const STEP = { warmup: { stepTypeId: 1, stepTypeKey: 'warmup' }, cooldown: { stepTypeId: 2, stepTypeKey: 'cooldown' }, active: { stepTypeId: 3, stepTypeKey: 'interval' }, rest: { stepTypeId: 4, stepTypeKey: 'recovery' } } as const;

export function garminWorkout(p: Planned, z: { ftp: number; split2kS?: number }) {
  const steps = stepsOf(p, z);
  const sport = SPORT[p.machine];
  return {
    workoutName: `${p.title} (${p.date})`.slice(0, 60), description: `${p.description} From the fitness app.`.slice(0, 500), sportType: sport,
    workoutSegments: [{
      segmentOrder: 1, sportType: sport,
      workoutSteps: steps.map((s, i) => ({
        type: 'ExecutableStepDTO', stepOrder: i + 1, stepType: STEP[s.kind], description: s.label,
        endCondition: { conditionTypeId: 2, conditionTypeKey: 'time' }, endConditionValue: s.seconds,
        ...(s.watts ? { targetType: { workoutTargetTypeId: 2, workoutTargetTypeKey: 'power.zone' }, targetValueOne: s.watts[0], targetValueTwo: s.watts[1] }
          : s.ms && p.machine === 'run' ? { targetType: { workoutTargetTypeId: 6, workoutTargetTypeKey: 'pace.zone' }, targetValueOne: +s.ms[0].toFixed(3), targetValueTwo: +s.ms[1].toFixed(3) }
          : { targetType: { workoutTargetTypeId: 1, workoutTargetTypeKey: 'no.target' } }),
      })),
    }],
  };
}

export const sendToGarmin = (p: Planned, z: { ftp: number; split2kS?: number }) =>
  api<{ id: number; url: string; scheduled: boolean }>('/api/garmin/workout', { method: 'POST', body: { workout: garminWorkout(p, z), date: p.date } });

// ---- .FIT workout file ----
export function fitWorkout(p: Planned, z: { ftp: number; split2kS?: number }): Uint8Array {
  const steps = stepsOf(p, z);
  const enc = new Encoder();
  const put = (num: number, m: Record<string, unknown>) => enc.onMesg(num as never, m as never);
  const sport = p.machine === 'bike' ? 'cycling' : p.machine === 'run' ? 'running' : p.machine === 'row' ? 'rowing' : 'training';
  put(Profile.MesgNum.FILE_ID, { type: 'workout', manufacturer: 'development', product: 1, serialNumber: 1234, timeCreated: new Date() });
  put(Profile.MesgNum.WORKOUT, { sport, subSport: p.machine === 'bike' ? 'indoorCycling' : p.machine === 'run' ? 'treadmill' : p.machine === 'row' ? 'indoorRowing' : 'strengthTraining', numValidSteps: steps.length, wktName: p.title.slice(0, 40) });
  steps.forEach((s, i) => {
    const m: Record<string, unknown> = { messageIndex: i, wktStepName: s.label.slice(0, 30), durationType: 'time', durationValue: s.seconds * 1000, intensity: s.kind };
    if (s.watts) Object.assign(m, { targetType: 'power', targetValue: 0, customTargetValueLow: s.watts[0] + 1000, customTargetValueHigh: s.watts[1] + 1000 });
    else if (s.ms) Object.assign(m, { targetType: 'speed', targetValue: 0, customTargetValueLow: Math.round(s.ms[0] * 1000), customTargetValueHigh: Math.round(s.ms[1] * 1000) });
    else Object.assign(m, { targetType: 'open' });
    put(Profile.MesgNum.WORKOUT_STEP, m);
  });
  return enc.close();
}

export function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- Calendar ----
export function icsOf(list: Planned[], hour = 18): string {
  const esc = (s: string) => s.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ev = list.map((p) => {
    const d = p.date.replace(/-/g, ''), h = String(hour).padStart(2, '0');
    const endMin = hour * 60 + p.minutes, eh = String(Math.floor(endMin / 60) % 24).padStart(2, '0'), em = String(endMin % 60).padStart(2, '0');
    return ['BEGIN:VEVENT', `UID:${p.id}@fitness-app`, `DTSTAMP:${stamp}`, `DTSTART:${d}T${h}0000`, `DTEND:${d}T${eh}${em}00`, `SUMMARY:${esc(p.title)}`, `DESCRIPTION:${esc(p.description)}`, 'END:VEVENT'].join('\r\n');
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//fitness-app//week plan//EN', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n');
}
