import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS server module
import { flagFor, cleanReport, markerTrends, labsForAi, healthContext, redFlag } from '../../server/labs.mjs';

const report = (id: string, takenOn: string, markers: object[]) => cleanReport({ takenOn, lab: 'Test lab', markers }, id, new Date('2026-12-17T10:00:00Z'));

describe('virtual doctor: blood tests', () => {
  it('flags results from the reference range when the lab gave none', () => {
    expect(flagFor({ value: 2.1, low: 3, high: 5 })).toBe('low');
    expect(flagFor({ value: 6, low: 3, high: 5 })).toBe('high');
    expect(flagFor({ value: 4, low: 3, high: 5 })).toBe('normal');
    expect(flagFor({ value: 4.95, low: 3, high: 5 })).toBe('borderline');
    expect(flagFor({ value: 4, low: null, high: null })).toBe('unknown');
    expect(flagFor({ value: 4, low: 3, high: 5, flag: 'high' })).toBe('high'); // the lab's own flag wins
  });

  it('cleans a report: keys, categories, dates, empty rows dropped', () => {
    const r = report('a', '2026-06-01', [
      { name: 'LDL Cholesterol', value: '3.4', unit: 'mmol/L', high: 3, category: 'Heart & cholesterol' },
      { name: 'HIV', text: 'Negative', category: 'Nonsense' },
      { name: '', value: 1 },
    ]);
    expect(r.markers).toHaveLength(2);
    expect(r.markers[0]).toMatchObject({ key: 'ldl-cholesterol', value: 3.4, flag: 'high' });
    expect(r.markers[1]).toMatchObject({ category: 'Other', value: null, text: 'Negative' });
    expect(cleanReport({ takenOn: 'bad', markers: [] }, 'x', new Date('2026-12-17T10:00:00Z')).takenOn).toBe('2026-12-17');
  });

  it('builds trends across tests and the change since last time', () => {
    const reports = [
      report('b', '2026-12-01', [{ name: 'Ferritin', key: 'ferritin', value: 45, low: 30, high: 400 }]),
      report('a', '2026-06-01', [{ name: 'Ferritin', key: 'ferritin', value: 30, low: 30, high: 400 }]),
    ];
    const t = markerTrends(reports).ferritin;
    expect(t.points.map((p: { value: number }) => p.value)).toEqual([30, 45]);
    expect(t.change).toBe(50);
    const ai = labsForAi(reports);
    expect(ai[0]).toMatchObject({ marker: 'Ferritin', latest: 45, date: '2026-12-01', earlier: ['2026-06-01: 30'] });
  });

  it('summarises the person for the AI without raw records', () => {
    const now = Date.parse('2026-12-17T12:00:00Z');
    const day = 86400_000;
    const ctx = {
      profile: { birthYear: 1980, sex: 'male', heightCm: 180 },
      weights: [[now - 100 * day, 90], [now - 2 * day, 86]],
      workouts: [{ start: new Date(now - 3 * day).toISOString(), kind: 'bike', durationS: 3600, distanceM: 30000 }],
      food: [], mood: [], goals: [],
      rhr: [[now - day, 52], [now - 2 * day, 54]],
    };
    const c = healthContext({ ctx, medical: { medications: 'none' }, reports: [], now });
    expect(c.about).toMatchObject({ sex: 'male', weightKg: 86 });
    expect(c.history.medications).toBe('none');
    expect(c.wearables14d.restingHr).toBe(53);
    expect(c.training28d).toMatchObject({ sessions: 1, minutes: 60, byKind: { bike: 1 } });
  });

  it('answers emergencies itself, before any AI', () => {
    expect(redFlag('I have crushing chest pain and my left arm hurts')?.text).toMatch(/999/);
    expect(redFlag('sometimes I want to die')?.text).toMatch(/116 123/);
    expect(redFlag('what does a high ferritin mean?')).toBeNull();
    expect(redFlag('how do I get fitter?')).toBeNull();
    expect(redFlag('I want to get fit for a 10k')).toBeNull();
    expect(redFlag('what stroke rate should I row at?')).toBeNull();
    expect(redFlag('I think my dad is having a stroke')?.text).toMatch(/999/);
  });
});
