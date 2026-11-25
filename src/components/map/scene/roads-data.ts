/** `roads.json`: detailed lines of the pack's edges, shared arcs stored once. Pure. */
import { z } from "zod";
import type { Coordinates } from "@/domain/types";
import { TERRAIN_URL } from "./terrain-manifest";

export const ROADS_URL = `${TERRAIN_URL}/roads.json`;

const RoadsSchema = z.object({
  version: z.string(),
  packVersion: z.string(),
  toleranceM: z.number(),
  scale: z.number().positive(),
  arcs: z.array(z.array(z.number().int()).min(4)),
  lines: z.record(z.string(), z.array(z.number().int()).min(1)),
});

export type DetailedRoads = {
  packVersion: string;
  /** Every road once. */
  arcs: Coordinates[][];
  /** Whole line of an edge by `Edge.geometryId`. */
  lines: ReadonlyMap<string, Coordinates[]>;
};

export function parseRoads(input: unknown): DetailedRoads {
  const file = RoadsSchema.parse(input);
  const arcs = file.arcs.map((flat) => {
    const points: Coordinates[] = [];
    let x = 0;
    let y = 0;
    for (let i = 0; i + 1 < flat.length; i += 2) {
      x += flat[i];
      y += flat[i + 1];
      points.push([x / file.scale, y / file.scale]);
    }
    return points;
  });
  const lines = new Map<string, Coordinates[]>();
  for (const [id, refs] of Object.entries(file.lines)) {
    const line: Coordinates[] = [];
    for (const ref of refs) {
      const arc = arcs[ref >= 0 ? ref : ~ref];
      if (arc === undefined) throw new Error(`Road ${id} refers to a missing arc`);
      const points = ref >= 0 ? arc : [...arc].reverse();
      line.push(...(line.length === 0 ? points : points.slice(1)));
    }
    lines.set(id, line);
  }
  return { packVersion: file.packVersion, arcs, lines };
}
