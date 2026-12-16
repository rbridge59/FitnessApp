// Read an outdoor activity recorded elsewhere (a Garmin watch's .FIT, or a .GPX from any app)
// into the app's samples, so it gets the same map, stages and charts as phone recordings.
import type { Sample } from '../fit/exportFit';
import { haversine, type OutdoorSport } from './track';

export interface Imported { sport: OutdoorSport; samples: Sample[]; kcal?: number; name?: string }

const fromSemi = (v: unknown) => (typeof v === 'number' ? (v * 180) / 2 ** 31 : undefined);
const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : undefined);

function sportFrom(s: string | undefined, fallback: OutdoorSport = 'run'): OutdoorSport {
  const x = (s ?? '').toLowerCase();
  if (/cycl|bik|ride|road|mountain|gravel/.test(x)) return 'ride';
  if (/walk|hik/.test(x)) return 'walk';
  if (/run/.test(x)) return 'run';
  return fallback;
}

/** Decode a FIT activity file. */
export async function readFit(bytes: Uint8Array): Promise<Imported> {
  const { Decoder, Stream } = await import('@garmin/fitsdk');
  const dec = new Decoder(Stream.fromByteArray(Array.from(bytes)));
  if (!dec.isFIT()) throw new Error("That isn't a FIT file");
  const { messages } = dec.read({ convertDateTimesToDates: true, applyScaleAndOffset: true, expandComponents: true });
  const m = messages as Record<string, Record<string, unknown>[] | undefined>;
  const session = m.sessionMesgs?.[0] ?? {};
  const sport = sportFrom(`${session.sport ?? ''} ${session.subSport ?? ''}`);
  const recs = (m.recordMesgs ?? []).filter((r) => r.timestamp instanceof Date);
  const samples: Sample[] = [];
  let steps = 0, dist = 0, prev: Sample | undefined;
  for (const r of recs) {
    const lat = fromSemi(r.positionLat), lon = fromSemi(r.positionLong);
    const time = r.timestamp as Date;
    let distance = num(r.distance);
    if (distance === undefined && prev && lat !== undefined && lon !== undefined && prev.lat !== undefined && prev.lon !== undefined) distance = dist + haversine(prev.lat, prev.lon, lat, lon);
    dist = distance ?? dist;
    const speed = num(r.enhancedSpeed) ?? num(r.speed) ?? (prev ? Math.max(0, (dist - prev.distance) / Math.max(1, (time.getTime() - prev.time.getTime()) / 1000)) : 0);
    // Running cadence in FIT is strides (one foot) per minute: steps = 2 × cadence.
    const cad = num(r.cadence) !== undefined ? num(r.cadence)! + (num(r.fractionalCadence) ?? 0) : undefined;
    const spm = sport === 'ride' || cad === undefined ? undefined : cad * 2;
    if (spm && prev) steps += (spm * (time.getTime() - prev.time.getTime())) / 60000;
    const s: Sample = {
      time, distance: dist, speed, altitude: num(r.enhancedAltitude) ?? num(r.altitude) ?? prev?.altitude ?? 0,
      heartRate: num(r.heartRate), cadence: sport === 'ride' ? cad : spm, power: num(r.power), lat, lon,
      ...(sport !== 'ride' && cad !== undefined ? { steps: Math.round(steps) } : {}),
    };
    samples.push(s); prev = s;
  }
  if (!samples.length) throw new Error('No recorded points in that file');
  return { sport, samples, kcal: num(session.totalCalories) };
}

/** Read a GPX track (lat/lon/elevation/time, plus heart rate and cadence where the app wrote them). */
export function readGpx(text: string, fallback: OutdoorSport = 'walk'): Imported {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const pts = Array.from(doc.getElementsByTagName('trkpt'));
  if (!pts.length) throw new Error('No track points in that GPX file');
  const type = doc.getElementsByTagName('type')[0]?.textContent ?? '';
  const name = doc.getElementsByTagName('name')[0]?.textContent ?? undefined;
  const sport = sportFrom(type, fallback);
  const pick = (el: Element, tag: string) => { const x = Array.from(el.getElementsByTagName('*')).find((n) => n.localName === tag); return x?.textContent ? Number(x.textContent) : undefined; };
  const samples: Sample[] = [];
  let dist = 0, steps = 0;
  pts.forEach((p, i) => {
    const lat = Number(p.getAttribute('lat')), lon = Number(p.getAttribute('lon'));
    const t = p.getElementsByTagName('time')[0]?.textContent;
    const time = t ? new Date(t) : new Date((samples[0]?.time.getTime() ?? Date.now()) + i * 1000);
    const prev = samples[samples.length - 1];
    if (prev?.lat !== undefined) dist += haversine(prev.lat, prev.lon!, lat, lon);
    const dt = prev ? Math.max(1, (time.getTime() - prev.time.getTime()) / 1000) : 1;
    const cad = pick(p, 'cad');
    const spm = sport === 'ride' || cad === undefined ? undefined : cad < 120 ? cad * 2 : cad;
    if (spm && prev) steps += (spm * dt) / 60;
    samples.push({
      time, lat, lon, distance: dist, speed: prev ? (dist - prev.distance) / dt : 0, altitude: Number(p.getElementsByTagName('ele')[0]?.textContent ?? prev?.altitude ?? 0),
      heartRate: pick(p, 'hr'), cadence: sport === 'ride' ? cad : spm, power: pick(p, 'power'), ...(spm !== undefined ? { steps: Math.round(steps) } : {}),
    });
  });
  return { sport, samples, name };
}

/** Pick the reader from the file's contents. */
export async function readActivityFile(file: File, fallback: OutdoorSport = 'walk'): Promise<Imported> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder().decode(buf.slice(0, 200));
  if (head.includes('<gpx') || /\.gpx$/i.test(file.name)) return readGpx(new TextDecoder().decode(buf), fallback);
  return readFit(buf);
}

/** Thin out a long recording to at most one point a second (watches often log faster). */
export function perSecond(s: Sample[]): Sample[] {
  const out: Sample[] = [];
  for (const x of s) if (!out.length || x.time.getTime() - out[out.length - 1].time.getTime() >= 1000) out.push(x);
  return out;
}
