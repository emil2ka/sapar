/**
 * Elevations around every place of the pack for the model scripts, which run inside Blender and cannot read WebP.
 *
 *   node_modules/.bin/tsx scripts/terrain/extract-ground.ts
 *
 * Writes assets/models/ground.json: SIZE × SIZE metres above the place, STEP_KM apart, row by row from the north-west.
 */
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { tileRange, TILE_SIZE, TERRAIN_MAX_ZOOM, terrariumMetres } from "./tiles";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SIZE = 56;
const STEP_KM = 0.1;
const PLANE_KM = 40_075.0167 * Math.cos((43.6 * Math.PI) / 180);

type Decoder = (file: string) => { removeAlpha: () => { raw: () => { toBuffer: () => Promise<Buffer> } } };
const sharp = createRequire(createRequire(path.join(ROOT, "package.json")).resolve("next/package.json"))("sharp") as Decoder;

const tiles = new Map<string, Buffer>();
async function metresAt(tx: number, ty: number): Promise<number> {
  const name = `${Math.floor(tx / TILE_SIZE)}/${Math.floor(ty / TILE_SIZE)}`;
  let tile = tiles.get(name);
  if (tile === undefined) {
    tile = await sharp(path.join(ROOT, `public/packs/almaty/terrain/${TERRAIN_MAX_ZOOM}/${name}.webp`)).removeAlpha().raw().toBuffer();
    tiles.set(name, tile);
  }
  const i = ((ty % TILE_SIZE) * TILE_SIZE + (tx % TILE_SIZE)) * 3;
  return terrariumMetres(tile[i], tile[i + 1], tile[i + 2]);
}

async function sample(u: number, v: number): Promise<number> {
  const x = Math.floor(u);
  const y = Math.floor(v);
  const fx = u - x;
  const fy = v - y;
  const [a, b, c, d] = await Promise.all([metresAt(x, y), metresAt(x + 1, y), metresAt(x, y + 1), metresAt(x + 1, y + 1)]);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

async function main() {
  const pack = JSON.parse(await readFile(path.join(ROOT, "public/packs/almaty/pack.json"), "utf8")) as {
    pois: { id: string; coordinates: [number, number] }[];
  };
  const { minX, maxX } = tileRange(TERRAIN_MAX_ZOOM);
  const texelsPerUnit = 2 ** TERRAIN_MAX_ZOOM * TILE_SIZE;
  const cellKm = PLANE_KM / texelsPerUnit;
  const places: Record<string, { base: number; metres: number[] }> = {};
  for (const { id, coordinates: [lng, lat] } of pack.pois) {
    const sin = Math.sin((lat * Math.PI) / 180);
    const u = ((lng + 180) / 360) * texelsPerUnit - 0.5;
    const v = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * texelsPerUnit - 0.5;
    if (u < minX * TILE_SIZE || u > (maxX + 1) * TILE_SIZE) throw new Error(`${id} is outside the terrain`);
    const base = await sample(u, v);
    const metres: number[] = [];
    for (let row = 0; row < SIZE; row += 1)
      for (let column = 0; column < SIZE; column += 1) {
        const dx = ((column - (SIZE - 1) / 2) * STEP_KM) / cellKm;
        const dy = ((row - (SIZE - 1) / 2) * STEP_KM) / cellKm;
        metres.push(Math.round((await sample(u + dx, v + dy)) - base));
      }
    places[id] = { base: Math.round(base), metres };
  }
  await writeFile(path.join(ROOT, "assets/models/ground.json"), JSON.stringify({ size: SIZE, stepKm: STEP_KM, places }));
  console.log(`${Object.keys(places).length} places`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
