/**
 * Which squares of ground to draw, and how fine (CDLOD). Pure. Every square is the same small grid; a square of
 * the next level is twice as large. The shader slides the vertices of a level onto the next one before its range
 * ends, so neighbours always meet without cracks and nothing pops.
 */
import { BLOCK } from "./heights";
import type { GroundRect } from "./geo";

/** Squares per side of a node's grid are set by the quality tier; a level's range is this many node sizes. */
export const RANGE_NODES = 6;
export const NODE_STRIDE = 4;

export type QuadInput = {
  width: number;
  height: number;
  rect: GroundRect;
  cellKm: number;
  blockMin: Float32Array;
  blockMax: Float32Array;
  /** Metres → scene height. */
  toY: (metres: number) => number;
};

type Level = { columns: number; rows: number; min: Float32Array; max: Float32Array };

export type Plane = { x: number; y: number; z: number; w: number };

export class Quadtree {
  readonly leafSize: number;
  private readonly levels: Level[] = [];
  private readonly rect: GroundRect;
  private readonly lowered: number;

  /** `lowered` = how far pads may take the ground below its real height. */
  constructor(input: QuadInput, lowered = 1) {
    this.rect = input.rect;
    this.lowered = lowered;
    this.leafSize = input.cellKm * BLOCK;
    let level: Level = {
      columns: Math.ceil(input.width / BLOCK),
      rows: Math.ceil(input.height / BLOCK),
      min: input.blockMin.map(input.toY),
      max: input.blockMax.map(input.toY),
    };
    this.levels.push(level);
    while (level.columns > 3 || level.rows > 3) {
      level = merge(level);
      this.levels.push(level);
    }
  }

  get depth(): number {
    return this.levels.length;
  }

  rangeOf(level: number, quality: number): number {
    return this.leafSize * RANGE_NODES * quality * 2 ** level;
  }

  /** Fills `out` with x, z, size, level per node and returns how many. */
  select(camera: { x: number; y: number; z: number }, planes: readonly Plane[], quality: number, out: Float32Array): number {
    let count = 0;
    const capacity = Math.floor(out.length / NODE_STRIDE);
    const visit = (level: number, column: number, row: number) => {
      const { columns, rows, min, max } = this.levels[level];
      if (column >= columns || row >= rows) return;
      const size = this.leafSize * 2 ** level;
      const x = this.rect.minX + column * size;
      const z = this.rect.minZ + row * size;
      if (x >= this.rect.minX + this.rect.width || z >= this.rect.minZ + this.rect.depth) return;
      const low = min[row * columns + column] - this.lowered;
      const high = max[row * columns + column];
      if (!boxVisible(planes, x, low, z, x + size, high, z + size)) return;

      const dx = Math.max(x - camera.x, 0, camera.x - x - size);
      const dy = Math.max(low - camera.y, 0, camera.y - high);
      const dz = Math.max(z - camera.z, 0, camera.z - z - size);
      const distance = Math.hypot(dx, dy, dz);
      if (level > 0 && distance < this.rangeOf(level - 1, quality)) {
        visit(level - 1, column * 2, row * 2);
        visit(level - 1, column * 2 + 1, row * 2);
        visit(level - 1, column * 2, row * 2 + 1);
        visit(level - 1, column * 2 + 1, row * 2 + 1);
        return;
      }
      if (count === capacity) return;
      out.set([x, z, size, level], count * NODE_STRIDE);
      count += 1;
    };
    const top = this.levels.length - 1;
    for (let row = 0; row < this.levels[top].rows; row += 1)
      for (let column = 0; column < this.levels[top].columns; column += 1) visit(top, column, row);
    return count;
  }
}

function merge(level: Level): Level {
  const columns = Math.ceil(level.columns / 2);
  const rows = Math.ceil(level.rows / 2);
  const min = new Float32Array(columns * rows).fill(Number.POSITIVE_INFINITY);
  const max = new Float32Array(columns * rows).fill(Number.NEGATIVE_INFINITY);
  for (let row = 0; row < level.rows; row += 1)
    for (let column = 0; column < level.columns; column += 1) {
      const target = (row >> 1) * columns + (column >> 1);
      const source = row * level.columns + column;
      min[target] = Math.min(min[target], level.min[source]);
      max[target] = Math.max(max[target], level.max[source]);
    }
  return { columns, rows, min, max };
}

function boxVisible(planes: readonly Plane[], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  for (const plane of planes) {
    const x = plane.x >= 0 ? x1 : x0;
    const y = plane.y >= 0 ? y1 : y0;
    const z = plane.z >= 0 ? z1 : z0;
    if (plane.x * x + plane.y * y + plane.z * z + plane.w < 0) return false;
  }
  return true;
}
