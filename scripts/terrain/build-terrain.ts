/**
 * Builds the terrain part of the Almaty pack (E9).
 *
 *   node_modules/.bin/tsx scripts/terrain/build-terrain.ts
 *
 * 1. Downloads the 135 Terrarium tiles of AWS Terrain Tiles once, one request at a time, into
 *    scripts/.cache/terrain (not in git). Re-runs do not touch the server.
 * 2. Takes out the spikes of the source (see `findSpikes`); every other elevation stays as it is.
 * 3. Writes them as lossless WebP, which MapLibre and the 3D scene read like PNG, and checks that each file
 *    decodes to exactly the same pixels. WebP is a third smaller than the source PNG.
 * 4. Bakes two masks from the same elevations: the share of open sky and the open water.
 * 5. Writes terrain.json: bounds, sizes, SHA-256, spikes, attribution.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { findSpikes, findWater, halve, skyView, type Grid } from "./relief";
import { TERRAIN_BOUNDS, TERRAIN_MAX_ZOOM, TERRAIN_MIN_ZOOM, terrariumMetres, tileIds, tileRange, TILE_SIZE, type TileId } from "./tiles";

const ROOT = path.resolve(import.meta.dirname, "../..");
const CACHE_DIR = path.join(ROOT, "scripts/.cache/terrain");
const OUT_DIR = path.join(ROOT, "public/packs/almaty/terrain");
const SOURCE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";
const USER_AGENT = "sapar-hackathon-pack-builder/0.1";
const REQUEST_GAP_MS = 150;

/** Same value as in src/components/map/scene/geo.ts: the sky share has to match what is drawn. */
const EXAGGERATION = 1.5;
/** Metres per texel of zoom 10 at 43.6° N. */
const Z10_CELL_M = (40_075_016.7 * Math.cos((43.6 * Math.PI) / 180)) / (2 ** TERRAIN_MAX_ZOOM * TILE_SIZE);
const MIN_WATER_TEXELS = 600;
/** #1c2a30 */
const WATER_COLOR = [28, 42, 48];
/** The ground token of globals.css. */
const GROUND_COLOR = [16, 23, 21];
/** Frame around the region in zoom 10 tile numbers; the same numbers are in src/components/map/style.ts. */
const EDGE = { width: 640, height: 512, grid: { minX: 696, maxX: 776, minY: 342, maxY: 406 } };

// sharp comes with Next (its image optimizer); the app itself does not depend on it.
type Sharp = (input: Buffer | Uint8Array, options?: { raw: { width: number; height: number; channels: 1 | 3 | 4 } }) => {
  removeAlpha: () => ReturnType<Sharp>;
  raw: () => ReturnType<Sharp>;
  greyscale: () => ReturnType<Sharp>;
  toColourspace: (space: string) => ReturnType<Sharp>;
  blur: (sigma: number) => ReturnType<Sharp>;
  webp: (options: { lossless?: boolean; quality?: number; effort?: number; exact?: boolean }) => ReturnType<Sharp>;
  toBuffer: () => Promise<Buffer>;
};
const rootRequire = createRequire(path.join(ROOT, "package.json"));
const sharp = createRequire(rootRequire.resolve("next/package.json"))("sharp") as Sharp;

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const RAW_TILE = { raw: { width: TILE_SIZE, height: TILE_SIZE, channels: 3 as const } };

