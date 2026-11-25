/** Node-side pack checks shared by validate-pack and tests: schema, integrity, asset hashes, geometry, region bounds. */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { findGeometryIssues, validatePack } from "@/domain/pack";
import type { RegionPack } from "@/domain/types";

/** Almaty pilot bounding box [minLng, minLat, maxLng, maxLat]. */
export const ALMATY_BBOX = [75.5, 42.5, 80.5, 45.5] as const;
export const MAX_PACK_BYTES = 20 * 1024 * 1024;

export async function checkPackDir(dir: string): Promise<{
  pack: RegionPack;
  geometry: unknown;
  issues: string[];
  sizes: { pack: number; assets: number; total: number };
}> {
  const packText = await readFile(path.join(dir, "pack.json"), "utf8");
  const raw: unknown = JSON.parse(packText);
  const checked = validatePack(raw);
  if (!checked.ok) {
    return { pack: raw as RegionPack, geometry: null, issues: checked.issues, sizes: { pack: 0, assets: 0, total: 0 } };
  }
  const pack = checked.pack;
  const issues: string[] = [];

  // Assets: served from public/, url is site-absolute. Verify size and SHA-256.
  const publicRoot = path.resolve(dir, "../..");
  let assetBytes = 0;
  const assetText = new Map<string, string>();
  for (const asset of pack.assets) {
    const file = path.join(publicRoot, asset.url);
    const buffer = await readFile(file).catch(() => null);
    if (!buffer) {
      issues.push(`asset missing: ${asset.url}`);
      continue;
    }
    assetBytes += buffer.byteLength;
    if (buffer.byteLength !== asset.bytes) issues.push(`asset ${asset.url} size ${buffer.byteLength} ≠ ${asset.bytes}`);
    const sha = createHash("sha256").update(buffer).digest("hex");
    if (sha !== asset.sha256) issues.push(`asset ${asset.url} sha256 mismatch`);
    assetText.set(asset.url, buffer.toString("utf8"));
  }

  let geometry: unknown = null;
  if (pack.geometryAssetUrl !== null) {
    const text = assetText.get(pack.geometryAssetUrl);
    if (text !== undefined) {
      geometry = JSON.parse(text);
      issues.push(...findGeometryIssues(pack, geometry));
    }
  } else if (pack.edges.length > 0) {
    issues.push("pack has edges but no geometryAssetUrl");
  }

  const [minLng, minLat, maxLng, maxLat] = ALMATY_BBOX;
  for (const poi of pack.pois) {
    const [lng, lat] = poi.coordinates;
    if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) issues.push(`POI ${poi.id} outside region bbox`);
  }
  for (const edge of pack.edges) {
    if (edge.distanceM <= 0 || edge.durationMin <= 0) issues.push(`edge ${edge.id} has non-positive distance/duration`);
  }
  // Every routable POI must reach and be reachable from every base, or the optimizer cannot use it.
  const edgeIds = new Set(pack.edges.map((e) => e.id));
  for (const poi of pack.pois.filter((p) => p.access === "car")) {
    for (const baseId of pack.overnightBaseIds) {
      if (baseId === poi.id) continue;
      if (!edgeIds.has(`${poi.id}__${baseId}`) || !edgeIds.has(`${baseId}__${poi.id}`)) {
        issues.push(`car POI ${poi.id} is not connected both ways with base ${baseId}`);
      }
    }
  }

  const sizes = { pack: Buffer.byteLength(packText), assets: assetBytes, total: Buffer.byteLength(packText) + assetBytes };
  if (sizes.total > MAX_PACK_BYTES) issues.push(`pack is ${sizes.total} B, over the ${MAX_PACK_BYTES} B target`);
  return { pack, geometry, issues, sizes };
}
