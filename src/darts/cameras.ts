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
  return devices.filter((d) => d.kind === 'videoinput');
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
    // Ask for a modest resolution: several USB cameras on one hub can't all stream full HD.
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: this.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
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
