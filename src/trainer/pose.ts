// Exercise logic for the personal trainer: joint angles from body landmarks, rep counting and form cues.
// Landmarks follow the 33-point BlazePose layout; x and y are 0..1 across the camera image.
export interface Pt { x: number; y: number; z?: number; visibility?: number }

export const L = {
  nose: 0, lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
  lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28,
} as const;

/** Bones to draw for the skeleton overlay. */
export const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];

/** Angle at b (degrees) between b→a and b→c. `aspect` = image width / height, so angles are true on screen. */
export function angle(a: Pt, b: Pt, c: Pt, aspect = 1): number {
  const v1x = (a.x - b.x) * aspect, v1y = a.y - b.y, v2x = (c.x - b.x) * aspect, v2y = c.y - b.y;
  const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (!d) return 180;
  return (Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * 180) / Math.PI;
}
/** Angle of the line a→b away from vertical (0 = upright), in degrees. */
export function fromVertical(a: Pt, b: Pt, aspect = 1): number {
  return (Math.atan2(Math.abs((b.x - a.x) * aspect), Math.abs(b.y - a.y)) * 180) / Math.PI;
}
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1) });
const seen = (p: Pt) => (p.visibility ?? 1) > 0.5;

/** The better-seen side's joints (people are often side-on to the camera for push-ups and planks). */
function side(lm: Pt[]) {
  const l = (lm[L.lShoulder].visibility ?? 1) + (lm[L.lHip].visibility ?? 1) + (lm[L.lKnee].visibility ?? 1);
  const r = (lm[L.rShoulder].visibility ?? 1) + (lm[L.rHip].visibility ?? 1) + (lm[L.rKnee].visibility ?? 1);
  return l >= r
    ? { s: lm[L.lShoulder], e: lm[L.lElbow], w: lm[L.lWrist], h: lm[L.lHip], k: lm[L.lKnee], a: lm[L.lAnkle] }
    : { s: lm[L.rShoulder], e: lm[L.rElbow], w: lm[L.rWrist], h: lm[L.rHip], k: lm[L.rKnee], a: lm[L.rAnkle] };
}

export interface Exercise {
  id: string; name: string; kind: 'reps' | 'hold';
  /** How to stand: shown before the set. */
  setup: string;
  /** Joints that must be visible. */
  needs: number[];
  /** The value tracked for reps (usually a joint angle). Rep = goes below `down`, then back above `up`. */
  metric: (lm: Pt[], aspect: number) => number;
  down: number; up: number;
  /** For a "hold" exercise: is the position good right now? */
  holding?: (lm: Pt[], aspect: number) => boolean;
  /** Form problems right now. */
  cues: (lm: Pt[], aspect: number, phase: Phase) => string[];
  /** Spoken if a rep never got deep enough. */
  shallow?: { below: number; say: string };
  met: number;
  /** Equipment. `dumbbells` = how many dumbbells are lifted at once (for volume). */
  equip?: { dumbbells?: 1 | 2; bench?: boolean };
}
export type Phase = 'up' | 'down';

/**
 * Knee bend as an angle-like value (180 = straight, 90 = thighs level). Facing the camera the knee bends
 * towards the lens and the 2D angle hardly changes, so also use how far the hip has dropped towards knee
 * height, which works from the front and the side. The smaller (more bent) reading wins.
 */
function kneeBend(h: Pt, k: Pt, a: Pt, asp: number) {
  const shin = Math.max(0.02, a.y - k.y);
  const drop = Math.max(0, Math.min(1, (k.y - h.y) / shin));
  return Math.min(angle(h, k, a, asp), 90 + 90 * drop);
}
const knees = (lm: Pt[], asp: number) => Math.min(kneeBend(lm[L.lHip], lm[L.lKnee], lm[L.lAnkle], asp), kneeBend(lm[L.rHip], lm[L.rKnee], lm[L.rAnkle], asp));
const kneesAvg = (lm: Pt[], asp: number) => (kneeBend(lm[L.lHip], lm[L.lKnee], lm[L.lAnkle], asp) + kneeBend(lm[L.rHip], lm[L.rKnee], lm[L.rAnkle], asp)) / 2;
const elbows = (lm: Pt[], asp: number) => (angle(lm[L.lShoulder], lm[L.lElbow], lm[L.lWrist], asp) + angle(lm[L.rShoulder], lm[L.rElbow], lm[L.rWrist], asp)) / 2;
const bodyLine = (lm: Pt[], asp: number) => { const j = side(lm); return angle(j.s, j.h, j.a, asp); };
const LEGS = [L.lHip, L.rHip, L.lKnee, L.rKnee, L.lAnkle, L.rAnkle];
const ARMS = [L.lShoulder, L.rShoulder, L.lElbow, L.rElbow, L.lWrist, L.rWrist];

