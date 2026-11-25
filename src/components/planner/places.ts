/** Which places of the region pack the traveler may choose, and why the others cannot be chosen. Pure. */
import { poiFeeKzt } from "@/domain/costs";
import type { POI, RegionPack } from "@/domain/types";

/** Mirrors what the optimizer needs: a car road and a known fee (AGENTS.md §7, §8.1). */
export type PlaceBlock = "walk" | "transfer" | "access_unknown" | "no_road" | "fee_unknown";

export type PlaceOptions = {
  /** Where a trip may start, end and spend a night. */
  bases: POI[];
  /** Places that may be required. */
  selectable: POI[];
  blocked: { poi: POI; reasons: PlaceBlock[] }[];
};

export function placeOptions(pack: RegionPack): PlaceOptions {
  const baseIds = new Set(pack.overnightBaseIds);
  const withRoad = new Set(pack.edges.filter((edge) => edge.accessible).map((edge) => edge.to));
  const options: PlaceOptions = { bases: [], selectable: [], blocked: [] };

  for (const poi of pack.pois) {
    if (baseIds.has(poi.id)) {
      options.bases.push(poi);
      continue;
    }
    const reasons = blockReasons(poi, withRoad);
    if (reasons.length === 0) options.selectable.push(poi);
    else options.blocked.push({ poi, reasons });
  }
  return options;
}

function blockReasons(poi: POI, withRoad: ReadonlySet<string>): PlaceBlock[] {
  const reasons: PlaceBlock[] = [];
  if (poi.access === "walk") reasons.push("walk");
  else if (poi.access === "transfer") reasons.push("transfer");
  else if (poi.access === "unknown") reasons.push("access_unknown");
  else if (!withRoad.has(poi.id)) reasons.push("no_road");
  // Group size only scales the fee; it cannot turn an unknown price into a known one.
  if (poiFeeKzt(poi, 1) === null) reasons.push("fee_unknown");
  return reasons;
}

/** Display name; the id is the honest fallback when the pack does not know the place. */
export function placeName(pack: Pick<RegionPack, "pois">, poiId: string): string {
  return pack.pois.find((poi) => poi.id === poiId)?.name ?? poiId;
}
