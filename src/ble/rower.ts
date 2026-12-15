// Rowing machines over Bluetooth. Two kinds:
//  - any rower with the standard Fitness Machine Service (FTMS, Rower Data 0x2AD1), which most
//    "smart" / Kinomap-compatible rowers use;
//  - Concept2 rowers with a PM5 monitor, using Concept2's published PM5 Bluetooth interface.
import { FTMS_SERVICE } from './treadmill';

export interface RowerData {
  strokeRate?: number;   // strokes per minute
  strokes?: number;      // total strokes
  distanceM?: number;
  splitS?: number;       // seconds per 500 m
  powerW?: number;
  kcal?: number;
  heartRate?: number;
  elapsedS?: number;
  resistance?: number;
}

const ROWER_DATA = 0x2ad1, CONTROL_POINT = 0x2ad9;

/** Parse an FTMS Rower Data notification. */
export function parseRowerData(v: DataView): RowerData {
  const f = v.getUint16(0, true);
  let o = 2;
  const d: RowerData = {};
  if (!(f & 0x0001)) { d.strokeRate = v.getUint8(o) / 2; d.strokes = v.getUint16(o + 1, true); o += 3; }
  if (f & 0x0002) o += 1; // average stroke rate
  if (f & 0x0004) { d.distanceM = v.getUint16(o, true) | (v.getUint8(o + 2) << 16); o += 3; }
  if (f & 0x0008) { const s = v.getUint16(o, true); if (s && s < 0xffff) d.splitS = s; o += 2; }
  if (f & 0x0010) o += 2; // average pace
  if (f & 0x0020) { d.powerW = v.getInt16(o, true); o += 2; }
  if (f & 0x0040) o += 2; // average power
  if (f & 0x0080) { d.resistance = v.getInt16(o, true) / 10; o += 2; }
  if (f & 0x0100) { const e = v.getUint16(o, true); if (e !== 0xffff) d.kcal = e; o += 5; }
  if (f & 0x0200) { d.heartRate = v.getUint8(o) || undefined; o += 1; }
  if (f & 0x0400) o += 1; // METs
  if (f & 0x0800) { d.elapsedS = v.getUint16(o, true); o += 2; }
  return d;
}

// ---- Concept2 PM5 (published PM5 Bluetooth Smart interface) ----
const c2 = (n: string) => `ce06${n}-43e5-11e4-916c-0800200c9a66`;
const PM5_ROWING = c2('0030'), PM5_GENERAL = c2('0031'), PM5_EXTRA1 = c2('0032'), PM5_EXTRA2 = c2('0033'), PM5_STROKE = c2('0035');
const u24 = (v: DataView, o: number) => v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getUint8(o + 2) << 16);
/** General status: elapsed time (0.01 s) and distance (0.1 m). */
export const parsePm5General = (v: DataView): RowerData => ({ elapsedS: u24(v, 0) / 100, distanceM: u24(v, 3) / 10 });
/** Additional status 1: speed, stroke rate, heart rate, current pace (0.01 s per 500 m). */
export const parsePm5Extra1 = (v: DataView): RowerData => {
  const hr = v.getUint8(6), split = v.getUint16(7, true) / 100;
  return { strokeRate: v.getUint8(5), heartRate: hr && hr !== 255 ? hr : undefined, splitS: split > 0 ? split : undefined };
};
/** Additional status 2: average power (W) and calories. */
export const parsePm5Extra2 = (v: DataView): RowerData => ({ powerW: v.getUint16(4, true), kcal: v.getUint16(6, true) });
/** Stroke data: total strokes. */
export const parsePm5Stroke = (v: DataView): RowerData => (v.byteLength >= 20 ? { strokes: v.getUint16(18, true) } : {});

export interface Rower {
  readonly name: string;
  readonly controllable: boolean;
  onData: (d: RowerData) => void;
  setResistance(level: number): Promise<void>;
  disconnect(): void;
}

/** Concept2 split from power: P = 2.8 / pace^3 (pace in s/m). */
export const splitFromWatts = (w: number) => (w > 0 ? 500 * Math.cbrt(2.8 / w) : 0);
export const wattsFromSplit = (s: number) => (s > 0 ? 2.8 / (s / 500) ** 3 : 0);

