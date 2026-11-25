/**
 * Plan → days with stops and legs. Pure.
 *
 * `Plan.edgeIds` is a flat list without days. A leg belongs to the day of the stop it leads to; the
 * leg home belongs to the day after the last night. Nights spent where the traveler already is have
 * no leg, and skipped stops may have none.
 */
import type { Edge, Plan, Stop } from "@/domain/types";

export type PlanLeg = { edge: Edge; day: number };
export type DayItem = { kind: "leg"; leg: PlanLeg } | { kind: "stop"; stop: Stop };
export type PlanDay = { day: number; items: DayItem[]; distanceM: number; driveMinutes: number };

export type Itinerary = {
  days: PlanDay[];
  legs: PlanLeg[];
  /** Edge IDs of the plan that this pack does not have (plan from another pack version). */
  unknownEdgeIds: string[];
  startId: string | null;
  endId: string | null;
};

const MINUTES_PER_DAY = 1440;

/** The optimizer writes the morning departure of a night as minutes past that day's midnight. */
export function isOvernight(stop: Pick<Stop, "departureMinute">): boolean {
  return stop.departureMinute >= MINUTES_PER_DAY;
}

export function buildItinerary(plan: Pick<Plan, "stops" | "edgeIds">, edges: readonly Edge[]): Itinerary {
  const edgeById = new Map(edges.map((edge) => [edge.id, edge]));
  const { stops } = plan;
  const legs: PlanLeg[] = [];
  const unknownEdgeIds: string[] = [];
  const days = new Map<number, PlanDay>();

  const dayOf = (day: number): PlanDay => {
    const existing = days.get(day);
    if (existing) return existing;
    const created: PlanDay = { day, items: [], distanceM: 0, driveMinutes: 0 };
    days.set(day, created);
    return created;
  };
  const addStop = (stop: Stop) => {
    dayOf(stop.day).items.push({ kind: "stop", stop });
  };
  const addLeg = (edge: Edge, day: number) => {
    const leg: PlanLeg = { edge, day };
    const target = dayOf(day);
    legs.push(leg);
    target.items.push({ kind: "leg", leg });
    target.distanceM += edge.distanceM;
    target.driveMinutes += edge.durationMin;
  };

  let next = 0;
  let day = stops[0]?.day ?? 1;
  const take = () => {
    const stop = stops[next];
    addStop(stop);
    day = isOvernight(stop) ? stop.day + 1 : stop.day;
    next += 1;
  };

  for (const edgeId of plan.edgeIds) {
    const edge = edgeById.get(edgeId);
    if (edge === undefined) {
      unknownEdgeIds.push(edgeId);
      continue;
    }
    // Already there: a night at the same base.
    while (next < stops.length && stops[next].poiId === edge.from) take();

    const target = stops.findIndex((stop, index) => index >= next && stop.poiId === edge.to);
    if (target === -1) {
      addLeg(edge, day);
      continue;
    }
    while (next < target) take();
    addLeg(edge, stops[target].day);
    take();
  }
  while (next < stops.length) take();

  return {
    days: [...days.values()].sort((a, b) => a.day - b.day),
    legs,
    unknownEdgeIds,
    startId: legs[0]?.edge.from ?? stops[0]?.poiId ?? null,
    endId: legs.at(-1)?.edge.to ?? stops.at(-1)?.poiId ?? null,
  };
}