export const EXERCISES: Exercise[] = [
  {
    id: 'squat', name: 'Squats', kind: 'reps', met: 5,
    setup: 'Face the camera, feet shoulder-width apart, whole body in view.',
    needs: [L.lShoulder, L.rShoulder, ...LEGS],
    metric: kneesAvg, down: 105, up: 160,
    shallow: { below: 120, say: 'Try to sit a little deeper' },
    cues: (lm, asp, phase) => {
      const out: string[] = [];
      if (phase === 'down') {
        const kneeW = Math.abs(lm[L.lKnee].x - lm[L.rKnee].x), ankleW = Math.abs(lm[L.lAnkle].x - lm[L.rAnkle].x);
        if (kneeW < ankleW * 0.75) out.push('Push your knees out');
        if (fromVertical(mid(lm[L.lHip], lm[L.rHip]), mid(lm[L.lShoulder], lm[L.rShoulder]), asp) > 50) out.push('Keep your chest up');
      }
      return out;
    },
  },
  {
    id: 'pushup', name: 'Push-ups', kind: 'reps', met: 8,
    setup: 'Side-on to the camera, hands under shoulders, body in a straight line.',
    needs: [], // checked on the better side in inView()
    metric: (lm, asp) => { const j = side(lm); return angle(j.s, j.e, j.w, asp); }, down: 95, up: 150,
    shallow: { below: 110, say: 'Lower your chest a bit further' },
    cues: (lm, asp) => {
      const j = side(lm); const line = angle(j.s, j.h, j.a, asp);
      if (line < 155) return [j.h.y > (j.s.y + j.a.y) / 2 ? 'Lift your hips, keep a straight line' : 'Lower your hips a little'];
      return [];
    },
  },
  {
    id: 'lunge', name: 'Lunges', kind: 'reps', met: 5,
    setup: 'Side-on to the camera. Step forward and lower the back knee, alternate legs.',
    needs: [L.lShoulder, L.rShoulder, ...LEGS],
    metric: knees, down: 105, up: 155,
    shallow: { below: 120, say: 'Drop the back knee a little lower' },
    cues: (lm, asp, phase) => (phase === 'down' && fromVertical(mid(lm[L.lHip], lm[L.rHip]), mid(lm[L.lShoulder], lm[L.rShoulder]), asp) > 25 ? ['Keep your body upright'] : []),
  },
  {
    id: 'curl', name: 'Bicep curls', kind: 'reps', met: 3.5, equip: { dumbbells: 2 },
    setup: 'Face the camera, arms by your sides, with or without dumbbells.',
    needs: ARMS,
    // Inverted so "down" means the curled position: 180 - elbow angle.
    metric: (lm, asp) => 180 - elbows(lm, asp), down: 180 - 140, up: 180 - 60,
    cues: (lm, asp) => {
      const drift = Math.max(fromVertical(lm[L.lShoulder], lm[L.lElbow], asp), fromVertical(lm[L.rShoulder], lm[L.rElbow], asp));
      return drift > 35 ? ['Keep your elbows by your sides'] : [];
    },
  },
  {
    id: 'press', name: 'Shoulder press', kind: 'reps', met: 4, equip: { dumbbells: 2 },
    setup: 'Face the camera, hands at shoulder height, then press overhead.',
    needs: ARMS,
    metric: elbows, down: 95, up: 155,
    cues: (lm) => (Math.abs(lm[L.lWrist].y - lm[L.rWrist].y) > 0.08 ? ['Press both arms evenly'] : []),
  },
  {
    id: 'jacks', name: 'Jumping jacks', kind: 'reps', met: 8,
    setup: 'Face the camera, whole body in view.',
    needs: [...ARMS, ...LEGS],
    // 0 = closed (arms down, feet together) .. 100 = open (arms up, feet wide).
    metric: (lm) => {
      const shW = Math.abs(lm[L.lShoulder].x - lm[L.rShoulder].x) || 0.1;
      const arms = Math.max(0, Math.min(1, ((lm[L.lShoulder].y + lm[L.rShoulder].y) / 2 - (lm[L.lWrist].y + lm[L.rWrist].y) / 2) / (shW * 1.5) + 0.5));
      const feet = Math.max(0, Math.min(1, (Math.abs(lm[L.lAnkle].x - lm[L.rAnkle].x) / shW - 0.8) / 1.0));
      return 100 - (arms * 50 + feet * 50);
    },
    down: 35, up: 70,
    cues: () => [],
  },
  {
    id: 'plank', name: 'Plank', kind: 'hold', met: 4,
    setup: 'Side-on to the camera, on your forearms, body straight from shoulders to heels.',
    needs: [],
    metric: bodyLine, down: 0, up: 0,
    holding: (lm, asp) => { const j = side(lm); return angle(j.s, j.h, j.a, asp) > 160 && fromVertical(j.s, j.a, asp) > 55; },
    cues: (lm, asp) => {
      const j = side(lm); if (fromVertical(j.s, j.a, asp) <= 55) return ['Get into position, side-on to the camera'];
      const line = angle(j.s, j.h, j.a, asp);
      if (line < 160) return [j.h.y > (j.s.y + j.a.y) / 2 ? 'Lift your hips' : 'Lower your hips'];
      return [];
    },
  },
  // ---- Dumbbells and bench ----
  {
    id: 'goblet', name: 'Goblet squats', kind: 'reps', met: 5, equip: { dumbbells: 1 },
    setup: 'Face the camera, hold one dumbbell at your chest, feet shoulder-width apart.',
    needs: [L.lShoulder, L.rShoulder, ...LEGS],
    metric: kneesAvg, down: 105, up: 160,
    shallow: { below: 120, say: 'Sit a little deeper' },
    cues: (lm, asp, phase) => (phase === 'down' && fromVertical(mid(lm[L.lHip], lm[L.rHip]), mid(lm[L.lShoulder], lm[L.rShoulder]), asp) > 45 ? ['Keep your chest up'] : []),
  },
  {
    id: 'bench', name: 'Dumbbell bench press', kind: 'reps', met: 5, equip: { dumbbells: 2, bench: true },
    setup: 'Lie on the bench side-on to the camera, dumbbells above your chest.',
    needs: [],
    metric: (lm, asp) => { const j = side(lm); return angle(j.s, j.e, j.w, asp); }, down: 95, up: 150,
    shallow: { below: 110, say: 'Lower the weights a little further' },
    cues: () => [],
  },
  {
    id: 'row', name: 'Dumbbell rows', kind: 'reps', met: 4.5, equip: { dumbbells: 1, bench: true },
    setup: 'Side-on to the camera, one knee and hand on the bench, back flat, dumbbell hanging.',
    needs: [],
    // Inverted: rowing up bends the elbow.
    metric: (lm, asp) => { const j = side(lm); return 180 - angle(j.s, j.e, j.w, asp); }, down: 180 - 140, up: 180 - 90,
    cues: (lm, asp) => { const j = side(lm); return fromVertical(j.h, j.s, asp) < 45 ? ['Hinge forward, keep your back flat'] : []; },
  },
  {
    id: 'rdl', name: 'Romanian deadlifts', kind: 'reps', met: 5, equip: { dumbbells: 2 },
    setup: 'Side-on to the camera, dumbbells in front of your thighs, soft knees.',
    needs: [],
    metric: (lm, asp) => { const j = side(lm); return angle(j.s, j.h, j.k, asp); }, down: 115, up: 160,
    shallow: { below: 130, say: 'Hinge a little further, push your hips back' },
    cues: (lm, asp, phase) => { const j = side(lm); return phase === 'down' && angle(j.h, j.k, j.a, asp) < 135 ? ['Keep your legs straighter, hinge at the hips'] : []; },
  },
  {
    id: 'raise', name: 'Lateral raises', kind: 'reps', met: 3.5, equip: { dumbbells: 2 },
    setup: 'Face the camera, dumbbells by your sides, raise them out to shoulder height.',
    needs: ARMS,
    // Inverted: raising the arm opens the hip–shoulder–elbow angle.
    metric: (lm, asp) => 180 - (angle(lm[L.lHip], lm[L.lShoulder], lm[L.lElbow], asp) + angle(lm[L.rHip], lm[L.rShoulder], lm[L.rElbow], asp)) / 2,
    down: 180 - 75, up: 180 - 30,
    cues: (lm, asp) => (Math.max(angle(lm[L.lHip], lm[L.lShoulder], lm[L.lElbow], asp), angle(lm[L.rHip], lm[L.rShoulder], lm[L.rElbow], asp)) > 110 ? ['Stop at shoulder height'] : []),
  },
  {
    id: 'split', name: 'Bulgarian split squats', kind: 'reps', met: 5.5, equip: { dumbbells: 2, bench: true },
    setup: 'Side-on to the camera, back foot on the bench, dumbbells by your sides. Swap legs halfway.',
    needs: [L.lShoulder, L.rShoulder, ...LEGS],
    metric: knees, down: 105, up: 155,
    shallow: { below: 120, say: 'Drop a little lower' },
    cues: (lm, asp, phase) => (phase === 'down' && fromVertical(mid(lm[L.lHip], lm[L.rHip]), mid(lm[L.lShoulder], lm[L.rShoulder]), asp) > 30 ? ['Keep your body upright'] : []),
  },
];
export const exerciseById = (id: string) => EXERCISES.find((e) => e.id === id)!;

