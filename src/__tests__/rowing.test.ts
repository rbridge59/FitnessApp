import { beforeEach, describe, expect, it } from 'vitest';
import { ROW_WORKOUTS, findRowWorkout, rowLength } from '../sim/rowWorkouts';
import { ROW_COURSES, courseRoute } from '../sim/rowCourses';
import { BOATS, currentChallenges, ghostAt, loadRowState, recordBests, rowingProgress, timeAt, type RowState } from '../sim/rowGame';
import type { WorkoutSummary } from '../activity';
// @ts-expect-error plain JS module
import { authorizeUrl, buildResult, c2Date, freshTokens } from '../../server/concept2.mjs';

beforeEach(() => { const m = new Map<string, string>(); globalThis.localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as Storage; });

const row = (start: string, distanceM: number, durationS: number, extra: Partial<WorkoutSummary> = {}): WorkoutSummary => ({ kind: 'row', name: 'Row', start, durationS, distanceM, avgSpeedKmh: 0, ...extra });
/** A steady row: `speed` m/s, one point a second. */
const trace = (seconds: number, speed: number) => Array.from({ length: seconds + 1 }, (_x, i) => ({ elapsed: i, distance: i * speed }));

describe('row workouts', () => {
  it('has 100+ workouts with unique ids and sane steps', () => {
    expect(ROW_WORKOUTS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(ROW_WORKOUTS.map((w) => w.id)).size).toBe(ROW_WORKOUTS.length);
    for (const w of ROW_WORKOUTS) {
      expect(w.category).toBeTruthy();
      for (const s of w.steps) { expect(s.seconds).toBeGreaterThan(0); expect(s.splitPct).toBeGreaterThan(80); expect(s.splitPct).toBeLessThan(150); expect(s.spm).toBeGreaterThanOrEqual(14); }
      expect(rowLength(w)).toBeLessThanOrEqual(100 * 60);
    }
  });
  it('still finds the old workout ids', () => {
    for (const id of ['row-steady', 'row-pyramid', 'row-threshold', 'row-intervals', 'row-2k-test', 'row-easy']) expect(findRowWorkout(id)).toBeTruthy();
  });
  it('finds custom workouts first', () => {
    const mine = { id: 'row-my-1', name: 'Mine', description: '', steps: [{ label: 'x', seconds: 60, splitPct: 110, spm: 20 }] };
    expect(findRowWorkout('row-my-1', [mine])?.name).toBe('Mine');
  });
});

describe('row courses', () => {
  it('each course is exactly its official length and starts where the data says', () => {
    for (const c of ROW_COURSES) {
      const r = courseRoute(c.id)!;
      expect(r.lengthM).toBe(c.lengthM);
      expect(r.points[r.points.length - 1].d).toBeCloseTo(c.lengthM, 0);
    }
    const henley = courseRoute('henley')!;
    // Starts by Temple Island and finishes near Henley.
    expect(henley.points[0].lat!).toBeGreaterThan(henley.points[henley.points.length - 1].lat!);
  });
});

describe('personal bests and ghosts', () => {
  it('records bests at standard distances and only replaces them when faster', () => {
    let s: RowState = loadRowState();
    const a = recordBests(s, trace(500, 4.5)); // 2,250 m at 4.5 m/s
    expect(a.improved.map((x) => x.key)).toEqual(['d500', 'd1000', 'd2000']);
    expect(a.state.bests.d2000.seconds).toBeCloseTo(2000 / 4.5, 0);
    s = a.state;
    const slower = recordBests(s, trace(600, 4));
    expect(slower.improved.map((x) => x.key)).toEqual([]);
    const faster = recordBests(s, trace(500, 5));
    expect(faster.improved.find((x) => x.key === 'd2000')?.was).toBeCloseTo(2000 / 4.5, 0);
  });
  it('records a course best', () => {
    const r = recordBests(loadRowState(), trace(500, 4.5), 'henley');
    expect(r.state.bests['course-henley'].seconds).toBeCloseTo(2112 / 4.5, 0);
  });
  it('places the ghost along its trace', () => {
    const r = recordBests(loadRowState(), trace(500, 4), undefined);
    expect(ghostAt(r.state.bests.d1000, 100)).toBeCloseTo(400, -1);
    expect(ghostAt(r.state.bests.d1000, 9999)).toBe(1000);
    expect(timeAt(trace(10, 2), 5)).toBeCloseTo(2.5);
  });
});

