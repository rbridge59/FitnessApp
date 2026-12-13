// Zwift Click / Play / Ride controllers over Bluetooth (reverse-engineered, unofficial protocol).
// After connecting we write "RideOn" to the sync characteristic, which starts unencrypted button
// notifications on the async characteristic: [messageType][protobuf payload].
// Because firmware differs between controller models, buttons are turned into generic "signals"
// that can be learned, with defaults for the layouts that are publicly documented.

export const ZAP_SERVICE = '00000001-19ca-4651-86e5-fa29dcdd09d1';
/** Newer controllers (Zwift Ride, Click v2) advertise Zwift's 16-bit service 0xFC82 instead. */
export const ZAP_SERVICE_V2 = '0000fc82-0000-1000-8000-00805f9b34fb';
export const ZAP_ASYNC = '00000002-19ca-4651-86e5-fa29dcdd09d1';
export const ZAP_SYNC_RX = '00000003-19ca-4651-86e5-fa29dcdd09d1';
export const ZAP_SYNC_TX = '00000004-19ca-4651-86e5-fa29dcdd09d1';
export const ZWIFT_COMPANY_ID = 2378;
const RIDE_ON = [0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e];

export const MSG_PLAY = 7;
export const MSG_EMPTY = 21;
export const MSG_BATTERY = 25;
export const MSG_RIDE = 35;
export const MSG_CLICK = 55;

export interface PbField { field: number; wire: number; value: number | Uint8Array }

/** Minimal protobuf decoder: varints and length-delimited fields (enough for these messages). */
export function decodeProtobuf(buf: Uint8Array): PbField[] {
  const out: PbField[] = [];
  let i = 0;
  const varint = () => {
    let result = 0, mul = 1, b: number;
    do {
      if (i >= buf.length) throw new Error('Truncated varint');
      b = buf[i++];
      result += (b & 0x7f) * mul;
      mul *= 128;
    } while (b & 0x80);
    return result;
  };
  while (i < buf.length) {
    const tag = varint();
    const field = Math.floor(tag / 8), wire = tag & 7;
    if (wire === 0) out.push({ field, wire, value: varint() });
    else if (wire === 2) { const len = varint(); out.push({ field, wire, value: buf.slice(i, i + len) }); i += len; }
    else if (wire === 5) { out.push({ field, wire, value: new DataView(buf.buffer, buf.byteOffset + i, 4).getUint32(0, true) }); i += 4; }
    else if (wire === 1) { i += 8; }
    else throw new Error(`Unsupported wire type ${wire}`);
  }
  return out;
}

/** Signal name -> raw value, e.g. "55.1" -> 1, "7.R.6" -> 0, "35.1.b13" -> 1. */
export type Signals = Record<string, number>;

export function signalsFromMessage(type: number, payload: Uint8Array): Signals {
  const fields = decodeProtobuf(payload).filter((f) => f.wire === 0) as { field: number; value: number }[];
  const sig: Signals = {};
  if (type === MSG_PLAY) {
    const side = fields.find((f) => f.field === 1)?.value === 0 ? 'R' : 'L';
    for (const f of fields) if (f.field >= 2 && f.field <= 7) sig[`7.${side}.${f.field}`] = f.value;
    return sig;
  }
  for (const f of fields) {
    if (f.value <= 1) sig[`${type}.${f.field}`] = f.value;
    else if (f.value >= 256) for (let b = 0; b < 32; b++) sig[`${type}.${f.field}.b${b}`] = Math.floor(f.value / 2 ** b) % 2;
  }
  return sig;
}

export interface ButtonBinding { signal: string; idle: number }
export interface Bindings { shiftUp: ButtonBinding[]; shiftDown: ButtonBinding[] }

/** Publicly documented layouts (idle value 1, pressed 0). Learned buttons are added to these. */
export const DEFAULT_BINDINGS: Bindings = {
  shiftUp: [
    { signal: '55.1', idle: 1 },        // Click (v1) "+"
    { signal: '7.R.6', idle: 1 },       // Play right shoulder
    { signal: '7.R.2', idle: 1 },       // Play right Y
    { signal: '35.1.b13', idle: 1 },    // Ride / Click v2 right shift up (unconfirmed)
  ],
  shiftDown: [
    { signal: '55.2', idle: 1 },        // Click (v1) "-"
    { signal: '7.L.6', idle: 1 },       // Play left shoulder
    { signal: '7.R.5', idle: 1 },       // Play right B
    { signal: '35.1.b14', idle: 1 },    // Ride / Click v2 right shift down (unconfirmed)
  ],
};

