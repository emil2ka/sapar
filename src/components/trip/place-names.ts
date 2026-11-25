import type { RegionPack } from "@/domain/types";

/** Place name by id; the id itself when the pack does not know it. */
export function placeNames(pack: Pick<RegionPack, "pois"> | null): (id: string) => string {
  const names = new Map(pack?.pois.map((poi) => [poi.id, poi.name]));
  return (id) => names.get(id) ?? id;
}
