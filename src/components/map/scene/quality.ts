/** Three levels of detail and the rule that chooses between them from measured frame times. Pure. */

export type Tier = "low" | "medium" | "high";

export type Quality = {
  /** Squares per side of a ground node. */
  cells: number;
  /** How far fine ground reaches. */
  range: number;
  maxPixelRatio: number;
  /** Octaves of the slope texture. */
  gullies: 0 | 1 | 2;
  /** Grain of grass and rock near the eye, 0..1. */
  detail: number;
  /** Mountain shadows: size of the picture relative to the elevation grid, steps of a ray, change of the sun that redraws it. */
  shadeScale: number;
  shadeSteps: number;
  shadeDegrees: number;
  shadeStrips: number;
  /** Shadow map of the models, pixels; 0 = none. */
  modelShadow: number;
  anisotropy: number;
};

export const QUALITY: Record<Tier, Quality> = {
  high: { cells: 32, range: 1, maxPixelRatio: 2, gullies: 2, detail: 1, shadeScale: 0.5, shadeSteps: 110, shadeDegrees: 0.12, shadeStrips: 1, modelShadow: 2048, anisotropy: 8 },
  medium: { cells: 24, range: 0.85, maxPixelRatio: 1.5, gullies: 1, detail: 1, shadeScale: 0.25, shadeSteps: 60, shadeDegrees: 0.35, shadeStrips: 4, modelShadow: 1024, anisotropy: 4 },
  low: { cells: 16, range: 0.8, maxPixelRatio: 1, gullies: 0, detail: 0.6, shadeScale: 0.25, shadeSteps: 40, shadeDegrees: 0.8, shadeStrips: 4, modelShadow: 0, anisotropy: 2 },
};

const ORDER: readonly Tier[] = ["low", "medium", "high"];

/** A phone starts in the middle and is measured; a computer starts at the top. */
export function firstTier(device: { coarsePointer: boolean; memoryGb: number | undefined; cores: number | undefined }): Tier {
  if ((device.memoryGb ?? 8) <= 2 || (device.cores ?? 8) <= 3) return "low";
  return device.coarsePointer ? "medium" : "high";
}

export const FRAMES_PER_VERDICT = 45;
/** Slower than this the picture visibly stutters on a 60 Hz screen: 22 frames a second and less goes down at once. */
const SLOW_MS = 26;
const FAST_MS = 17.6;
const VERDICTS_TO_RISE = 4;

/** Collects frame times while the picture moves and says when to change the level. Never goes back up to a level that was too slow. */
export class QualityGovernor {
  private frames: number[] = [];
  private good = 0;
  private ceiling: number;

  constructor(
    public tier: Tier,
    ceiling: Tier = "high",
  ) {
    this.ceiling = ORDER.indexOf(ceiling);
  }

  /** Milliseconds since the previous frame of a continuous movement. Returns the new level when it changes. */
  push(ms: number): Tier | null {
    // A single long frame is the page doing something else.
    if (ms > 250) return null;
    this.frames.push(ms);
    if (this.frames.length < FRAMES_PER_VERDICT) return null;
    const median = medianOf(this.frames);
    this.frames = [];
    const level = ORDER.indexOf(this.tier);
    if (median > SLOW_MS && level > 0) {
      this.ceiling = level - 1;
      this.good = 0;
      return this.change(level - 1);
    }
    this.good = median <= FAST_MS ? this.good + 1 : 0;
    if (this.good >= VERDICTS_TO_RISE && level < this.ceiling) {
      this.good = 0;
      return this.change(level + 1);
    }
    return null;
  }

  /** The movement has stopped: what was collected says nothing about the next one. */
  pause() {
    this.frames = [];
  }

  private change(level: number): Tier {
    this.tier = ORDER[level];
    return this.tier;
  }
}

export function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
