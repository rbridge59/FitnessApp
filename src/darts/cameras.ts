import type { Gray } from './detect';

/** Ask for camera permission once (so device names show), then list the video inputs. */
export async function listCameras(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use cameras. Use Chrome or Edge on your PC.');
  let devices = await navigator.mediaDevices.enumerateDevices();
  if (!devices.some((d) => d.kind === 'videoinput' && d.label)) {
    const s = await navigator.mediaDevices.getUserMedia({ video: true });
    s.getTracks().forEach((t) => t.stop());
    devices = await navigator.mediaDevices.enumerateDevices();
  }
  return devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
}

/** Readable names: identical camera models get numbered so you can tell them apart. */
export function cameraNames(devices: MediaDeviceInfo[]): string[] {
  const base = devices.map((d, i) => (d.label || `Camera ${i + 1}`).replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, ''));
  return base.map((b, i) => (base.filter((x) => x === b).length > 1 ? `${b} #${base.slice(0, i + 1).filter((x) => x === b).length}` : b));
}

/** One USB camera: a hidden video element plus a small canvas to read greyscale frames from. */
export class CamFeed {
  video = document.createElement('video');
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
  private stream?: MediaStream;
  deviceId: string;
  width: number;
  constructor(deviceId: string, width = 320) { this.deviceId = deviceId; this.width = width; }

  async start() {
    // Several USB cameras share the USB bandwidth, so ask for small, slow streams (we only analyse 320 px wide).
    // If a camera still can't start, try again even smaller.
    const tries = [{ w: 640, h: 480, fps: 15 }, { w: 320, h: 240, fps: 10 }];
    let lastErr: unknown;
    for (const t of tries) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: this.deviceId }, width: { ideal: t.w, max: t.w }, height: { ideal: t.h, max: t.h }, frameRate: { ideal: t.fps, max: 30 } } });
        break;
      } catch (e) { lastErr = e; }
    }
    if (!this.stream) {
      const name = (lastErr as Error)?.name;
      if (name === 'NotReadableError' || name === 'AbortError') throw new Error("couldn't start. This usually means the USB connection is out of bandwidth or another app is using the camera. Plug it into a different USB port, ideally one on the back of the PC rather than the same hub as the other cameras, and close other camera apps.");
      throw lastErr;
    }
    this.video.srcObject = this.stream; this.video.muted = true; this.video.playsInline = true;
    await this.video.play();
  }
  get ready() { return this.video.videoWidth > 0; }
  get height() { return Math.round(this.width * (this.video.videoHeight / this.video.videoWidth || 9 / 16)); }

  grab(): Gray | null {
    if (!this.ready) return null;
    const w = this.width, h = this.height;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.ctx.drawImage(this.video, 0, 0, w, h);
    const px = this.ctx.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
    return { w, h, data };
  }
  stop() { this.stream?.getTracks().forEach((t) => t.stop()); }
}
