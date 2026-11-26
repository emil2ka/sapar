/**
 * Plan B before departure (PLAN.md §4.5, C0): for every future attraction we pretend it is closed
 * (confirmed) and run the real replan. Nothing is invented: if replan fails, the outcome says so.
 * - ok: a route without that POI exists;
 * - drops_required: the POI is required, and a route exists only after releasing it;
 * - none: no feasible route without it.
 * Pure; run it in the Worker and cache the result per trip revision.
 */
import type { Proposal } from "./contracts";
import { replan } from "./replan";
import type { RegionPack, TravelEvent, Trip } from "./types";

export type Contingency = { poiId: string; outcome: "ok" | "drops_required" | "none"; proposal: Proposal | null };

export function computeContingencies(trip: Trip, pack: RegionPack, events: TravelEvent[], now: string): Contingency[] {
  const done = new Set(trip.visitedPoiIds);
  const future = [
    ...new Set(
      trip.activePlan.stops
        .filter((s) => s.status === "planned" && !done.has(s.poiId) && !pack.overnightBaseIds.includes(s.poiId))
        .map((s) => s.poiId),
    ),
  ];

  return future.map((poiId): Contingency => {
    const closed = [...events, hypotheticalClosure(poiId, now)];
    const direct = replan(trip, pack, closed, {}, now);
    if (direct.ok) return { poiId, outcome: "ok", proposal: direct.proposal };
    if (trip.input.requiredPoiIds.includes(poiId)) {
      const released = replan(trip, pack, closed, { releaseRequiredPoiIds: [poiId] }, now);
      if (released.ok) return { poiId, outcome: "drops_required", proposal: released.proposal };
    }
    return { poiId, outcome: "none", proposal: null };
  });
}

function hypotheticalClosure(poiId: string, now: string): TravelEvent {
  const nowMs = Date.parse(now);
  return {
    id: `contingency-${poiId}`,
    poiId,
    type: "closure",
    severity: "critical",
    status: "confirmed",
    confidence: 1,
    observedAt: `${new Date(nowMs).toISOString().slice(0, 19)}Z`,
    expiresAt: `${new Date(nowMs + 7 * 86_400_000).toISOString().slice(0, 19)}Z`,
    source: "demo",
    description: "Гипотетическое закрытие для плана Б (не реальное событие)",
  };
}
