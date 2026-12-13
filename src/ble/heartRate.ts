export const HR_SERVICE = 0x180d;
export const HR_MEASUREMENT = 0x2a37;

/** Parse a Heart Rate Measurement (0x2A37) notification. */
export function parseHeartRate(view: DataView): number {
  const flags = view.getUint8(0);
  return flags & 0x01 ? view.getUint16(1, true) : view.getUint8(1);
}

export class HeartRateMonitor {
  onHeartRate: (bpm: number) => void = () => {};
  private device?: BluetoothDevice;
  get name() { return this.device?.name ?? 'Heart rate'; }

  static async connect(onDisconnect: () => void): Promise<HeartRateMonitor> {
    if (!navigator.bluetooth) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge on Windows or Mac.');
    const m = new HeartRateMonitor();
    m.device = await navigator.bluetooth.requestDevice({ filters: [{ services: [HR_SERVICE] }] });
    m.device.addEventListener('gattserverdisconnected', onDisconnect);
    const server = await m.device.gatt!.connect();
    const ch = await (await server.getPrimaryService(HR_SERVICE)).getCharacteristic(HR_MEASUREMENT);
    ch.addEventListener('characteristicvaluechanged', (e) => {
      const c = e.target as BluetoothRemoteGATTCharacteristic;
      if (c.value) m.onHeartRate(parseHeartRate(c.value));
    });
    await ch.startNotifications();
    return m;
  }

  disconnect() { this.device?.gatt?.disconnect(); }
}