/** Are the joints this exercise needs in view? Side-on exercises only need one side. */
export function inView(ex: Exercise, lm: Pt[]): boolean {
  if (['pushup', 'plank', 'bench', 'row', 'rdl'].includes(ex.id)) { const j = side(lm);
    if (![j.s, j.h, j.a].every(seen)) return false;
    if (ex.id === 'plank') return true;
    if (ex.id === 'rdl') return seen(j.k);
    return [j.e, j.w].every(seen); }
  return ex.needs.every((i) => seen(lm[i]));
}

export interface RepEvent { rep: number; score: number; issues: string[]; shallow: boolean }

/** Counts reps with hysteresis and scores each one for form. Feed it one frame at a time. */
export class RepCounter {
  reps = 0; phase: Phase = 'up'; value = 0; scores: number[] = [];
  holdS = 0; holdingNow = false;
  private smooth: number | null = null; private extreme = Infinity; private issues = new Set<string>(); private frames = 0; private badFrames = 0;
  private lastT = 0;
  ex: Exercise;
  constructor(ex: Exercise) { this.ex = ex; }

  /** Returns a finished rep, if this frame completed one. `cues` are the current form problems. */
  update(lm: Pt[], aspect: number, tMs: number): { rep?: RepEvent; cues: string[] } {
    const ex = this.ex;
    const dt = this.lastT ? Math.min(0.5, (tMs - this.lastT) / 1000) : 0; this.lastT = tMs;
    const raw = ex.metric(lm, aspect);
    this.smooth = this.smooth === null ? raw : this.smooth * 0.6 + raw * 0.4;
    this.value = this.smooth;
    const cues = ex.cues(lm, aspect, this.phase);
    if (ex.kind === 'hold') {
      this.holdingNow = !!ex.holding?.(lm, aspect);
      if (this.holdingNow) this.holdS += dt;
      return { cues };
    }
    this.frames++; if (cues.length) { this.badFrames++; cues.forEach((c) => this.issues.add(c)); }
    if (this.phase === 'up') {
      if (this.value < ex.down) { this.phase = 'down'; this.extreme = this.value; }
      // A dip that never reached "down" but went part way: remember the lowest point.
      else this.extreme = Math.min(this.extreme, this.value);
      if (this.value > ex.up && this.extreme < Infinity && ex.shallow && this.extreme < ex.up - 15 && this.extreme > ex.down) {
        const say = ex.shallow.say; this.extreme = Infinity; this.issues.clear(); this.frames = this.badFrames = 0;
        return { cues: [say] };
      }
      if (this.value > ex.up) this.extreme = Infinity;
    } else {
      this.extreme = Math.min(this.extreme, this.value);
      if (this.value > ex.up) {
        this.phase = 'up'; this.reps++;
        const shallow = !!ex.shallow && this.extreme > ex.shallow.below;
        const score = Math.max(0, Math.round(100 - (this.frames ? (this.badFrames / this.frames) * 60 : 0) - (shallow ? 25 : 0)));
        this.scores.push(score);
        const ev: RepEvent = { rep: this.reps, score, issues: [...this.issues], shallow };
        this.issues.clear(); this.frames = this.badFrames = 0; this.extreme = Infinity;
        return { rep: ev, cues };
      }
    }
    return { cues };
  }
  get avgScore() { return this.scores.length ? Math.round(this.scores.reduce((a, b) => a + b, 0) / this.scores.length) : 0; }
}
