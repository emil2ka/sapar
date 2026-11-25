/** Names and known ids of places and road sections. Pure. */
import type { RegionPack, TravelEvent } from "@/domain/types";
import type { IncomingContext } from "./incoming";

export function knownPlaces(pack: RegionPack): IncomingContext["known"] {
  return { poiIds: new Set(pack.pois.map((poi) => poi.id)), edgeIds: new Set(pack.edges.map((edge) => edge.id)) };
}

/** null when the pack does not know the place: an id from a stranger is never shown as a name. */
export function placeLabel(event: Pick<TravelEvent, "poiId" | "edgeId">, pack: RegionPack | null): string | null {
  if (pack === null) return null;
  const name = (id: string) => pack.pois.find((poi) => poi.id === id)?.name ?? null;
  if (event.poiId !== undefined) return name(event.poiId);
  const edge = pack.edges.find((e) => e.id === event.edgeId);
  if (edge === undefined) return null;
  const [from, to] = [name(edge.from), name(edge.to)];
  return from === null || to === null ? null : `${from} → ${to}`;
}
