/**
 * Scene coordinates. Pure. Kilometres east (x), up (y) and south (z) of the middle of the region, on the Web
 * Mercator plane: the terrain tiles are Mercator, so a texel is the same square everywhere. The scale is true
 * at 43.6° N and 1.4 % off at the edges of the region.
 */
import type { Coordinates } from "@/domain/types";

export const EXAGGERATION = 1.5;
const EARTH_KM = 40_075.0167;
const REFERENCE_LAT = 43.6;
const ORIGIN: Coordinates = [78.05, REFERENCE_LAT];

/** Kilometres per unit of the Mercator plane (the whole world = 1). */
export const PLANE_KM = EARTH_KM * Math.cos((REFERENCE_LAT * Math.PI) / 180);

export type Ground = { x: number; z: number };

function mercator([lng, lat]: Coordinates): [number, number] {
  const sin = Math.sin((lat * Math.PI) / 180);
  return [(lng + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
}

const [ORIGIN_X, ORIGIN_Y] = mercator(ORIGIN);

export function toGround(coordinates: Coordinates): Ground {
  const [mx, my] = mercator(coordinates);
  return { x: (mx - ORIGIN_X) * PLANE_KM, z: (my - ORIGIN_Y) * PLANE_KM };
}

export function toLngLat({ x, z }: Ground): Coordinates {
  const mx = x / PLANE_KM + ORIGIN_X;
  const my = z / PLANE_KM + ORIGIN_Y;
  return [mx * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180) / Math.PI];
}

/** Metres above sea level → scene height. */
export function toSceneY(metres: number): number {
  return (metres / 1000) * EXAGGERATION;
}

export type GroundRect = { minX: number; minZ: number; width: number; depth: number };

/** Ground covered by a rectangle of tiles of one zoom, ends included. */
export function tilesRect(zoom: number, grid: { minX: number; maxX: number; minY: number; maxY: number }): GroundRect {
  const size = PLANE_KM / 2 ** zoom;
  return {
    minX: (grid.minX / 2 ** zoom - ORIGIN_X) * PLANE_KM,
    minZ: (grid.minY / 2 ** zoom - ORIGIN_Y) * PLANE_KM,
    width: (grid.maxX - grid.minX + 1) * size,
    depth: (grid.maxY - grid.minY + 1) * size,
  };
}

/** Compass degrees → direction on the ground. */
export function bearingVector(degrees: number): Ground {
  const a = (degrees * Math.PI) / 180;
  return { x: Math.sin(a), z: -Math.cos(a) };
}

export function bearingOf(dx: number, dz: number): number {
  return ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
}

/** Shortest turn from one bearing to another, -180..180. */
export function turn(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}
