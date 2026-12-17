import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module from the server
import { illnessCheck, dueAlerts } from '../../server/wellbeing.mjs';

const DAY = 86400_000;
const now = new Date('2026-12-17T08:30:00').getTime();
/** 20 steady days, then the given last values (one per day, ending this morning). */
const series = (usual: number, last: number[], wobble = 0.5) => {
  const vals = [...Array.from({ length: 20 }, (_, i) => usual + (i % 3 - 1) * wobble), ...last];
  return vals.map((v, i) => [now - (vals.length - 1 - i) * DAY - 2 * 3600_000, v] as [number, number]);
};

describe('illness early warning', () => {
  it('stays quiet when everything is normal', () => {
    const r = illnessCheck({ rhr: series(52, [52, 53]), hrv: series(60, [59, 61], 2), extra: { resp: series(14, [14, 14.2], 0.2) }, now });
    expect(r.level).toBe('none');
    expect(r.signals).toHaveLength(0);
  });

  it('does not warn on one signal alone, however big', () => {
    const r = illnessCheck({ rhr: series(52, [60, 61]), hrv: series(60, [60, 59], 2), now });
    expect(r.level).not.toBe('warning');
  });

  it('warns when resting HR, HRV and breathing all move together', () => {
    const r = illnessCheck({ rhr: series(52, [57, 59]), hrv: series(60, [50, 44], 2), extra: { resp: series(14, [15.2, 15.8], 0.2) }, now });
    expect(r.level).toBe('warning');
    expect(r.signals.map((s: { key: string }) => s.key).sort()).toEqual(['hrv', 'resp', 'rhr']);
    expect(r.signals.find((s: { key: string }) => s.key === 'rhr').twoDays).toBe(true);
    expect(r.headline).toMatch(/resting heart rate, hrv and breathing rate/);
  });

  it('counts temperature and a check-in that mentions feeling ill', () => {
    const mood = [{ time: new Date(now - 3600_000).toISOString(), mood: 2, stress: 3, energy: 2, note: 'Bit of a sore throat' }];
    const r = illnessCheck({ rhr: series(52, [52, 57]), extra: { temp: series(33.5, [33.6, 34.4], 0.1) }, mood, now });
    expect(r.level).toBe('warning');
    expect(r.signals.some((s: { key: string }) => s.key === 'feel')).toBe(true);
  });

  it('ignores stale data', () => {
    const old = series(52, [60, 62]).map(([t, v]) => [t - 5 * DAY, v]);
    expect(illnessCheck({ rhr: old, hrv: series(60, [44, 44], 2).map(([t, v]) => [t - 5 * DAY, v]), now }).level).toBe('none');
  });

  it('sends a morning phone alert once', () => {
    const args = { profile: { quietEnd: 7 }, rhr: series(52, [57, 59]), hrv: series(60, [50, 44], 2), extra: { resp: series(14, [15.2, 15.8], 0.2) }, now };
    const due = dueAlerts(args);
    const ill = due.find((a: { id: string }) => a.id === 'illness');
    expect(ill?.title).toMatch(/coming down/);
    expect(dueAlerts({ ...args, sent: { illness: ill.key } }).some((a: { id: string }) => a.id === 'illness')).toBe(false);
  });
});
