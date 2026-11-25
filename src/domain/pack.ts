/** Region pack validation: Zod shape check plus cross-reference integrity. Pure, no I/O. */
import { RegionPackSchema } from "./schemas";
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