export class BleRower implements Rower {
  onData: (d: RowerData) => void = () => {};
  private device?: BluetoothDevice;
  private cp?: BluetoothRemoteGATTCharacteristic;
  private queue: Promise<void> = Promise.resolve();
  kind: 'ftms' | 'pm5' = 'ftms';
  log: (s: string) => void = () => {};
  get name() { return this.device?.name ?? 'Rower'; }
  get controllable() { return !!this.cp; }

  static async connect(onDisconnect: () => void): Promise<BleRower> {
    if (!navigator.bluetooth) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on Windows or Mac.');
    const r = new BleRower();
    r.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [FTMS_SERVICE] }, { namePrefix: 'PM5' }, { services: [c2('0000')] }],
      optionalServices: [FTMS_SERVICE, PM5_ROWING, c2('0000'), c2('0010')],
    });
    r.device.addEventListener('gattserverdisconnected', onDisconnect);
    const server = await r.device.gatt!.connect();
    const listen = async (svc: BluetoothRemoteGATTService, uuid: string | number, parse: (v: DataView) => RowerData) => {
      const ch = await svc.getCharacteristic(uuid);
      ch.addEventListener('characteristicvaluechanged', (e) => { const c = e.target as BluetoothRemoteGATTCharacteristic; if (c.value) r.onData(parse(c.value)); });
      await ch.startNotifications();
    };
    try {
      const svc = await server.getPrimaryService(FTMS_SERVICE);
      await listen(svc, ROWER_DATA, parseRowerData);
      try { r.cp = await svc.getCharacteristic(CONTROL_POINT); await r.cp.startNotifications(); await r.write(new Uint8Array([0x00])); } catch { r.cp = undefined; }
      return r;
    } catch { /* not FTMS: try the PM5 */ }
    try {
      const svc = await server.getPrimaryService(PM5_ROWING);
      r.kind = 'pm5';
      await listen(svc, PM5_GENERAL, parsePm5General);
      await listen(svc, PM5_EXTRA1, parsePm5Extra1);
      try { await listen(svc, PM5_EXTRA2, parsePm5Extra2); } catch { /* optional */ }
      try { await listen(svc, PM5_STROKE, parsePm5Stroke); } catch { /* optional */ }
      return r;
    } catch { throw new Error(`${r.name} connected, but it offers neither the standard rower data nor the Concept2 PM5 service.`); }
  }

  private write(bytes: Uint8Array) {
    const cp = this.cp; if (!cp) return Promise.resolve();
    this.queue = this.queue.then(() => cp.writeValueWithResponse(bytes as BufferSource)).catch((e) => this.log(String(e)));
    return this.queue;
  }
  /** FTMS "set target resistance level" (0.1 units). Only some rowers accept it. */
  setResistance(level: number) { const b = new DataView(new ArrayBuffer(3)); b.setUint8(0, 0x04); b.setInt16(1, Math.round(level * 10), true); return this.write(new Uint8Array(b.buffer)); }
  disconnect() { this.device?.gatt?.disconnect(); }
}

/** A pretend rower: strokes at a rate you set, power follows the effort. */
export class SimulatedRower implements Rower {
  name = 'Simulated rower'; controllable = true;
  onData: (d: RowerData) => void = () => {};
  effort = 140; spm = 24;
  private dist = 0; private strokes = 0; private t = 0;
  private id = setInterval(() => {
    if (this.effort <= 0) { this.onData({ strokeRate: 0, powerW: 0, distanceM: Math.round(this.dist) }); return; }
    this.t += 1;
    const w = this.effort * (0.94 + Math.random() * 0.12), split = splitFromWatts(w);
    this.dist += 500 / split; this.strokes += this.spm / 60;
    this.onData({ strokeRate: this.spm, strokes: Math.floor(this.strokes), powerW: Math.round(w), splitS: split, distanceM: Math.round(this.dist), elapsedS: this.t });
  }, 1000);
  async setResistance() {}
  disconnect() { clearInterval(this.id); }
}
