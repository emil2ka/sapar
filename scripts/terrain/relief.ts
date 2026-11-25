/** Work on a whole zoom level of elevations. Pure, no files and no network. */

export type Grid = { width: number; height: number; data: Float32Array };

const at = (grid: Grid, x: number, y: number): number =>
  grid.data[
    Math.min(grid.height - 1, Math.max(0, y)) * grid.width + Math.min(grid.width - 1, Math.max(0, x))
  ];

function quantile(sorted: Float32Array, q: number): number {
  return sorted[Math.round((sorted.length - 1) * q)];
}

/** Half sizes of the windows, in texels. */
const MEDIAN_RADIUS = 4;
const CALM_RADIUS = 7;

export type Spike = { index: number; metres: number };

/**
 * Artefacts of the source: needles and pits of tens to a thousand metres on the flat steppe along the
 * Ili and in voids. A texel is one only where its surroundings are calm, so ridges and canyons stay.
 * `metres` is the median of the surroundings.
 */
export function findSpikes(grid: Grid): Spike[] {
  const { width, height, data } = grid;
  const medianWindow = new Float32Array((2 * MEDIAN_RADIUS + 1) ** 2);
  const calmWindow = new Float32Array((2 * CALM_RADIUS + 1) ** 2);

  const medianAt = (x: number, y: number): number => {
    let n = 0;
    for (let dy = -MEDIAN_RADIUS; dy <= MEDIAN_RADIUS; dy += 1)
      for (let dx = -MEDIAN_RADIUS; dx <= MEDIAN_RADIUS; dx += 1) medianWindow[n++] = at(grid, x + dx, y + dy);
    return quantile(medianWindow.sort(), 0.5);
  };
  /** Spread of the surroundings without their extremes. */
  const spreadAt = (x: number, y: number): number => {
    let n = 0;
    for (let dy = -CALM_RADIUS; dy <= CALM_RADIUS; dy += 1)
      for (let dx = -CALM_RADIUS; dx <= CALM_RADIUS; dx += 1) calmWindow[n++] = at(grid, x + dx, y + dy);
    calmWindow.sort();
    return quantile(calmWindow, 0.8) - quantile(calmWindow, 0.2);
  };

  const core = new Set<number>();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      // Cheap test first: a spike differs from a texel a few steps away.
      const value = data[index];
      const near = Math.max(
        Math.abs(value - at(grid, x - 3, y)),
        Math.abs(value - at(grid, x + 3, y)),
        Math.abs(value - at(grid, x, y - 3)),
        Math.abs(value - at(grid, x, y + 3)),
      );
      if (near <= 14) continue;
      const off = Math.abs(value - medianAt(x, y));
      if (off <= 14) continue;
      const spread = spreadAt(x, y);
      if (spread < 12 || (off > 150 && spread < 60)) core.add(index);
    }
  }

  // The feet of a needle are off by less: one texel around it.
  const spikes = new Map<number, number>();
  for (const index of core) {
    const cx = index % width;
    const cy = Math.floor(index / width);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const target = y * width + x;
        if (spikes.has(target)) continue;
        const median = Math.round(medianAt(x, y));
        if (Math.abs(data[target] - median) > 5) spikes.set(target, median);
      }
    }
  }
  return [...spikes].map(([index, metres]) => ({ index, metres })).sort((a, b) => a.index - b.index);
}

/**
 * Open water. Reservoirs and big lakes are levelled in the source, so they are the large areas where every
 * neighbour has exactly the same height. 1 = water.
 */
export function findWater(grid: Grid, minTexels: number): Uint8Array {
  const { width, height, data } = grid;
  const level = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const value = data[y * width + x];
      level[y * width + x] =
        value === at(grid, x - 1, y) && value === at(grid, x + 1, y) && value === at(grid, x, y - 1) && value === at(grid, x, y + 1)
          ? 1
          : 0;
    }

  // Components of at least `minTexels`, then their shore texels of the same height.
  const water = new Uint8Array(width * height);
  const seen = new Uint8Array(width * height);
  const stack: number[] = [];
  for (let start = 0; start < level.length; start += 1) {
    if (level[start] === 0 || seen[start] === 1) continue;
    const component: number[] = [];
    stack.push(start);
    seen[start] = 1;
    while (stack.length > 0) {
      const index = stack.pop() as number;
      component.push(index);
      const x = index % width;
      for (const next of [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, index - width, index + width]) {
        if (next < 0 || next >= level.length || seen[next] === 1 || level[next] === 0) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    if (component.length < minTexels) continue;
    for (const index of component) {
      water[index] = 1;
      const x = index % width;
      for (const next of [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, index - width, index + width])
        if (next >= 0 && next < data.length && data[next] === data[index]) water[next] = 1;
    }
  }
  return water;
}

/** Halves a grid by averaging 2 × 2. */
export function halve(grid: Grid): Grid {
  const width = grid.width >> 1;
  const height = grid.height >> 1;
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1)
      data[y * width + x] =
        (grid.data[2 * y * grid.width + 2 * x] +
          grid.data[2 * y * grid.width + 2 * x + 1] +
          grid.data[(2 * y + 1) * grid.width + 2 * x] +
          grid.data[(2 * y + 1) * grid.width + 2 * x + 1]) /
        4;
  return { width, height, data };
}

/**
 * Share of the sky each point sees, 0..1 (1 = open plain). This is the soft shade of valleys that no sun
 * direction gives. `cellM` = metres per texel, `exaggeration` = how much the scene stretches heights.
 */
export function skyView(grid: Grid, cellM: number, exaggeration: number): Float32Array {
  const { width, height, data } = grid;
  const directions = 24;
  const steps = [1, 2, 3, 4, 6, 8, 11, 15, 20, 27, 36, 48, 64];
  const result = new Float32Array(width * height);
  const rays = Array.from({ length: directions }, (_, i) => {
    const angle = (2 * Math.PI * (i + 0.5)) / directions;
    return steps.map((step) => ({ dx: Math.cos(angle) * step, dy: Math.sin(angle) * step, run: step * cellM }));
  });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const base = data[y * width + x];
      let sky = 0;
      for (const ray of rays) {
        let slope = 0;
        for (const { dx, dy, run } of ray) {
          const rise = ((sample(grid, x + dx, y + dy) - base) * exaggeration) / run;
          if (rise > slope) slope = rise;
        }
        // 1 - sin of the horizon angle: the part of this slice that is open, weighted by its height.
        sky += 1 - slope / Math.sqrt(1 + slope * slope);
      }
      result[y * width + x] = sky / directions;
    }
  }
  return result;
}

function sample(grid: Grid, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  return (
    (at(grid, x0, y0) * (1 - fx) + at(grid, x0 + 1, y0) * fx) * (1 - fy) +
    (at(grid, x0, y0 + 1) * (1 - fx) + at(grid, x0 + 1, y0 + 1) * fx) * fy
  );
}
