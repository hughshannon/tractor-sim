export type QualityLevel = 'low' | 'medium' | 'high';
export type QualityMode = 'auto' | QualityLevel;

export interface QualitySettings {
  /** Upper limit on rendered pixels per CSS pixel. */
  pixelRatio: number;
  /** Distances (m) at which crops switch to the medium and then the coarse model. */
  cropLod: [number, number];
  /** Crops shrink away before this distance (m); only their colour on the soil remains. */
  cropDistance: number;
  /** Crops nearer than this (m) cast shadows; 0 for none. */
  cropShadows: number;
  shadowMap: number;
  /** Share of dust and debris particles to spawn. */
  particles: number;
  /** Blurred glass behind the HUD panels. */
  hudBlur: boolean;
}

export const QUALITY: Record<QualityLevel, QualitySettings> = {
  high: { pixelRatio: 2, cropLod: [24, 55], cropDistance: 260, cropShadows: 55, shadowMap: 2048, particles: 1, hudBlur: true },
  medium: { pixelRatio: 1.25, cropLod: [15, 36], cropDistance: 130, cropShadows: 28, shadowMap: 1024, particles: 0.7, hudBlur: false },
  low: { pixelRatio: 1, cropLod: [0, 26], cropDistance: 75, cropShadows: 0, shadowMap: 1024, particles: 0.4, hudBlur: false },
};

export const QUALITY_MODES: QualityMode[] = ['auto', 'low', 'medium', 'high'];

/** What auto mode steps through, cheapest first. The last resort is low detail drawn at a reduced resolution. */
const STEPS: { level: QualityLevel; scale: number }[] = [
  { level: 'low', scale: 0.6 },
  { level: 'low', scale: 0.8 },
  { level: 'low', scale: 1 },
  { level: 'medium', scale: 1 },
  { level: 'high', scale: 1 },
];
export const START_STEP = 3;

/** Seconds of play averaged for each decision. */
const WINDOW = 2;
/** Step down when frames average slower than this, and up when they hold faster than this (ms). */
const SLOW_MS = 24;
const FAST_MS = 17.8;
const FAST_WINDOWS = 5;

/**
 * Picks a quality step from measured frame times. It drops quickly, climbs slowly, and never climbs back
 * to a step that proved too slow, so it settles instead of flickering between two looks.
 */
export class AutoQuality {
  private time = 0;
  private frames = 0;
  private fast = 0;
  private ceiling = STEPS.length - 1;
  /** Frames right after a change are not representative. */
  private settle = 1;

  constructor(public step = START_STEP) {
    this.step = Math.max(0, Math.min(STEPS.length - 1, Math.round(step)));
  }

  get current(): { level: QualityLevel; scale: number } {
    return STEPS[this.step];
  }

  /** Feed one frame's duration in seconds. Returns true when the step changed. */
  frame(seconds: number): boolean {
    // A long gap is a hidden tab or a stall, not a frame rate.
    if (seconds > 1) return false;
    if (this.settle > 0) {
      this.settle -= seconds;
      return false;
    }
    this.time += seconds;
    this.frames++;
    if (this.time < WINDOW) return false;
    const ms = (this.time / this.frames) * 1000;
    this.time = this.frames = 0;
    if (ms > SLOW_MS && this.step > 0) {
      // Far too slow: skip a step to get playable sooner.
      const to = Math.max(0, this.step - (ms > 50 ? 2 : 1));
      this.ceiling = this.step - 1;
      return this.go(to);
    }
    this.fast = ms < FAST_MS ? this.fast + 1 : 0;
    if (this.fast >= FAST_WINDOWS && this.step < this.ceiling) return this.go(this.step + 1);
    return false;
  }

  private go(step: number): boolean {
    this.step = step;
    this.fast = 0;
    this.settle = 1;
    return true;
  }
}
