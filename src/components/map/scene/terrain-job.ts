/** Tiles of the pack → arrays for the scene. Runs in the worker, or on the main thread where that fails. */
import { EXAGGERATION } from "./geo";
import { blockExtremes, calm, heightLevels, normals, terrariumMetres, type TerrainArrays } from "./heights";

export type TerrainJob = {
  /** Absolute, because a worker has another base address. */
  baseUrl: string;
  zoom: number;
  grid: { minX: number; maxX: number; minY: number; maxY: number };
  tileSize: number;
  cellKm: number;
};

/** An image drawn to `width` × `height`, as RGBA bytes. */
export type ReadPixels = (url: string, width: number, height: number) => Promise<Uint8ClampedArray>;

/** Files read at the same time: enough to keep the decoder busy without holding every image in memory. */
const PARALLEL = 6;
const MASK_SIZE = { width: 1536, height: 1024 };

export async function buildTerrain(job: TerrainJob, readPixels: ReadPixels, onProgress: (done: number, total: number) => void): Promise<TerrainArrays> {
  const { grid, tileSize, zoom } = job;
  const columns = grid.maxX - grid.minX + 1;
  const rows = grid.maxY - grid.minY + 1;
  const width = columns * tileSize;
  const height = rows * tileSize;
  const raw = new Float32Array(width * height);

  const queue = Array.from({ length: columns * rows }, (_, i) => ({ tx: i % columns, ty: Math.floor(i / columns) }));
  const total = queue.length;
  let done = 0;
  const readTiles = async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const { tx, ty } = next;
      const pixels = await readPixels(`${job.baseUrl}/${zoom}/${grid.minX + tx}/${grid.minY + ty}.webp`, tileSize, tileSize);
      for (let y = 0; y < tileSize; y += 1) {
        let target = (ty * tileSize + y) * width + tx * tileSize;
        let source = y * tileSize * 4;
        for (let x = 0; x < tileSize; x += 1) {
          raw[target++] = terrariumMetres(pixels[source], pixels[source + 1], pixels[source + 2]);
          source += 4;
        }
      }
      done += 1;
      onProgress(done, total);
    }
  };
  const readMask = (name: string) => readPixels(`${job.baseUrl}/${name}.webp`, MASK_SIZE.width, MASK_SIZE.height);
  const [sky, water] = await Promise.all([
    readMask("sky-view"),
    readMask("water"),
    ...Array.from({ length: PARALLEL }, readTiles),
  ]);

  const masks = new Uint8Array(MASK_SIZE.width * MASK_SIZE.height * 2);
  for (let i = 0; i < masks.length / 2; i += 1) {
    masks[2 * i] = (sky as Uint8ClampedArray)[4 * i];
    masks[2 * i + 1] = (water as Uint8ClampedArray)[4 * i];
  }

  const metres = calm(raw, width, height);
  const extremes = blockExtremes(metres, width, height);
  return {
    width,
    height,
    heights: heightLevels(metres, width, height),
    normals: normals(metres, width, height, job.cellKm, EXAGGERATION),
    masks,
    blockMin: extremes.min,
    blockMax: extremes.max,
  };
}

