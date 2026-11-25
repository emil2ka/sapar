/** `terrain.json` of the pack. Written by scripts/terrain/build-terrain.ts. */
import { z } from "zod";

export const TERRAIN_URL = "/packs/almaty/terrain";

const FileSchema = z.object({ path: z.string(), bytes: z.number().int().positive(), sha256: z.string().length(64) });

export const TerrainManifestSchema = z.object({
  version: z.string(),
  regionId: z.string(),
  encoding: z.literal("terrarium"),
  bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  minZoom: z.number().int(),
  maxZoom: z.number().int(),
  tileSize: z.literal(256),
  grid: z.object({ minX: z.number().int(), maxX: z.number().int(), minY: z.number().int(), maxY: z.number().int() }),
  minMetres: z.number(),
  maxMetres: z.number(),
  bytes: z.number().int().positive(),
  attribution: z.object({ text: z.string(), source: z.string(), licence: z.string(), retrieved: z.string() }),
  files: z.array(FileSchema),
  tiles: z.array(FileSchema.extend({ pixelSha256: z.string().length(64) })),
});

export type TerrainManifest = z.infer<typeof TerrainManifestSchema>;
