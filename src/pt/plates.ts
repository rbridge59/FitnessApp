// Plate maths and gyms. Each gym keeps its own plates, bars, dumbbells and machine stacks, so the
// weight you're told to lift is one you can actually load there, and the bar shows what goes on each side.
import type { Equip } from './programme';

export interface PlatePair { kg: number; pairs: number }
export interface MachineStack { name: string; stack: number[] }
export interface Gym {
  id: string; name: string;
  plates: PlatePair[];
  bars: Partial<Record<'barbell' | 'ez' | 'trap' | 'smith', number>>;
  dumbbells: number[];
  machines: MachineStack[];
  /** Where it is, so the app can pick the gym you're standing in. */
  lat?: number; lon?: number;
}

export const DEFAULT_BARS = { barbell: 20, ez: 10, trap: 25, smith: 15 } as const;
const BAR_LABEL: Record<keyof typeof DEFAULT_BARS, string> = { barbell: 'Barbell', ez: 'EZ bar', trap: 'Trap bar', smith: 'Smith machine' };
export const barLabel = (k: keyof typeof DEFAULT_BARS) => BAR_LABEL[k];

/** A typical commercial gym. People edit this to match what they really have. */
export function defaultGym(name = 'My gym'): Gym {
  return {
    id: `gym-${Date.now().toString(36)}`, name,
    plates: [25, 20, 15, 10, 5, 2.5, 1.25].map((kg) => ({ kg, pairs: kg >= 15 ? 3 : 2 })),
    bars: { ...DEFAULT_BARS },
    dumbbells: [2, 4, 6, 8, 10, 12, 12.5, 14, 16, 17.5, 18, 20, 22.5, 25, 27.5, 30, 32.5, 35, 37.5, 40].filter((v, i, a) => a.indexOf(v) === i),
    machines: [],
  };
}
/** Home set-up: adjustable dumbbells, no barbell. */
export function homeGym(): Gym {
  return { ...defaultGym('Home'), plates: [], bars: {}, dumbbells: [2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 24], machines: [] };
}

/** What an exercise is loaded with, guessed from its name. */
export function guessEquip(name: string): Equip {
  const n = name.toLowerCase();
  if (/dumbbell|\bdb\b|goblet|arnold|lateral raise|hammer curl|\bfly\b|flye|kettlebell/.test(n)) return 'dumbbell';
  if (/smith/.test(n)) return 'smith';
  if (/trap bar|hex bar/.test(n)) return 'trap';
  if (/ez[- ]?bar|ez curl|skull ?crusher/.test(n)) return 'ez';
  if (/machine|cable|pulldown|pull-down|leg press|leg curl|leg extension|pec deck|seated row|lat row|hack squat|chest press|pushdown/.test(n)) return 'machine';
  if (/push-?up|press-?up|pull-?up|chin-?up|plank|\bdips?\b|bodyweight|sit-?up|crunch|dead bug|bridge|burpee|jacks|mountain climber|hang/.test(n)) return 'body';
  if (/barbell|bench press|squat|deadlift|overhead press|\bohp\b|military press|bent[- ]over row|pendlay|hip thrust|good morning|power clean|snatch|clean and/.test(n)) return 'barbell';
  return 'other';
}
export const isBar = (e: Equip): e is 'barbell' | 'ez' | 'trap' | 'smith' => e === 'barbell' || e === 'ez' || e === 'trap' || e === 'smith';

const U = 0.25; // work in quarter-kilo units so 1.25 kg plates are exact
const toU = (kg: number) => Math.round(kg / U);

/**
 * Plates for one side of the bar to make `totalKg` (bar included), using the pairs this gym has.
 * Finds the closest load it can make (never more plates than you own), preferring the lighter one on a tie.
 */
