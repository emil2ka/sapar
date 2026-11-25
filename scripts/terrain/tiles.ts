/** Which terrain tiles the pack holds and how elevation is stored in them. Pure. */

/** [west, south, east, north] of the pilot region. */
export const TERRAIN_BOUNDS = [76.2, 42.8, 79.9, 44.4] as const;
export const TERRAIN_MIN_ZOOM = 6;
export const TERRAIN_MAX_ZOOM = 10;
export const TILE_SIZE = 256;

export type TileId = { z: number; x: number; y: number };

export function tileX(lng: number, z: number): number {
  return Math.floor(((lng + 180) / 360) * 2 ** z);
}

export function tileY(lat: number, z: number): number {
  const sin = Math.sin((lat * Math.PI) / 180);
  return Math.floor((0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * 2 ** z);
}

/** Tile rectangle of one zoom, ends included. */
export function tileRange(z: number): { minX: number; maxX: number; minY: number; maxY: number } {
  const [west, south, east, north] = TERRAIN_BOUNDS;
  return { minX: tileX(west, z), maxX: tileX(east, z), minY: tileY(north, z), maxY: tileY(south, z) };
}

export function tileIds(): TileId[] {
  const ids: TileId[] = [];
  for (let z = TERRAIN_MIN_ZOOM; z <= TERRAIN_MAX_ZOOM; z += 1) {
    const { minX, maxX, minY, maxY } = tileRange(z);
    for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) ids.push({ z, x, y });
  }
  return ids;
}

/** Terrarium: metres = R * 256 + G + B / 256 - 32768. */
export function terrariumMetres(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}
