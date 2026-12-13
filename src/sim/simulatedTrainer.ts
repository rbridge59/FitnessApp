import type { BikeData, Trainer } from '../ble/ftms';

/** Pretend trainer for testing without hardware. Power comes from a slider in the UI. */
export class SimulatedTrainer implements Trainer {
  readonly name = 'Simulated trainer';
  onData: (d: BikeData) => void = () => {};
  targetPower = 180;
  lastGrade = 0;
  /** Set while in ERG mode: the simulated rider then produces this power. */
  ergWatts: number | null = null;
  private timer: ReturnType<typeof setInterval>;

  constructor() {
    this.timer = setInterval(() => {
      const power = Math.max(0, Math.round((this.ergWatts ?? this.targetPower) + (Math.random() - 0.5) * 12));
      this.onData({ power, cadence: power > 0 ? 85 + Math.round((Math.random() - 0.5) * 4) : 0 });
    }, 1000);
  }

  async setResistance(r: { gradePct: number }) { this.lastGrade = r.gradePct; this.ergWatts = null; }
  async setTargetPower(watts: number) { this.ergWatts = watts; }
  disconnect() { clearInterval(this.timer); }
}

/** Pretend heart rate that drifts towards a level set by power. */
export function simulatedHeartRate(prev: number, power: number): number {
  const target = 60 + power * 0.45;
  return prev + (target - prev) * 0.004;
}
