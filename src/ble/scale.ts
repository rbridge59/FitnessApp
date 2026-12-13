// Bluetooth body-composition scales using the standard GATT services (Hume Body Pod and others):
// Weight Scale 0x181D / Weight Measurement 0x2A9D, Body Composition 0x181B / Measurement 0x2A9C.
export const WEIGHT_SCALE = 0x181d, BODY_COMPOSITION = 0x181b;
// Services we ask permission for when exploring an unknown scale (Chrome only shows services named up front).
const DISCOVER: BluetoothServiceUUID[] = [0x181b, 0x181d, 0x181c, 0x180a, 0x180f, 0x1805, 0x180d, 0xffe0, 0xffe5, 0xfff0, 0xffb0, 0xffd0, 0xfee7, 0xfe95, 0xffc0, 0xffa0, 0x1910, 0xfeb3,
  '0000a600-0000-1000-8000-00805f9b34fb', '6e400001-b5a3-f393-e0a9-e50e24dcca9e', '0000fff0-0000-1000-8000-00805f9b34fb'];
const WEIGHT_MEASUREMENT = 0x2a9d, BODY_COMPOSITION_MEASUREMENT = 0x2a9c;

export interface BodyReading {
  weightKg?: number; bmi?: number; heightM?: number;
  fatPct?: number; bmrKcal?: number; musclePct?: number; muscleKg?: number; fatFreeKg?: number;
  softLeanKg?: number; waterKg?: number; impedanceOhm?: number; time?: string; userId?: number;
}

const LB = 0.45359237;
function timeAt(v: DataView, o: number) {
  const y = v.getUint16(o, true);
  if (!y) return undefined;
  return new Date(y, v.getUint8(o + 2) - 1, v.getUint8(o + 3), v.getUint8(o + 4), v.getUint8(o + 5), v.getUint8(o + 6)).toISOString();
}

/** Parse a Weight Measurement (0x2A9D) indication. */
export function parseWeight(v: DataView): BodyReading {
  const f = v.getUint8(0), imperial = !!(f & 1);
  let o = 1;
  const raw = v.getUint16(o, true); o += 2;
  const r: BodyReading = {};
  if (raw !== 0xffff) r.weightKg = imperial ? raw * 0.01 * LB : raw * 0.005;
  if (f & 2) { r.time = timeAt(v, o); o += 7; }
  if (f & 4) { r.userId = v.getUint8(o); o += 1; }
  if (f & 8) { r.bmi = v.getUint16(o, true) / 10; const h = v.getUint16(o + 2, true); r.heightM = imperial ? h * 0.1 * 0.0254 : h / 1000; o += 4; }
  return r;
}

/** Parse a Body Composition Measurement (0x2A9C) indication. May be one of several packets. */
export function parseBodyComposition(v: DataView): BodyReading & { more: boolean } {
  const f = v.getUint16(0, true), imperial = !!(f & 1);
  const mass = (raw: number) => (imperial ? raw * 0.01 * LB : raw * 0.005);
  let o = 2;
  const r: BodyReading & { more: boolean } = { more: !!(f & 0x1000) };
  const fat = v.getUint16(o, true); o += 2;
  if (fat !== 0xffff) r.fatPct = fat / 10;
  if (f & 0x0002) { r.time = timeAt(v, o); o += 7; }
  if (f & 0x0004) { r.userId = v.getUint8(o); o += 1; }
  if (f & 0x0008) { r.bmrKcal = Math.round(v.getUint16(o, true) / 4.184); o += 2; } // spec unit is kJ
  if (f & 0x0010) { r.musclePct = v.getUint16(o, true) / 10; o += 2; }
  if (f & 0x0020) { r.muscleKg = mass(v.getUint16(o, true)); o += 2; }
  if (f & 0x0040) { r.fatFreeKg = mass(v.getUint16(o, true)); o += 2; }
  if (f & 0x0080) { r.softLeanKg = mass(v.getUint16(o, true)); o += 2; }
  if (f & 0x0100) { r.waterKg = mass(v.getUint16(o, true)); o += 2; }
  if (f & 0x0200) { r.impedanceOhm = v.getUint16(o, true) / 10; o += 2; }
  if (f & 0x0400) { r.weightKg = mass(v.getUint16(o, true)); o += 2; }
  if (f & 0x0800) { const h = v.getUint16(o, true); r.heightM = imperial ? h * 0.1 * 0.0254 : h / 1000; o += 2; }
  return r;
}

/**
 * Lefu-chip scales (Hume Body Pod 2 and others) send 11-byte packets on FFF4:
 * cf 00 00 [weight lo hi, 0.01 kg] [impedance lo hi?] 00 00 01 [00 = settled, 01 = still measuring] [xor checksum].
 */
export function parseLefu(b: Uint8Array): { weightKg: number; settled: boolean; impedance?: number } | null {
  if (b.length < 11 || b[0] !== 0xcf) return null;
  let x = 0; for (let i = 0; i < 10; i++) x ^= b[i];
  if (x !== b[10]) return null;
  const weightKg = (b[3] | (b[4] << 8)) / 100;
  const imp = b[5] | (b[6] << 8);
  return { weightKg, settled: b[9] === 0, impedance: imp || undefined };
}