async function download({ z, x, y }: TileId): Promise<Buffer> {
  const file = path.join(CACHE_DIR, `${z}-${x}-${y}.png`);
  try {
    return await readFile(file);
  } catch {
    // Not in the cache yet.
  }
  for (let attempt = 1; ; attempt += 1) {
    await wait(REQUEST_GAP_MS * attempt);
    try {
      const response = await fetch(`${SOURCE}/${z}/${x}/${y}.png`, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = Buffer.from(await response.arrayBuffer());
      await mkdir(CACHE_DIR, { recursive: true });
      await writeFile(file, body);
      return body;
    } catch (error) {
      if (attempt === 4) throw new Error(`Tile ${z}/${x}/${y}: ${String(error)}`);
    }
  }
}

async function main() {
  const pixels = new Map<string, Buffer>();
  for (const id of tileIds()) {
    const decoded = await sharp(await download(id)).removeAlpha().raw().toBuffer();
    if (decoded.length !== TILE_SIZE * TILE_SIZE * 3) throw new Error(`Unexpected tile ${JSON.stringify(id)}`);
    pixels.set(`${id.z}/${id.x}/${id.y}`, decoded);
  }

  // roads.json lives here too and is built by another script.
  for (let z = TERRAIN_MIN_ZOOM; z <= TERRAIN_MAX_ZOOM; z += 1) await rm(path.join(OUT_DIR, String(z)), { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  const tiles: { path: string; bytes: number; sha256: string; pixelSha256: string }[] = [];
  const spikes: Record<string, number> = {};
  let top: Grid | null = null;

  for (let z = TERRAIN_MIN_ZOOM; z <= TERRAIN_MAX_ZOOM; z += 1) {
    const grid = mosaic(z, pixels);
    const found = findSpikes(grid);
    spikes[z] = found.length;
    for (const { index, metres } of found) {
      grid.data[index] = metres;
      writeMetres(z, pixels, grid.width, index, metres);
    }
    if (z === TERRAIN_MAX_ZOOM) top = grid;
    console.log(`z${z}: ${grid.width}×${grid.height}, spikes ${found.length}`);
  }
  if (top === null) throw new Error("no elevations");

  for (const { z, x, y } of tileIds()) {
    const name = `${z}/${x}/${y}`;
    const source = pixels.get(name) as Buffer;
    const encoded = await sharp(source, RAW_TILE).webp({ lossless: true, quality: 100, effort: 6, exact: true }).toBuffer();
    const back = await sharp(encoded).removeAlpha().raw().toBuffer();
    if (Buffer.compare(source, back) !== 0) throw new Error(`Tile ${name} does not decode to the same elevations`);
    await mkdir(path.join(OUT_DIR, `${z}/${x}`), { recursive: true });
    await writeFile(path.join(OUT_DIR, `${name}.webp`), encoded);
    tiles.push({ path: `${name}.webp`, bytes: encoded.length, sha256: sha256(encoded), pixelSha256: sha256(source) });
  }

  // Sky share at half resolution: it is soft anyway, and grey lossy WebP keeps it small.
  const half = halve(top);
  const sky = skyView(half, Z10_CELL_M * 2, EXAGGERATION);
  const skyPixels = Uint8Array.from(sky, (value) => Math.round(Math.min(1, Math.max(0, value)) * 255));
  const skyFile = await sharp(skyPixels, { raw: { width: half.width, height: half.height, channels: 1 } })
    .toColourspace("b-w")
    .webp({ quality: 82, effort: 6 })
    .toBuffer();
  await writeFile(path.join(OUT_DIR, "sky-view.webp"), skyFile);

  // A slight blur turns the 111 m staircase of the shore into a line the shader can cut at one half.
  const water = findWater(top, MIN_WATER_TEXELS);
  const waterFile = await sharp(
    water.map((value) => value * 255),
    { raw: { width: top.width, height: top.height, channels: 1 } },
  )
    .blur(1.1)
    .toColourspace("b-w")
    .webp({ lossless: true, quality: 100, effort: 6 })
    .toBuffer();
  await writeFile(path.join(OUT_DIR, "water.webp"), waterFile);

  // The same water as a picture for the flat map: one colour, the mask as transparency.
  const waterMask = await sharp(waterFile).greyscale().raw().toBuffer();
  const waterPicture = new Uint8Array(top.width * top.height * 4);
  for (let i = 0; i < waterMask.length; i += 1) {
    waterPicture.set(WATER_COLOR, 4 * i);
    // Cut at one half like the shader, with a step of softness.
    waterPicture[4 * i + 3] = Math.round(Math.min(1, Math.max(0, (waterMask[i] / 255 - 0.38) / 0.24)) * 255);
  }
  const waterFlat = await sharp(waterPicture, { raw: { width: top.width, height: top.height, channels: 4 } })
    .webp({ lossless: true, quality: 100, effort: 6, exact: true })
    .toBuffer();
  await writeFile(path.join(OUT_DIR, "water-flat.webp"), waterFlat);

  // Soft frame of the flat map: the land ends in the colour of the page. It reaches far around the region, because the tiles of the
  // lowest zooms show more land than there is data for at the closest one.
  const frame = new Uint8Array(EDGE.width * EDGE.height * 4);
  const topRange = tileRange(TERRAIN_MAX_ZOOM);
  const [frameWest, frameEast] = [EDGE.grid.minX, EDGE.grid.maxX];
  const [frameNorth, frameSouth] = [EDGE.grid.minY, EDGE.grid.maxY];
  for (let y = 0; y < EDGE.height; y += 1)
    for (let x = 0; x < EDGE.width; x += 1) {
      const tx = frameWest + ((x + 0.5) / EDGE.width) * (frameEast - frameWest);
      const ty = frameNorth + ((y + 0.5) / EDGE.height) * (frameSouth - frameNorth);
      const gap = Math.min(tx - topRange.minX, topRange.maxX + 1 - tx, ty - topRange.minY, topRange.maxY + 1 - ty) - 0.12;
      const t = Math.min(1, Math.max(0, gap / 0.9));
      frame.set([...GROUND_COLOR, Math.round((1 - t * t * (3 - 2 * t)) * 255)], (y * EDGE.width + x) * 4);
    }
  const edgeFile = await sharp(frame, { raw: { width: EDGE.width, height: EDGE.height, channels: 4 } }).webp({ lossless: true, effort: 6, exact: true }).toBuffer();
  await writeFile(path.join(OUT_DIR, "edge.webp"), edgeFile);

  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const value of top.data) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }

  const { minX, maxX, minY, maxY } = tileRange(TERRAIN_MAX_ZOOM);
  const files = [
    { path: "sky-view.webp", bytes: skyFile.length, sha256: sha256(skyFile) },
    { path: "water.webp", bytes: waterFile.length, sha256: sha256(waterFile) },
    { path: "edge.webp", bytes: edgeFile.length, sha256: sha256(edgeFile) },
    { path: "water-flat.webp", bytes: waterFlat.length, sha256: sha256(waterFlat) },
  ];
  const manifest = {
    version: "1.0.0",
    regionId: "almaty",
    encoding: "terrarium",
    bounds: TERRAIN_BOUNDS,
    minZoom: TERRAIN_MIN_ZOOM,
    maxZoom: TERRAIN_MAX_ZOOM,
    tileSize: TILE_SIZE,
    grid: { minX, maxX, minY, maxY },
    minMetres: low,
    maxMetres: high,
    correctedTexels: spikes,
    bytes: [...tiles, ...files].reduce((sum, file) => sum + file.bytes, 0),
    attribution: {
      // The tiles of this region are made of SRTM and GMTED2010 only (header x-amz-meta-x-imagery-sources).
      text: "Terrain Tiles on AWS (Mapzen). Global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.",
      source: "https://registry.opendata.aws/terrain-tiles/",
      licence: "https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
      retrieved: "2026-11-25",
    },
    files,
    tiles,
  };
  await writeFile(path.join(OUT_DIR, "terrain.json"), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log({ tiles: tiles.length, bytes: manifest.bytes, sky: skyFile.length, water: waterFile.length, low, high });
}

function mosaic(z: number, pixels: Map<string, Buffer>): Grid {
  const { minX, maxX, minY, maxY } = tileRange(z);
  const width = (maxX - minX + 1) * TILE_SIZE;
  const height = (maxY - minY + 1) * TILE_SIZE;
  const data = new Float32Array(width * height);
  for (let ty = minY; ty <= maxY; ty += 1) {
    for (let tx = minX; tx <= maxX; tx += 1) {
      const tile = pixels.get(`${z}/${tx}/${ty}`) as Buffer;
      for (let y = 0; y < TILE_SIZE; y += 1)
        for (let x = 0; x < TILE_SIZE; x += 1) {
          const i = (y * TILE_SIZE + x) * 3;
          data[((ty - minY) * TILE_SIZE + y) * width + (tx - minX) * TILE_SIZE + x] = terrariumMetres(tile[i], tile[i + 1], tile[i + 2]);
        }
    }
  }
  return { width, height, data };
}

function writeMetres(z: number, pixels: Map<string, Buffer>, width: number, index: number, metres: number) {
  const { minX, minY } = tileRange(z);
  const gx = index % width;
  const gy = Math.floor(index / width);
  const tile = pixels.get(`${z}/${minX + Math.floor(gx / TILE_SIZE)}/${minY + Math.floor(gy / TILE_SIZE)}`) as Buffer;
  const i = ((gy % TILE_SIZE) * TILE_SIZE + (gx % TILE_SIZE)) * 3;
  const value = metres + 32768;
  tile[i] = Math.floor(value / 256);
  tile[i + 1] = value % 256;
  tile[i + 2] = 0;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