const isPressed = (sig: Signals, b: ButtonBinding) => sig[b.signal] !== undefined && sig[b.signal] !== b.idle;

/** Detects new presses (edges) of shift up/down between two signal snapshots. */
export function detectShifts(prev: Signals, next: Signals, bindings: Bindings): { up: number; down: number } {
  const edges = (list: ButtonBinding[]) => list.filter((b) => isPressed(next, b) && !isPressed(prev, b)).length;
  return { up: edges(bindings.shiftUp) > 0 ? 1 : 0, down: edges(bindings.shiftDown) > 0 ? 1 : 0 };
}

/** Learning: the first signal whose value differs from the idle snapshot is the pressed button. */
export function findChangedSignal(idle: Signals, now: Signals): ButtonBinding | null {
  for (const [k, v] of Object.entries(now)) if (idle[k] !== undefined && idle[k] !== v) return { signal: k, idle: idle[k] };
  return null;
}

export class ZwiftController {
  onSignals: (s: Signals) => void = () => {};
  onBattery: (pct: number) => void = () => {};
  onRaw: (hex: string) => void = () => {};
  private device?: BluetoothDevice;
  /** Merged signals from every message type this controller sends. */
  signals: Signals = {};
  get name() { return this.device?.name ?? 'Controller'; }

  static async connect(onDisconnect: () => void, log: (line: string) => void = () => {}): Promise<ZwiftController> {
    if (!navigator.bluetooth) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on Windows or Mac.');
    const c = new ZwiftController();
    c.onRaw = log;
    c.device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'Zwift' }, { manufacturerData: [{ companyIdentifier: ZWIFT_COMPANY_ID }] }],
      optionalServices: [ZAP_SERVICE, ZAP_SERVICE_V2, 'battery_service'],
    });
    c.device.addEventListener('gattserverdisconnected', onDisconnect);
    const step = async <T,>(what: string, fn: () => Promise<T>): Promise<T> => {
      try { return await fn(); } catch (e) { throw new Error(`${c.name}: ${what} failed (${(e as Error).message})`); }
    };
    const server = await step('connecting', () => c.device!.gatt!.connect());
    const svc = await step('finding the Zwift service', async () => {
      for (const uuid of [ZAP_SERVICE, ZAP_SERVICE_V2]) {
        try { return await server.getPrimaryService(uuid); } catch { /* try the next one */ }
      }
      const found = await server.getPrimaryServices().then((l) => l.map((x) => x.uuid).join(', ')).catch(() => 'none visible');
      throw new Error(`no known service; device offers: ${found}`);
    });
    c.onRaw(`connected, service ${svc.uuid}`);
    const asyncCh = await step('opening button notifications', () => svc.getCharacteristic(ZAP_ASYNC));
    asyncCh.addEventListener('characteristicvaluechanged', (e) => {
      const v = (e.target as BluetoothRemoteGATTCharacteristic).value;
      if (v) c.handle(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    });
    await step('starting button notifications', () => asyncCh.startNotifications());
    const tx = await step('opening sync channel', () => svc.getCharacteristic(ZAP_SYNC_TX));
    tx.addEventListener('characteristicvaluechanged', (e) => {
      const v = (e.target as BluetoothRemoteGATTCharacteristic).value;
      if (v) c.onRaw(`sync ${toHex(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))}`);
    });
    await step('starting sync channel', () => tx.startNotifications());
    const rx = await step('opening handshake channel', () => svc.getCharacteristic(ZAP_SYNC_RX));
    await step('sending handshake', () => rx.writeValueWithResponse(new Uint8Array(RIDE_ON) as BufferSource));
    c.onRaw('handshake sent, press a button');
    try {
      const batt = await (await server.getPrimaryService('battery_service')).getCharacteristic('battery_level');
      c.onBattery((await batt.readValue()).getUint8(0));
    } catch { /* battery service optional */ }
    return c;
  }

  handle(bytes: Uint8Array) {
    this.onRaw(toHex(bytes));
    if (bytes.length < 1) return;
    const type = bytes[0], payload = bytes.slice(1);
    try {
      if (type === MSG_BATTERY) {
        const f = decodeProtobuf(payload).find((x) => x.field === 2 && x.wire === 0);
        if (f) this.onBattery(f.value as number);
        return;
      }
      if (type === MSG_EMPTY) return;
      this.signals = { ...this.signals, ...signalsFromMessage(type, payload) };
      this.onSignals(this.signals);
    } catch (e) { console.warn('Controller message not understood', toHex(bytes), e); }
  }

  disconnect() { this.device?.gatt?.disconnect(); }
}

export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