export function loadBar(totalKg: number, barKg: number, plates: PlatePair[]): { perSide: number[]; totalKg: number; exact: boolean } {
  const target = Math.max(0, toU((totalKg - barKg) / 2));
  const sizes = [...plates].filter((p) => p.kg > 0 && p.pairs > 0).sort((a, b) => b.kg - a.kg);
  // best[s] = fewest plates to make s units per side; from[s] = the plate used to get there.
  const cap = target + toU(sizes[0]?.kg ?? 0);
  const best = new Array<number>(cap + 1).fill(Infinity); best[0] = 0;
  const used: number[][] = new Array(cap + 1); used[0] = [];
  for (const p of sizes) {
    const u = toU(p.kg);
    for (let c = 0; c < p.pairs; c++) {
      for (let s = cap; s >= u; s--) {
        if (best[s - u] + 1 < best[s] && (used[s - u].filter((x) => x === p.kg).length < p.pairs)) { best[s] = best[s - u] + 1; used[s] = [...used[s - u], p.kg]; }
      }
    }
  }
  let pick = 0;
  for (let s = 0; s <= cap; s++) if (best[s] < Infinity && (Math.abs(s - target) < Math.abs(pick - target))) pick = s;
  const perSide = (used[pick] ?? []).sort((a, b) => b - a);
  const total = barKg + 2 * pick * U;
  return { perSide, totalKg: Math.round(total * 100) / 100, exact: pick === target };
}

const nearest = (list: number[], kg: number) => list.reduce((b, x) => (Math.abs(x - kg) < Math.abs(b - kg) || (Math.abs(x - kg) === Math.abs(b - kg) && x < b) ? x : b), list[0]);
const findMachine = (gym: Gym, name: string) => gym.machines.find((m) => m.stack.length && name.toLowerCase().includes(m.name.toLowerCase().trim()) && m.name.trim());

/** The nearest weight this gym can actually give you for this exercise. */
export function roundToGym(kg: number, equip: Equip, gym: Gym | null, name = ''): number {
  if (!gym || !(kg > 0)) return kg;
  if (isBar(equip)) { const bar = gym.bars[equip]; if (bar != null && gym.plates.length) return loadBar(kg, bar, gym.plates).totalKg; }
  if (equip === 'dumbbell' && gym.dumbbells.length) return nearest(gym.dumbbells, kg);
  const m = findMachine(gym, name); if (m) return nearest(m.stack, kg);
  return Math.round(kg * 2) / 2;
}

/** The next weight up from `kg` that this gym can load (the smallest real jump). */
export function nextUp(kg: number, equip: Equip, gym: Gym | null, name = ''): number {
  const plain = kg + (kg < 10 ? 1 : 2.5);
  if (!gym) return plain;
  if (isBar(equip)) {
    const bar = gym.bars[equip];
    if (bar != null && gym.plates.length) {
      const small = Math.min(...gym.plates.filter((p) => p.pairs > 0).map((p) => p.kg));
      for (let t = kg + 2 * small; t <= kg + 20; t += 2 * small) { const r = loadBar(t, bar, gym.plates); if (r.exact && r.totalKg > kg) return r.totalKg; }
    }
    return plain;
  }
  const list = equip === 'dumbbell' ? gym.dumbbells : findMachine(gym, name)?.stack ?? [];
  const up = [...list].sort((a, b) => a - b).find((x) => x > kg + 1e-9);
  return up ?? plain;
}

/** A line to show under a set: which plates go on each side, or the dumbbell to grab. */
export function loadingHint(kg: number, equip: Equip, gym: Gym | null, name = ''): string {
  if (!(kg > 0)) return '';
  if (isBar(equip)) {
    const bar = gym?.bars[equip] ?? DEFAULT_BARS[equip];
    if (kg < bar) return `Lighter than the ${bar} kg bar`;
    const r = loadBar(kg, bar, gym?.plates?.length ? gym.plates : defaultGym().plates);
    const side = r.perSide.length ? ` + ${r.perSide.join(', ')} each side` : ' only';
    return `${bar} kg ${barLabel(equip).toLowerCase()}${side}${r.exact ? '' : ` (makes ${r.totalKg} kg)`}`;
  }
  if (equip === 'dumbbell' && gym?.dumbbells.length) { const d = nearest(gym.dumbbells, kg); return d === kg ? '' : `Nearest dumbbell: ${d} kg`; }
  const m = gym && findMachine(gym, name);
  if (m) { const s = nearest(m.stack, kg); return s === kg ? '' : `Nearest on the stack: ${s} kg`; }
  return '';
}

/** Distance in metres between two points. */
export function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/** The gym you're standing in (within 300 m), if any. */
export function gymAt(gyms: Gym[], at: { lat: number; lon: number }): Gym | null {
  let best: Gym | null = null, d = 300;
  for (const g of gyms) if (g.lat != null && g.lon != null) { const m = metres(at, { lat: g.lat, lon: g.lon }); if (m < d) { d = m; best = g; } }
  return best;
}