/** Fill in figures that follow from the measured ones. */
export function derive(r: BodyReading, heightCm?: number): BodyReading & { fatKg?: number; waterPct?: number } {
  const out: BodyReading & { fatKg?: number; waterPct?: number } = { ...r };
  const h = r.heightM ?? (heightCm ? heightCm / 100 : undefined);
  if (r.weightKg && h && !r.bmi) out.bmi = Math.round((r.weightKg / (h * h)) * 10) / 10;
  if (r.weightKg && r.fatPct !== undefined) out.fatKg = Math.round(r.weightKg * r.fatPct) / 100;
  if (r.weightKg && r.waterKg) out.waterPct = Math.round((r.waterKg / r.weightKg) * 1000) / 10;
  return out;
}

export class BodyScale {
  private device?: BluetoothDevice;
  onReading: (r: BodyReading, final: boolean) => void = () => {};
  onRaw: (s: string) => void = () => {};
  get name() { return this.device?.name ?? 'Scale'; }

  static async connect(onDisconnect: () => void, showAll = false, onRaw: (s: string) => void = () => {}): Promise<BodyScale> {
    if (!navigator.bluetooth) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on a PC or Mac (or the Bluefy app on iPhone).');
    const s = new BodyScale();
    s.onRaw = onRaw;
    // Scales often don't list their services when advertising, so "show all" lets you pick it by name.
    s.device = await navigator.bluetooth.requestDevice(showAll
      ? { acceptAllDevices: true, optionalServices: DISCOVER }
      : { filters: [{ services: [BODY_COMPOSITION] }, { services: [WEIGHT_SCALE] }, { namePrefix: 'Body' }, { namePrefix: 'Hume B' }], optionalServices: DISCOVER });
    s.device.addEventListener('gattserverdisconnected', onDisconnect);
    const server = await s.device.gatt!.connect();
    let acc: BodyReading = {};
    const hex = (v: DataView) => [...new Uint8Array(v.buffer, v.byteOffset, v.byteLength)].map((b) => b.toString(16).padStart(2, '0')).join(' ');
    let any = false;
    try {
      const ws = await server.getPrimaryService(WEIGHT_SCALE);
      const c = await ws.getCharacteristic(WEIGHT_MEASUREMENT);
      c.addEventListener('characteristicvaluechanged', () => { if (!c.value) return; s.onRaw(`weight ${hex(c.value)}`); acc = { ...acc, ...parseWeight(c.value) }; s.onReading(acc, false); });
      await c.startNotifications(); any = true;
    } catch { /* not offered */ }
    try {
      const bs = await server.getPrimaryService(BODY_COMPOSITION);
      const c = await bs.getCharacteristic(BODY_COMPOSITION_MEASUREMENT);
      c.addEventListener('characteristicvaluechanged', () => {
        if (!c.value) return;
        s.onRaw(`body ${hex(c.value)}`);
        const { more, ...p } = parseBodyComposition(c.value);
        acc = { ...acc, ...p };
        s.onReading(acc, !more);
      });
      await c.startNotifications(); any = true;
    } catch { /* not offered */ }
    // Lefu-chip scales (Body Pod 2): weight on FFF4.
    if (!any) {
      try {
        const svc = await server.getPrimaryService(0xfff0);
        const c = await svc.getCharacteristic(0xfff4);
        let done = false;
        c.addEventListener('characteristicvaluechanged', () => {
          if (!c.value) return;
          const bytes = new Uint8Array(c.value.buffer, c.value.byteOffset, c.value.byteLength);
          s.onRaw(`${new Date().toLocaleTimeString('en-GB')} fff4 ${hex(c.value)}`);
          const p = parseLefu(bytes);
          if (!p) return;
          if (p.weightKg === 0) { done = false; return; } // stepped off: ready for the next weigh-in
          if (done) return;
          const r: BodyReading = { weightKg: p.weightKg, impedanceOhm: p.impedance };
          if (p.settled) done = true;
          s.onReading(r, p.settled);
        });
        await c.startNotifications();
        any = true;
      } catch { /* not a Lefu scale */ }
    }
    if (!any) {
      // Not a standard scale: list what it does offer and log everything it sends, so we can decode it.
      s.onRaw(`${s.name} has no standard scale service. Services found:`);
      for (const svc of await server.getPrimaryServices().catch(() => [] as BluetoothRemoteGATTService[])) {
        s.onRaw(`service ${svc.uuid}`);
        for (const c of await svc.getCharacteristics().catch(() => [] as BluetoothRemoteGATTCharacteristic[])) {
          const p = c.properties;
          s.onRaw(`  char ${c.uuid} ${[p.read && 'read', p.write && 'write', p.writeWithoutResponse && 'writeNR', p.notify && 'notify', p.indicate && 'indicate'].filter(Boolean).join(',')}`);
          if (p.read) {
            const v = await c.readValue().catch(() => null);
            if (v) { const txt = new TextDecoder().decode(v.buffer as ArrayBuffer).replace(/[^\x20-\x7e]/g, ''); s.onRaw(`    value ${hex(v)}${txt.length > 2 ? `  "${txt}"` : ''}`); }
          }
          if (p.notify || p.indicate) {
            c.addEventListener('characteristicvaluechanged', () => { if (c.value) s.onRaw(`${new Date().toLocaleTimeString('en-GB')} ${c.uuid.slice(4, 8)} ${hex(c.value)}`); });
            await c.startNotifications().catch(() => {});
          }
        }
      }
      s.onRaw('Listening: step on the scale now.');
      throw Object.assign(new Error(`${s.name} doesn't use the standard scale format. I'm recording what it sends: step on the scale, then open "Raw scale data" below and send it to Claude.`), { keepOpen: true });
    }
    return s;
  }
  disconnect() { this.device?.gatt?.disconnect(); }
}
