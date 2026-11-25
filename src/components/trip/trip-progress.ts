/**
 * Where the traveler is inside the active plan. Pure; everything is derived from the trip and the
 * pack, nothing extra is stored.
 */
import { DAY_START_MINUTE } from "@/domain/optimizer";
import type { Edge, Plan, RegionPack, Stop, Trip, TripInput } from "@/domain/types";

export const MINUTES_PER_DAY = 1440;

type Bases = Pick<RegionPack, "overnightBaseIds">;

/** An overnight stay: a base the plan leaves the next morning. */
export function isOvernight(stop: Stop, pack: Bases): boolean {
  return pack.overnightBaseIds.includes(stop.poiId) && stop.departureMinute >= MINUTES_PER_DAY;
}

/**
 * - visited / skipped: marked by the traveler (an overnight stay of a past day counts as visited);
 * - unmarked: the traveler is already past it but said nothing. A recompute will drop it;
 * - here: the traveler is standing at it;
 * - next: the first one ahead; ahead: the rest.
 */
export type StopState = "visited" | "skipped" | "unmarked" | "here" | "next" | "ahead";

export function stopStates(trip: Trip, pack: Bases): StopState[] {
  const stops = trip.activePlan.stops;
  const marked = (stop: Stop): "visited" | "skipped" | null => {
    if (stop.status === "skipped") return "skipped";
    if (stop.status === "visited") return "visited";
    if (isOvernight(stop, pack)) return stop.day < trip.currentDay ? "visited" : null;
    return trip.visitedPoiIds.includes(stop.poiId) ? "visited" : null;
  };

  let boundary = -1;
  let hereIndex = -1;
  stops.forEach((stop, index) => {
    if (marked(stop) !== null) boundary = index;
    else if (isStandingAt(trip, index, pack)) {
      boundary = index;
      hereIndex = index;
    }
  });

  let nextFound = false;
  return stops.map((stop, index): StopState => {
    const mark = marked(stop);
    if (mark !== null) return mark;
    if (index === hereIndex && index === boundary) return "here";
    if (index < boundary) return "unmarked";
    if (nextFound) return "ahead";
    nextFound = true;
    return "next";
  });
}

/**
 * Starting the day in the town where it also ends does not mean the day is over: an overnight stay
 * counts as reached only in the evening, or when nothing else is left before it.
 */
function isStandingAt(trip: Trip, index: number, pack: Bases): boolean {
  const stop = trip.activePlan.stops[index];
  if (stop.poiId !== trip.currentPoiId || stop.day !== trip.currentDay) return false;
  if (!isOvernight(stop, pack) || trip.currentMinute >= stop.arrivalMinute) return true;
  return trip.activePlan.stops
    .slice(0, index)
    .every((earlier) => earlier.day < stop.day || earlier.status !== "planned" || trip.visitedPoiIds.includes(earlier.poiId));
}

/** Index of the stop the traveler can act on now, besides unmarked ones. */
export function currentOrNextIndex(states: readonly StopState[]): number {
  const here = states.indexOf("here");
  return here === -1 ? states.indexOf("next") : here;
}

/** Place ids the traveler may pick as a position: they have a road out of them in the pack. */
export function positionPoiIds(pack: RegionPack): string[] {
  const reachable = new Set(pack.edges.filter((edge) => edge.accessible).map((edge) => edge.from));
  return pack.pois.filter((poi) => reachable.has(poi.id)).map((poi) => poi.id);
}

// ---- Day-by-day timeline -----------------------------------------------------------------------

export type Leg = { from: string; to: string; edge: Edge | null };
export type TimelineStop = { index: number; stop: Stop; leg: Leg | null; overnight: boolean };
export type TimelineDay = {
  day: number;
  startPoiId: string;
  stops: TimelineStop[];
  /** Last day only: the drive to the end of the trip. `arrivalMinute` is null when the road is unknown. */
  finish: { poiId: string; leg: Leg | null; arrivalMinute: number | null } | null;
};

export function buildTimeline(plan: Plan, input: TripInput, pack: RegionPack): TimelineDay[] {
  const edgeById = new Map(pack.edges.map((edge) => [edge.id, edge]));
  const legBetween = (from: string, to: string): Leg | null =>
    from === to ? null : { from, to, edge: edgeById.get(`${from}__${to}`) ?? null };

  const days: TimelineDay[] = [];
  let node = input.startId;
  for (let day = 1; day <= input.days; day += 1) {
    const startPoiId = node;
    let clock = DAY_START_MINUTE;
    const stops: TimelineStop[] = [];
    plan.stops.forEach((stop, index) => {
      if (stop.day !== day) return;
      const skipped = stop.status === "skipped";
      stops.push({ index, stop, leg: skipped ? null : legBetween(node, stop.poiId), overnight: isOvernight(stop, pack) });
      if (skipped) return;
      node = stop.poiId;
      clock = stop.departureMinute;
    });
    const isLast = day === input.days;
    const leg = isLast ? legBetween(node, input.endId) : null;
    const arrivalMinute = leg === null ? clock : leg.edge === null ? null : clock + leg.edge.durationMin;
    days.push({ day, startPoiId, stops, finish: isLast ? { poiId: input.endId, leg, arrivalMinute } : null });
  }
  return days;
}
