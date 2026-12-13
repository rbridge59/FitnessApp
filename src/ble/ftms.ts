// Bluetooth Fitness Machine Service (FTMS) helpers for smart trainers such as the Wahoo KICKR.
// Spec: Bluetooth SIG "Fitness Machine Service 1.0". All values little-endian.

export const FTMS_SERVICE = 0x1826;
export const INDOOR_BIKE_DATA = 0x2ad2;
export const CONTROL_POINT = 0x2ad9;
export const FEATURE = 0x2acc;

export interface BikeData {
  speedKmh?: number;
  cadence?: number;
  distanceM?: number;
  resistance?: number;
  power?: number;
  heartRate?: number;
}

/** Parse an Indoor Bike Data (0x2AD2) notification. */
export function parseIndoorBikeData(view: DataView): BikeData {
  const flags = view.getUint16(0, true);
  let o = 2;
  const out: BikeData = {};
  const has = (bit: number) => (flags & (1 << bit)) !== 0;

  // Bit 0 is "More Data": when it is 0, instantaneous speed IS present.
  if (!has(0)) { out.speedKmh = view.getUint16(o, true) / 100; o += 2; }
  if (has(1)) o += 2; // average speed
  if (has(2)) { out.cadence = view.getUint16(o, true) / 2; o += 2; }
  if (has(3)) o += 2; // average cadence
  if (has(4)) { out.distanceM = view.getUint16(o, true) + (view.getUint8(o + 2) << 16); o += 3; }
  if (has(5)) { out.resistance = view.getInt16(o, true); o += 2; }
  if (has(6)) { out.power = view.getInt16(o, true); o += 2; }
  if (has(7)) o += 2; // average power
  if (has(8)) o += 5; // total energy, per hour, per minute
  if (has(9)) { out.heartRate = view.getUint8(o); o += 1; }
  return out;
}

export const OP_REQUEST_CONTROL = 0x00;
export const OP_RESET = 0x01;
export const OP_START = 0x07;
export const OP_SET_TARGET_POWER = 0x05;
export const OP_SET_SIMULATION = 0x11;
export const OP_RESPONSE = 0x80;

export interface SimParams {
  windMs?: number;   // headwind, m/s
  gradePct: number;  // road gradient, %
  crr?: number;      // rolling resistance coefficient
  cw?: number;       // wind resistance coefficient, kg/m
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Encode "Set Indoor Bike Simulation Parameters" (op 0x11). The KICKR forwards the grade to a paired KICKR CLIMB. */
export function encodeSimulation(p: SimParams): Uint8Array {
  const buf = new ArrayBuffer(7);
  const v = new DataView(buf);
  v.setUint8(0, OP_SET_SIMULATION);
  v.setInt16(1, Math.round(clamp(p.windMs ?? 0, -32, 32) * 1000), true);
  v.setInt16(3, Math.round(clamp(p.gradePct, -40, 40) * 100), true);
  v.setUint8(5, Math.round(clamp(p.crr ?? 0.004, 0, 0.0255) * 10000));
  v.setUint8(6, Math.round(clamp(p.cw ?? 0.51, 0, 2.55) * 100));
  return new Uint8Array(buf);
}

/** Encode "Set Target Power" (op 0x05), watts as sint16. */
export function encodeTargetPower(watts: number): Uint8Array {
  const v = new DataView(new ArrayBuffer(3));
  v.setUint8(0, OP_SET_TARGET_POWER);
  v.setInt16(1, Math.round(clamp(watts, 0, 2000)), true);
  return new Uint8Array(v.buffer);
}

export interface Trainer {
  readonly name: string;
  onData: (d: BikeData) => void;
  /** Send road gradient (and optionally rolling/wind resistance, used for virtual gears). */
  setResistance(r: { gradePct: number; crr?: number; cw?: number }): Promise<void>;
  /** ERG mode: hold this power whatever the cadence. */
  setTargetPower(watts: number): Promise<void>;
  disconnect(): void;
}

/** A real FTMS trainer connected through Web Bluetooth. */
export class FtmsTrainer implements Trainer {
  onData: (d: BikeData) => void = () => {};
  private cp?: BluetoothRemoteGATTCharacteristic;
  private device?: BluetoothDevice;
  private queue: Promise<void> = Promise.resolve();
  private lastKey = '';

  get name() { return this.device?.name ?? 'Trainer'; }

  static async connect(onDisconnect: () => void): Promise<FtmsTrainer> {
    if (!navigator.bluetooth) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on Windows or Mac.');
    const t = new FtmsTrainer();
    t.device = await navigator.bluetooth.requestDevice({ filters: [{ services: [FTMS_SERVICE] }] });
    t.device.addEventListener('gattserverdisconnected', onDisconnect);
    const server = await t.device.gatt!.connect();
    const svc = await server.getPrimaryService(FTMS_SERVICE);
    const data = await svc.getCharacteristic(INDOOR_BIKE_DATA);
    data.addEventListener('characteristicvaluechanged', (e) => {
      const c = e.target as BluetoothRemoteGATTCharacteristic;
      if (c.value) t.onData(parseIndoorBikeData(c.value));
    });
    await data.startNotifications();
    t.cp = await svc.getCharacteristic(CONTROL_POINT);
    await t.cp.startNotifications(); // FTMS requires indications enabled before writing
    await t.write(new Uint8Array([OP_REQUEST_CONTROL]));
    await t.write(new Uint8Array([OP_START]));
    return t;
  }

  private write(bytes: Uint8Array): Promise<void> {
    // GATT allows one write at a time, so serialise them.
    const cp = this.cp!;
    this.queue = this.queue.then(() => cp.writeValueWithResponse(bytes as BufferSource)).catch((e) => console.warn('FTMS write failed', e));
    return this.queue;
  }

  async setResistance(r: { gradePct: number; crr?: number; cw?: number }) {
    const p = { gradePct: Math.round(r.gradePct * 10) / 10, crr: Math.round((r.crr ?? 0.004) * 10000) / 10000, cw: Math.round((r.cw ?? 0.51) * 100) / 100 };
    const key = `${p.gradePct}|${p.crr}|${p.cw}`;
    if (key === this.lastKey) return; // avoid flooding the trainer (and moving the Climb needlessly)
    this.lastKey = key;
    await this.write(encodeSimulation(p));
  }

  async setTargetPower(watts: number) {
    const key = `erg|${Math.round(watts)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    await this.write(encodeTargetPower(watts));
  }

  disconnect() { this.device?.gatt?.disconnect(); }
}
