// Runs MediaPipe pose tracking in the browser. Video never leaves this computer.
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Pt } from './pose';

let shared: Promise<PoseLandmarker> | null = null;

export function loadTracker(): Promise<PoseLandmarker> {
  if (!shared) {
    shared = (async () => {
      const files = await FilesetResolver.forVisionTasks('/mediapipe');
      const opts = (delegate: 'GPU' | 'CPU') => ({
        baseOptions: { modelAssetPath: '/models/pose_landmarker_lite.task', delegate },
        runningMode: 'VIDEO' as const, numPoses: 1,
        minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
      });
      try { return await PoseLandmarker.createFromOptions(files, opts('GPU')); }
      catch { return await PoseLandmarker.createFromOptions(files, opts('CPU')); }
    })();
    shared.catch(() => { shared = null; });
  }
  return shared;
}

export function detect(t: PoseLandmarker, video: HTMLVideoElement, ts: number): Pt[] | null {
  const r = t.detectForVideo(video, ts);
  return r.landmarks?.[0] ?? null;
}
