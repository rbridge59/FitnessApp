import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS server module
import { compactStates, makeHass, HEALTH_ENTITY } from '../../server/hass.mjs';
import { dailyLast, formatValue, resolveMetrics, METRICS, type Sensor } from '../health/api';

const st = (entity_id: string, state: string, unit = '') => ({ entity_id, state, attributes: { friendly_name: entity_id, unit_of_measurement: unit }, last_updated: '2026-12-13T10:00:00Z' });

describe('home assistant bridge', () => {
  it('only exposes health sensors', () => {
    expect(HEALTH_ENTITY.test('sensor.garmin_connect_steps')).toBe(true);
    expect(HEALTH_ENTITY.test('sensor.master_bedroom_garmin_connect_sleep_awakenings')).toBe(true);
    expect(HEALTH_ENTITY.test('sensor.withings_weight')).toBe(true);
    expect(HEALTH_ENTITY.test('sensor.apple_hrv')).toBe(true);
    expect(HEALTH_ENTITY.test('lock.front_door')).toBe(false);
    expect(HEALTH_ENTITY.test('sensor.living_room_temperature')).toBe(false);
    expect(compactStates([st('sensor.withings_weight', '82.4', 'kg'), st('person.russell', 'home')]).map((s: { id: string }) => s.id)).toEqual(['sensor.withings_weight']);
  });
  it('filters history requests to health sensors and parses numbers', async () => {
    let asked = '';
    const hass = makeHass({ url: 'http://ha:8123/', token: 't', fetchImpl: async (u: string) => { asked = u; return { ok: true, status: 200, json: async () => [[{ entity_id: 'sensor.apple_hrv', state: '45', last_changed: '2026-12-12T08:00:00Z' }, { state: 'unavailable', last_changed: '2026-12-12T09:00:00Z' }]] }; } });
    const h = await hass.history(['sensor.apple_hrv', 'lock.front_door'], 7);
    expect(asked).toContain('filter_entity_id=sensor.apple_hrv&');
    expect(asked).not.toContain('lock');
    expect(h['sensor.apple_hrv']).toEqual([[Date.parse('2026-12-12T08:00:00Z'), 45]]);
  });
  it('reports missing configuration', async () => {
    await expect(makeHass({ url: '', token: '' }).states()).rejects.toThrow(/not set up/);
  });
});

describe('health metrics', () => {
  const s = (id: string, state: string, unit = '', source: Sensor['source'] = 'garmin'): Sensor => ({ id, name: id, source, state, unit, updated: '' });
  it('prefers Garmin then falls back', () => {
    const r = resolveMetrics([s('sensor.apple_steps', '5000', 'steps', 'apple'), s('sensor.garmin_connect_steps', 'unavailable'), s('sensor.withings_weight', '82.4', 'kg', 'withings')]);
    expect(r.find((x) => x.metric.key === 'steps')!.sensor.id).toBe('sensor.apple_steps');
    expect(r.find((x) => x.metric.key === 'weight')!.sensor.id).toBe('sensor.withings_weight');
  });
  it('formats sleep minutes', () => {
    expect(formatValue(METRICS.find((m) => m.key === 'sleep'), s('x', '452', 'min'))).toBe('7h 32m');
  });
  it('keeps the last reading per day', () => {
    const d = (h: number) => Date.UTC(2026, 11, 12, h);
    expect(dailyLast([[d(1), 1], [d(5), 2], [d(30), 3]]).map((p) => p[1])).toEqual([2, 3]);
  });
});
