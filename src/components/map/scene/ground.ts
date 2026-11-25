/** Heights of the scene on the CPU: markers, roads, the car and the camera stand on the same ground the GPU draws. Pure. */
import { EXAGGERATION, type Ground, type GroundRect } from "./geo";
import { fromHalf } from "./half";
import { HEIGHT_BASE_M } from "./heights";

/**
 * A model that brings its own ground. In the middle the ground is the model's; between the two shares of the radius it turns
 * into the real terrain, so the rim of a model lies on any slope. `grow` 0..1 = how far the model has risen.
 */
export type Pad = Ground & { radius: number; y: number; grow: number };

export const PAD_FULL = 0.7;
export const PAD_RIM = 0.97;
/** The terrain under a model goes down by this share of its radius, out of sight. */
export const PAD_DEPTH = 0.42;
export const MAX_PADS = 4;

export type Elevation = { width: number; height: number; heights: readonly Uint16Array[]; rect: GroundRect };

/** 1 where the model's ground counts, 0 where the terrain does. */
export function padWeight(distance: number, radius: number): number {
  const t = Math.min(1, Math.max(0, (distance / radius - PAD_FULL) / (PAD_RIM - PAD_FULL)));
  return 1 - t * t * (3 - 2 * t);
}

export class GroundSampler {
  constructor(private readonly terrain: Elevation) {}

  /** Height of the terrain. The plateau of a model is made from the same elevations, so this holds next to it too. */
  at(x: number, z: number): number {
    const { rect, width, height, heights } = this.terrain;
    const u = ((x - rect.minX) / rect.width) * width - 0.5;
    const v = ((z - rect.minZ) / rect.depth) * height - 0.5;
    const x0 = Math.floor(u);
    const y0 = Math.floor(v);
    const at = (tx: number, ty: number) =>
      fromHalf(heights[0][Math.min(height - 1, Math.max(0, ty)) * width + Math.min(width - 1, Math.max(0, tx))]);
    const fx = u - x0;
    const fy = v - y0;
    const metres =
      (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    return ((metres + HEIGHT_BASE_M) / 1000) * EXAGGERATION;
  }

  /** Is the straight line from one point to another above the ground? */
  sees(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, clearance: number): boolean {
    const steps = 48;
    for (let i = 2; i < steps; i += 1) {
      const t = i / steps;
      const x = from.x + (to.x - from.x) * t;
      const z = from.z + (to.z - from.z) * t;
      if (from.y + (to.y - from.y) * t < this.at(x, z) - clearance) return false;
    }
    return true;
  }
}
