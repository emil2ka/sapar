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
  /** POI id → longest reported wait (minutes), added to the visit. */
  waitByPoi: ReadonlyMap<string, number>;
  /** POI id → highest reported per-person price (KZT) from `price` events; used as a labeled estimate. */
  reportedPriceByPoi: ReadonlyMap<string, number>;
};

export function deriveEventEffects(events: readonly TravelEvent[], now: string): EventEffects {
  const closedPoiIds = new Set<string>();
  const closedEdgeIds = new Set<string>();
  const cautionPoiIds = new Set<string>();
  const cautionEdgeIds = new Set<string>();
  const crowdByPoi = new Map<string, number>();
  const waitByPoi = new Map<string, number>();
  const reportedPriceByPoi = new Map<string, number>();

  for (const event of events) {
    // "Resolved" reports are evidence against an issue (see trust.ts); they never block or warn.
    if (!isEventActive(event, now) || event.polarity === "resolved") continue;
    if (event.type === "closure") {
      const confirmed = event.status === "confirmed";
      if (event.poiId !== undefined) (confirmed ? closedPoiIds : cautionPoiIds).add(event.poiId);
      if (event.edgeId !== undefined) (confirmed ? closedEdgeIds : cautionEdgeIds).add(event.edgeId);
    } else if ((event.type === "crowd" || event.type === "parking") && event.poiId !== undefined) {
      crowdByPoi.set(event.poiId, Math.max(crowdByPoi.get(event.poiId) ?? 0, event.confidence));
    }
    if (event.poiId !== undefined && event.waitMinutes !== undefined) {
      waitByPoi.set(event.poiId, Math.max(waitByPoi.get(event.poiId) ?? 0, event.waitMinutes));
    }
    if (event.type === "price" && event.poiId !== undefined && event.priceKzt !== undefined) {
      reportedPriceByPoi.set(event.poiId, Math.max(reportedPriceByPoi.get(event.poiId) ?? 0, event.priceKzt));
    }
  }
  return { closedPoiIds, closedEdgeIds, cautionPoiIds, cautionEdgeIds, crowdByPoi, waitByPoi, reportedPriceByPoi };
}

/** Heuristic TTLs from AGENTS.md §9 (minutes). Not verified durations. */
export const EVENT_TTL_MINUTES: Record<TravelEvent["type"], number> = {
  crowd: 120,
  parking: 120,
  toilet: 12 * 60,
  price: 24 * 60,
  closure: 6 * 60,
  weather: 6 * 60,
  waste: 12 * 60,
  other: 6 * 60,
};

/** Starting confidence for a single unverified community report. Model confidence is never used. */
export const COMMUNITY_CONFIDENCE = 0.4;

/**
 * Builds a server-side event from a user-confirmed candidate. The server, not the model or the client,
 * assigns id, status, source, confidence and timestamps. observedAt is clamped to `now`.
 */
export function communityEvent(args: {
  id: string;
  poiId: string;
  candidate: {
    type: TravelEvent["type"];
    severity: TravelEvent["severity"];
    description: string;
    waitMinutes: number | null;
    priceKzt: number | null;
    polarity?: TravelEvent["polarity"];
  };
  reportedAt: string;
  now: string;
}): TravelEvent {
  const observedMs = Math.min(Date.parse(args.reportedAt), Date.parse(args.now));
  const expiresMs = observedMs + EVENT_TTL_MINUTES[args.candidate.type] * 60_000;
  const { waitMinutes, priceKzt } = args.candidate;
  return {
    id: args.id,
    poiId: args.poiId,
    type: args.candidate.type,
    severity: args.candidate.severity,
    status: "unverified",
    confidence: COMMUNITY_CONFIDENCE,
    observedAt: toIsoSeconds(observedMs),
    expiresAt: toIsoSeconds(expiresMs),
    source: "community",
    description: args.candidate.description,
    ...(waitMinutes !== null ? { waitMinutes } : {}),
    ...(priceKzt !== null ? { priceKzt } : {}),
    ...(args.candidate.polarity === "resolved" ? { polarity: "resolved" as const } : {}),
  };
}

function toIsoSeconds(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}Z`;
}
