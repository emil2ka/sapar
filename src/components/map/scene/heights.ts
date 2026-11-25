/**
 * Elevations of the whole region as one grid, and what the scene needs from them. Pure: runs in a worker, on
 * the main thread and in tests. Zoom 10 is 3072 × 2048 texels of 111 m.
 */
import { toHalf } from "./half";

/** Stored heights are relative to this, so half floats keep a metre of precision up to 4 km. */
export const HEIGHT_BASE_M = 2000;

/** Texels of one leaf of the quadtree: extremes are kept per such block. */
export const BLOCK = 16;

export type TerrainArrays = {
  width: number;
  height: number;
  /** Half floats, metres above HEIGHT_BASE_M; each level halves the one before. */
  heights: Uint16Array[];
  /** Two bytes per texel: the x and z parts of the normal, see `packSlope`. */
  normals: Uint8Array;
  /** Two bytes per texel at half resolution: share of the sky, water. */
  masks: Uint8Array;
  /** Lowest and highest metres per BLOCK × BLOCK texels. */
  blockMin: Float32Array;
  blockMax: Float32Array;
};

export function terrariumMetres(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/**
 * The source is rounded to whole metres. On the plain one metre between texels is already a visible terrace,
 * so calm ground is smoothed; where the slope is real, the source stays as it is.
 */
export function calm(data: Float32Array, width: number, height: number): Float32Array<ArrayBuffer> {
  const soft = boxBlur(boxBlur(data, width, height, 2), width, height, 2);
  const result = new Float32Array(data.length);
  for (let y = 0; y < height; y += 1) {
    const up = Math.max(0, y - 2) * width;
    const down = Math.min(height - 1, y + 2) * width;
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(0, x - 2);
      const right = Math.min(width - 1, x + 2);
      const slope = (Math.abs(soft[row + right] - soft[row + left]) + Math.abs(soft[down + x] - soft[up + x])) / 4;
      const t = Math.min(1, Math.max(0, (slope - 1.2) / 4.8));
      const keep = t * t * (3 - 2 * t);
      result[row + x] = soft[row + x] + (data[row + x] - soft[row + x]) * keep;
    }
  }
  return result;
}

function boxBlur(data: Float32Array, width: number, height: number, radius: number): Float32Array {
  const size = 2 * radius + 1;
  const across = new Float32Array(data.length);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = 0;
    for (let k = -radius; k <= radius; k += 1) sum += data[row + Math.min(width - 1, Math.max(0, k))];
    for (let x = 0; x < width; x += 1) {
      across[row + x] = sum / size;
      sum += data[row + Math.min(width - 1, x + radius + 1)] - data[row + Math.max(0, x - radius)];
    }
  }
  const result = new Float32Array(data.length);
  const sums = new Float64Array(width);
  for (let k = -radius; k <= radius; k += 1) {
    const row = Math.min(height - 1, Math.max(0, k)) * width;
    for (let x = 0; x < width; x += 1) sums[x] += across[row + x];
  }
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    const add = Math.min(height - 1, y + radius + 1) * width;
    const remove = Math.max(0, y - radius) * width;
    for (let x = 0; x < width; x += 1) {
      result[row + x] = sums[x] / size;
      sums[x] += across[add + x] - across[remove + x];
    }
  }
  return result;
}

/** A square root keeps a hundred times more steps near zero, where one byte would show bands on the plain. */
export function packSlope(value: number): number {
  return Math.round(((Math.sign(value) * Math.sqrt(Math.min(1, Math.abs(value))) + 1) / 2) * 255);
}

export function normals(data: Float32Array, width: number, height: number, cellKm: number, exaggeration: number): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(width * height * 2);
  const scale = exaggeration / 1000 / (2 * cellKm);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    const up = Math.max(0, y - 1) * width;
    const down = Math.min(height - 1, y + 1) * width;
    for (let x = 0; x < width; x += 1) {
      const dx = (data[row + Math.min(width - 1, x + 1)] - data[row + Math.max(0, x - 1)]) * scale;
      const dz = (data[down + x] - data[up + x]) * scale;
      const length = Math.sqrt(1 + dx * dx + dz * dz);
      const i = (row + x) * 2;
      result[i] = packSlope(-dx / length);
      result[i + 1] = packSlope(-dz / length);
    }
  }
  return result;
}

export function halve(data: Float32Array, width: number, height: number): Float32Array {
  const w = width >> 1;
  const h = height >> 1;
  const result = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const a = 2 * y * width;
    const b = a + width;
    for (let x = 0; x < w; x += 1) {
      const i = 2 * x;
      result[y * w + x] = (data[a + i] + data[a + i + 1] + data[b + i] + data[b + i + 1]) / 4;
    }
  }
  return result;
}

/** Half floats of every level down to a few texels. */
export function heightLevels(data: Float32Array, width: number, height: number): Uint16Array<ArrayBuffer>[] {
  const levels: Uint16Array<ArrayBuffer>[] = [];
  let level: Float32Array = data;
  let w = width;
  let h = height;
  for (;;) {
    const half = new Uint16Array(level.length);
    for (let i = 0; i < level.length; i += 1) half[i] = toHalf(level[i] - HEIGHT_BASE_M);
    levels.push(half);
    if (w <= 4 || h <= 4 || w % 2 === 1 || h % 2 === 1) return levels;
    level = halve(level, w, h);
    w >>= 1;
    h >>= 1;
  }
}

export function blockExtremes(data: Float32Array, width: number, height: number): { min: Float32Array<ArrayBuffer>; max: Float32Array<ArrayBuffer> } {
  const columns = Math.ceil(width / BLOCK);
  const rows = Math.ceil(height / BLOCK);
  const min = new Float32Array(columns * rows).fill(Number.POSITIVE_INFINITY);
  const max = new Float32Array(columns * rows).fill(Number.NEGATIVE_INFINITY);
  for (let y = 0; y < height; y += 1) {
    const blockRow = Math.floor(y / BLOCK) * columns;
    for (let x = 0; x < width; x += 1) {
      const block = blockRow + Math.floor(x / BLOCK);
      const value = data[y * width + x];
      if (value < min[block]) min[block] = value;
      if (value > max[block]) max[block] = value;
    }
  }
  return { min, max };
}
