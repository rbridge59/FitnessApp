// Copies MediaPipe's WebAssembly runtime into public/ so the trainer can load it from our own server.
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
const src = 'node_modules/@mediapipe/tasks-vision/wasm', dst = 'public/mediapipe';
mkdirSync(dst, { recursive: true });
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  if (!existsSync(`${dst}/${f}`)) copyFileSync(`${src}/${f}`, `${dst}/${f}`);
}