describe('levels, badges, challenges and boats', () => {
  it('levels up from metres and unlocks boats', () => {
    const rows = Array.from({ length: 40 }, (_x, i) => row(new Date(2026, 10, 1 + i).toISOString(), 10000, 2700));
    const p = rowingProgress(rows, { ...loadRowState(), courses: { henley: 1 } });
    expect(p.totalM).toBe(400000);
    expect(p.level).toBeGreaterThan(5);
    expect(p.badges.find((b) => b.id === 'hundred-k')?.earned).toBe(true);
    expect(p.badges.find((b) => b.id === 'course-henley')?.earned).toBe(true);
    expect(p.boats.find((b) => b.id === 'regatta')?.unlocked).toBe(true);
    expect(p.boats.find((b) => b.id === 'gold')?.unlocked).toBe(false);
    expect(BOATS[0].level).toBe(1);
  });
  it('gives six challenges that are the same all day and track progress', () => {
    const now = new Date(2026, 11, 16, 18);
    const a = currentChallenges([], now), b = currentChallenges([], new Date(2026, 11, 16, 7));
    expect(a.length).toBe(6);
    expect(a.map((c) => c.id)).toEqual(b.map((c) => c.id));
    expect(a.filter((c) => c.period === 'Daily').length).toBe(2);
    const big = currentChallenges([row(new Date(2026, 11, 16, 9).toISOString(), 30000, 7200, { strokes: 3000, name: 'Intervals 8×1' })], now);
    expect(big.filter((c) => c.period === 'Daily').every((c) => c.done)).toBe(true);
  });
});

describe('concept2 logbook', () => {
  it('asks for result write access', () => {
    const u = new URL(authorizeUrl({ server: 'https://log-dev.concept2.com', clientId: 'c', redirectUri: 'https://x/api/concept2/callback', state: 's' }));
    expect(u.origin).toBe('https://log-dev.concept2.com');
    expect(u.searchParams.get('scope')).toContain('results:write');
  });
  it('builds a result in the units the Logbook wants', () => {
    const r = buildResult({ start: '2026-12-16T18:00:00Z', durationS: 480.5, distanceM: 2000.4, strokes: 240, avgSpm: 30.2, kcal: 120, avgHr: 170, maxHr: 185, name: '2K test', weightClass: 'H', timezone: 'Europe/London', stream: { t: [1, 2, 3], d: [4, 8.5, 13], spm: [30, 31, null], hr: [150, null, 160] } });
    expect(r).toMatchObject({ type: 'rower', distance: 2000, time: 4805, weight_class: 'H', stroke_rate: 30, stroke_count: 240, calories_total: 120, heart_rate: { average: 170, max: 185 }, date: '2026-12-16 18:08:00' });
    expect(r.stroke_data[0]).toEqual({ t: 20, d: 85, p: 1111, spm: 31 });
    expect(r.stroke_data[1]).toEqual({ t: 30, d: 130, p: 1111, hr: 160 });
  });
  it('writes local wall-clock dates', () => {
    expect(c2Date(Date.parse('2026-07-01T12:00:00Z'), 'Europe/London')).toBe('2026-07-01 13:00:00');
  });
  it('refreshes tokens close to expiry', async () => {
    const fetchFn = async () => ({ ok: true, json: async () => ({ access_token: 'new', refresh_token: 'r2', expires_in: 3600 }) });
    const t = await freshTokens(fetchFn, { accessToken: 'old', refreshToken: 'r', expiresAt: 100 }, { server: 'https://log.concept2.com', clientId: 'c', clientSecret: 's' }, 90);
    expect(t.accessToken).toBe('new');
  });
});
