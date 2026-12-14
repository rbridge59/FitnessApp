// Where the sun is (simple solar position, good to a degree or so), and the sky colours to match.
export interface SunPos { azimuthDeg: number; altitudeDeg: number }
export type TimeOfDay = 'now' | 'morning' | 'midday' | 'evening' | 'night';

export function sunPosition(date: Date, lat: number, lon: number): SunPos {
  const rad = Math.PI / 180;
  const d = date.getTime() / 86400000 - 10957.5; // days since J2000
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = ((gmst * 15 + lon) * rad) - ra;
  const la = lat * rad;
  const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
  return { azimuthDeg: ((az / rad) + 360) % 360, altitudeDeg: alt / rad };
}

/** The sun for a chosen time of day ('now' uses the real clock). */
export function sunFor(t: TimeOfDay, lat: number, lon: number): SunPos {
  if (t === 'now') return sunPosition(new Date(), lat, lon);
  const hour = { morning: 8, midday: 13, evening: 18.5, night: 23 }[t];
  // Use a midsummer day so morning and evening are bright and golden.
  const day = new Date(Date.UTC(new Date().getUTCFullYear(), 5, 21, 0, 0));
  const utc = hour - lon / 15;
  return sunPosition(new Date(day.getTime() + utc * 3600_000), lat, lon);
}

const mix = (a: string, b: string, t: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16)), pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + pa.map((v, i) => Math.round(v + (pb[i] - v) * Math.min(1, Math.max(0, t))).toString(16).padStart(2, '0')).join('');
};

/** Sky, fog and light settings for a sun position. */
export function skyFor(sun: SunPos, cartoon: boolean) {
  const alt = sun.altitudeDeg;
  const day = Math.min(1, Math.max(0, (alt + 2) / 20)); // 0 at night, 1 by 18° up
  const golden = alt > -4 && alt < 12 ? 1 - Math.abs(alt - 4) / 8 : 0;
  const skyDay = cartoon ? '#5fb4ff' : '#79a8dd', horizonDay = cartoon ? '#d9f1ff' : '#dfe9f3', fogDay = cartoon ? '#e6f6ff' : '#e3ebf2';
  const sky = mix(mix('#0b1630', skyDay, day), '#f08a4b', golden * 0.25);
  const horizon = mix(mix('#1e2a4a', horizonDay, day), '#ffb070', golden * 0.7);
  const fog = mix(mix('#202a40', fogDay, day), '#f4c398', golden * 0.5);
  return {
    sky: { 'sky-color': sky, 'horizon-color': horizon, 'fog-color': fog, 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.65, 'fog-ground-blend': 0.88, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 12, 0.6, 16, 0.3] },
    // MapLibre light: [distance, azimuth (from north, clockwise), polar angle from straight up].
    light: { anchor: 'map' as const, position: [1.5, sun.azimuthDeg, Math.min(88, Math.max(10, 90 - Math.max(alt, 4)))] as [number, number, number], color: mix('#ffd9a8', '#ffffff', day - golden * 0.5), intensity: 0.15 + 0.35 * day },
    sunColor: mix('#ffb070', '#fff4e0', day - golden * 0.6), sunIntensity: 0.4 + 1.8 * day, ambient: 0.35 + 0.9 * day, night: day < 0.2,
  };
}
