// Treadmill over Bluetooth FTMS: Treadmill Data (0x2ACD) and the Control Point (0x2AD9).
export const FTMS_SERVICE = 0x1826;
const TREADMILL_DATA = 0x2acd;
const CONTROL_POINT = 0x2ad9;
const SPEED_RANGE = 0x2ad4;
const INCLINE_RANGE = 0x2ad5;

export interface TreadmillData {
  speedKmh?: number;
  distanceM?: number;
  inclinePct?: number;
  heartRate?: number;
  elapsedS?: number;
  /** Total energy the treadmill has counted, kcal (if it reports it). */
  kcal?: number;
}

/** Parse an FTMS Treadmill Data notification. */
export function parseTreadmillData(v: DataView): TreadmillData {
  const f = v.getUint16(0, true);
  let o = 2;
  const d: TreadmillData = {};
  if (!(f & 0x0001)) { d.speedKmh = v.getUint16(o, true) / 100; o += 2; }
  if (f & 0x0002) o += 2; // average speed
  if (f & 0x0004) { d.distanceM = v.getUint16(o, true) | (v.getUint8(o + 2) << 16); o += 3; }
  if (f & 0x0008) { d.inclinePct = v.getInt16(o, true) / 10; o += 4; } // inclination + ramp angle
  if (f & 0x0010) o += 4; // elevation gain +/-
  if (f & 0x0020) o += 1; // instantaneous pace
  if (f & 0x0040) o += 1; // average pace
  if (f & 0x0080) { const e = v.getUint16(o, true); if (e !== 0xffff) d.kcal = e; o += 5; } // energy: total, per hour, per minute
  if (f & 0x0100) { d.heartRate = v.getUint8(o) || undefined; o += 1; }
  if (f & 0x0200) o += 1; // METs
  if (f & 0x0400) { d.elapsedS = v.getUint16(o, true); o += 2; }
  return d;
}

export const encodeTargetSpeed = (kmh: number) => {
  const b = new DataView(new ArrayBuffer(3));
  b.setUint8(0, 0x02); b.setUint16(1, Math.round(Math.max(0, kmh) * 100), true);
  return new Uint8Array(b.buffer);
};
export const encodeTargetIncline = (pct: number) => {
  const b = new DataView(new ArrayBuffer(3));
  b.setUint8(0, 0x03); b.setInt16(1, Math.round(pct * 10), true);
  return new Uint8Array(b.buffer);
};

export interface Range { min: number; max: number; step: number }

export interface Treadmill {
  readonly name: string;
  speedRange: Range;
  inclineRange: Range;
  onData: (d: TreadmillData) => void;
  setSpeed(kmh: number): Promise<void>;
  setIncline(pct: number): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  disconnect(): void;
}

const clamp = (x: number, r: Range) => Math.min(r.max, Math.max(r.min, x));

export class FtmsTreadmill implements Treadmill {
  onData: (d: TreadmillData) => void = () => {};
  speedRange: Range = { min: 1, max: 16, step: 0.1 };
  inclineRange: Range = { min: 0, max: 12, step: 1 };
  private device?: BluetoothDevice;
  private cp?: BluetoothRemoteGATTCharacteristic;
  private queue: Promise<void> = Promise.resolve();
  log: (s: string) => void = () => {};

  get name() { return this.device?.name ?? 'Treadmill'; }

  static async connect(onDisconnect: () => void): Promise<FtmsTreadmill> {
    if (!navigator.bluetooth) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on Windows or Mac.');
    const t = new FtmsTreadmill();
    t.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [FTMS_SERVICE] }, { namePrefix: 'FS-' }],
      optionalServices: [FTMS_SERVICE],
    });
    t.device.addEventListener('gattserverdisconnected', onDisconnect);
    const server = await t.device.gatt!.connect();
    let svc: BluetoothRemoteGATTService;
    try { svc = await server.getPrimaryService(FTMS_SERVICE); }
    catch { throw new Error(`${t.name} connected, but it doesn't offer the standard fitness machine service, so the app can't control it.`); }
    for (const [uuid, apply] of [
      [SPEED_RANGE, (v: DataView) => { t.speedRange = { min: v.getUint16(0, true) / 100, max: v.getUint16(2, true) / 100, step: v.getUint16(4, true) / 100 || 0.1 }; }],
      [INCLINE_RANGE, (v: DataView) => { t.inclineRange = { min: v.getInt16(0, true) / 10, max: v.getInt16(2, true) / 10, step: v.getUint16(4, true) / 10 || 1 }; }],
    ] as const) {
      try { apply(await (await svc.getCharacteristic(uuid)).readValue()); } catch { /* optional */ }
    }
    const data = await svc.getCharacteristic(TREADMILL_DATA);
    data.addEventListener('characteristicvaluechanged', (e) => {
      const c = e.target as BluetoothRemoteGATTCharacteristic;
      if (c.value) t.onData(parseTreadmillData(c.value));
    });
    await data.startNotifications();
    try {
      t.cp = await svc.getCharacteristic(CONTROL_POINT);
      await t.cp.startNotifications();
      await t.write(new Uint8Array([0x00])); // request control
    } catch { t.cp = undefined; }
    return t;
  }

  get controllable() { return !!this.cp; }

  private write(bytes: Uint8Array): Promise<void> {
    const cp = this.cp;
    if (!cp) return Promise.resolve();
    this.queue = this.queue.then(() => cp.writeValueWithResponse(bytes as BufferSource)).catch((e) => this.log(String(e)));
    return this.queue;
  }

  setSpeed(kmh: number) { return this.write(encodeTargetSpeed(kmh <= 0 ? 0 : clamp(kmh, this.speedRange))); }
  setIncline(pct: number) { return this.write(encodeTargetIncline(clamp(pct, this.inclineRange))); }
  start() { return this.write(new Uint8Array([0x07])); }
  stop() { return this.write(new Uint8Array([0x08, 0x01])); }
  disconnect() { this.device?.gatt?.disconnect(); }
}

/** A pretend treadmill for testing: speed and incline follow the targets after a short ramp. */
export class SimulatedTreadmill implements Treadmill {
  name = 'Simulated treadmill';
  speedRange: Range = { min: 1, max: 18, step: 0.1 };
  inclineRange: Range = { min: 0, max: 15, step: 0.5 };
  onData: (d: TreadmillData) => void = () => {};
  private speed = 0; private incline = 0; private tSpeed = 0; private tIncline = 0; private dist = 0;
  private id = setInterval(() => {
    this.speed += Math.sign(this.tSpeed - this.speed) * Math.min(Math.abs(this.tSpeed - this.speed), 0.5);
    this.incline += Math.sign(this.tIncline - this.incline) * Math.min(Math.abs(this.tIncline - this.incline), 0.5);
    this.dist += this.speed / 3.6;
    this.onData({ speedKmh: this.speed, inclinePct: this.incline, distanceM: Math.round(this.dist) });
  }, 1000);
  async setSpeed(k: number) { this.tSpeed = k <= 0 ? 0 : clamp(k, this.speedRange); }
  async setIncline(p: number) { this.tIncline = clamp(p, this.inclineRange); }
  async start() {}
  async stop() { this.tSpeed = 0; }
  disconnect() { clearInterval(this.id); }
}
