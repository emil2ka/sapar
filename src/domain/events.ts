/**
 * Event rules (AGENTS.md §9 "Event trust"). Pure; the clock is passed in explicitly.
 * - expired or past-expiry events have no effect;
 * - confirmed closure = hard exclusion of the POI/edge;
 * - unverified closure = caution (warning + uncertainty penalty), never an exclusion;
 * - crowd/parking events feed the crowd penalty, weighted by confidence.
 */
import type { TravelEvent } from "./types";

export function isEventActive(event: TravelEvent, now: string): boolean {
  if (event.status === "expired") return false;
  const nowMs = Date.parse(now);
  return Date.parse(event.observedAt) <= nowMs && nowMs < Date.parse(event.expiresAt);
}

export type EventEffects = {
  closedPoiIds: ReadonlySet<string>;
  closedEdgeIds: ReadonlySet<string>;
  cautionPoiIds: ReadonlySet<string>;
  cautionEdgeIds: ReadonlySet<string>;
  /** POI id → strongest crowd/parking signal in 0..1. */
  crowdByPoi: ReadonlyMap<string, number>;
};

export function deriveEventEffects(events: readonly TravelEvent[], now: string): EventEffects {
  const closedPoiIds = new Set<string>();
  const closedEdgeIds = new Set<string>();
  const cautionPoiIds = new Set<string>();
  const cautionEdgeIds = new Set<string>();
  const crowdByPoi = new Map<string, number>();

  for (const event of events) {
    if (!isEventActive(event, now)) continue;
    if (event.type === "closure") {
      const confirmed = event.status === "confirmed";
      if (event.poiId !== undefined) (confirmed ? closedPoiIds : cautionPoiIds).add(event.poiId);
      if (event.edgeId !== undefined) (confirmed ? closedEdgeIds : cautionEdgeIds).add(event.edgeId);
    } else if ((event.type === "crowd" || event.type === "parking") && event.poiId !== undefined) {
      crowdByPoi.set(event.poiId, Math.max(crowdByPoi.get(event.poiId) ?? 0, event.confidence));
    }
  }
  return { closedPoiIds, closedEdgeIds, cautionPoiIds, cautionEdgeIds, crowdByPoi };
}
