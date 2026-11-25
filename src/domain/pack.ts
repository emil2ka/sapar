/** Region pack validation: Zod shape check plus cross-reference integrity. Pure, no I/O. */
import { z } from "zod";
import { CoordinatesSchema, RegionPackSchema } from "./schemas";
import type { RegionPack } from "./types";

export type PackValidation = { ok: true; pack: RegionPack } | { ok: false; issues: string[] };

export function findPackIntegrityIssues(pack: RegionPack): string[] {
  const issues: string[] = [];
  const poiIds = new Set<string>();
  for (const poi of pack.pois) {
    if (poiIds.has(poi.id)) issues.push(`duplicate POI id: ${poi.id}`);
    poiIds.add(poi.id);
  }

  const edgeIds = new Set<string>();
  for (const edge of pack.edges) {
    if (edgeIds.has(edge.id)) issues.push(`duplicate edge id: ${edge.id}`);
    edgeIds.add(edge.id);
    if (edge.id !== `${edge.from}__${edge.to}`) issues.push(`edge id does not match from__to: ${edge.id}`);
    if (edge.from === edge.to) issues.push(`self-loop edge: ${edge.id}`);
    if (!poiIds.has(edge.from)) issues.push(`edge ${edge.id} references unknown from: ${edge.from}`);
    if (!poiIds.has(edge.to)) issues.push(`edge ${edge.id} references unknown to: ${edge.to}`);
  }

  const poiById = new Map(pack.pois.map((p) => [p.id, p]));
  for (const poi of pack.pois) {
    if (!poi.transfer) continue;
    const from = poiById.get(poi.transfer.fromPoiId);
    if (!from) issues.push(`POI ${poi.id} transfer starts at unknown POI ${poi.transfer.fromPoiId}`);
    else if (from.access !== "car") issues.push(`POI ${poi.id} transfer starts at non-car POI ${from.id}`);
    if (poi.access !== "transfer") issues.push(`POI ${poi.id} has a transfer but access is ${poi.access}`);
  }

  for (const baseId of pack.overnightBaseIds) {
    if (!poiIds.has(baseId)) issues.push(`unknown overnight base: ${baseId}`);
  }

  for (const event of pack.events) {
    if (event.poiId !== undefined && !poiIds.has(event.poiId)) {
      issues.push(`event ${event.id} references unknown POI: ${event.poiId}`);
    }
    if (event.edgeId !== undefined && !edgeIds.has(event.edgeId)) {
      issues.push(`event ${event.id} references unknown edge: ${event.edgeId}`);
    }
  }

  if (pack.geometryAssetUrl !== null && !pack.assets.some((a) => a.url === pack.geometryAssetUrl)) {
    issues.push(`geometryAssetUrl is not listed in assets: ${pack.geometryAssetUrl}`);
  }
  return issues;
}

export function validatePack(input: unknown): PackValidation {
  const parsed = RegionPackSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    };
  }
  const issues = findPackIntegrityIssues(parsed.data);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, pack: parsed.data };
}

// ---- Edge geometry asset (GeoJSON FeatureCollection of LineStrings keyed by Edge.geometryId) ----

export const EdgeGeometrySchema = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(
    z.object({
      type: z.literal("Feature"),
      id: z.string().min(1),
      properties: z.object({ edgeId: z.string().min(1), from: z.string().min(1), to: z.string().min(1) }),
      geometry: z.object({
        type: z.literal("LineString"),
        coordinates: z.array(CoordinatesSchema).min(2),
      }),
    }),
  ),
});
export type EdgeGeometry = z.infer<typeof EdgeGeometrySchema>;

/** Max distance between a POI and the end of its road geometry (OSRM snaps POIs to the nearest road). */
export const MAX_SNAP_M = 1500;

export function haversineM(a: readonly [number, number], b: readonly [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad;
  const dLng = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/**
 * Every edge has exactly one road geometry whose endpoints lie near its POIs, and the geometry is a
 * real road line (more than a straight two-point segment unless the edge is very short).
 */
export function findGeometryIssues(pack: RegionPack, geometry: unknown): string[] {
  const parsed = EdgeGeometrySchema.safeParse(geometry);
  if (!parsed.success) return parsed.error.issues.map((i) => `geometry ${i.path.join(".")}: ${i.message}`);

  const issues: string[] = [];
  const byId = new Map(parsed.data.features.map((f) => [f.id, f]));
  if (byId.size !== parsed.data.features.length) issues.push("geometry has duplicate feature ids");
  const poiById = new Map(pack.pois.map((p) => [p.id, p]));

  for (const edge of pack.edges) {
    const feature = byId.get(edge.geometryId);
    if (!feature) {
      issues.push(`edge ${edge.id} has no geometry feature ${edge.geometryId}`);
      continue;
    }
    const coords = feature.geometry.coordinates;
    const from = poiById.get(edge.from);
    const to = poiById.get(edge.to);
    if (from && haversineM(from.coordinates, coords[0]) > MAX_SNAP_M) {
      issues.push(`edge ${edge.id} geometry starts too far from ${edge.from}`);
    }
    if (to && haversineM(to.coordinates, coords[coords.length - 1]) > MAX_SNAP_M) {
      issues.push(`edge ${edge.id} geometry ends too far from ${edge.to}`);
    }
    if (coords.length === 2 && edge.distanceM > 2000) {
      issues.push(`edge ${edge.id} geometry is a straight segment for a ${edge.distanceM} m road`);
    }
  }
  const edgeGeometryIds = new Set(pack.edges.map((e) => e.geometryId));
  for (const id of byId.keys()) if (!edgeGeometryIds.has(id)) issues.push(`orphan geometry feature ${id}`);
  return issues;
}
