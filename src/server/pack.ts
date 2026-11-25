/** Server-side access to the bundled region pack (validated once per instance). */
import "server-only";
import almatyPackJson from "../../public/packs/almaty/pack.json";
import { validatePack } from "@/domain/pack";
import type { RegionPack } from "@/domain/types";

const RAW_PACKS: Record<string, unknown> = { almaty: almatyPackJson };
const cache = new Map<string, RegionPack>();

export function getRegionPack(regionId: string): RegionPack | null {
  const cached = cache.get(regionId);
  if (cached) return cached;
  const raw = RAW_PACKS[regionId];
  if (raw === undefined) return null;
  const result = validatePack(raw);
  if (!result.ok) throw new Error(`Bundled pack ${regionId} is invalid: ${result.issues.slice(0, 3).join("; ")}`);
  cache.set(regionId, result.pack);
  return result.pack;
}
