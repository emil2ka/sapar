/**
 * Hard-constraint checks for a plan returned by `planTrip` (AGENTS.md §8.1, PLAN.md §9).
 * Shared by the property tests and `/lab`, so the jury sees the same checks CI runs.
 * Pure: no React, browser APIs, DB or clock.
 */
import { fitsBudget, sumParts } from "./costs";
import { sunTimes, tripDate } from "./daylight";
import { DAY_START_MINUTE, WARNING } from "./optimizer";
import type { Plan, RegionPack, TripInput } from "./types";

const NIGHT_WARNING_PREFIX = `${WARNING.nightDriving}:`;

export type InvariantId =
  | "budget_with_reserve"
  | "cost_parts_sum"
  | "road_chain"
  | "distance_matches_edges"
  | "daily_limit"
  | "no_duplicate_attractions"
  | "overnights_at_bases"
  | "required_stops"
  | "has_attraction"
  | "no_night_driving_when_forbidden";

export const INVARIANT_IDS: readonly InvariantId[] = [
  "budget_with_reserve",
  "cost_parts_sum",
  "road_chain",
  "distance_matches_edges",
  "daily_limit",
  "no_duplicate_attractions",
  "overnights_at_bases",
  "required_stops",
  "has_attraction",
  "no_night_driving_when_forbidden",
];

export type InvariantViolation = { id: InvariantId; detail: string };

/** Every hard constraint a fresh plan must satisfy. Empty array = plan is valid. */
export function checkPlanInvariants(plan: Plan, input: TripInput, pack: RegionPack): InvariantViolation[] {
  const out: InvariantViolation[] = [];
  const bad = (id: InvariantId, detail: string) => out.push({ id, detail });
  const bases = new Set(pack.overnightBaseIds);
  const edgeById = new Map(pack.edges.map((e) => [e.id, e]));
  const poiById = new Map(pack.pois.map((p) => [p.id, p]));

  if (!fitsBudget(plan.cost, input)) {
    bad("budget_with_reserve", `total ${plan.cost.total} + reserve ${input.reserveKzt} > budget ${input.budgetKzt}`);
  }
  const { total, ...parts } = plan.cost;
  if (total !== sumParts(parts)) bad("cost_parts_sum", `total ${total} ≠ parts ${sumParts(parts)}`);

  const edges = plan.edgeIds.map((id) => edgeById.get(id));
  if (edges.some((e) => e === undefined)) {
    bad("road_chain", "unknown edge id");
  } else if (edges.length > 0) {
    if (edges[0]?.from !== input.startId) bad("road_chain", `starts at ${edges[0]?.from}, not ${input.startId}`);
    if (edges.at(-1)?.to !== input.endId) bad("road_chain", `ends at ${edges.at(-1)?.to}, not ${input.endId}`);
    edges.slice(1).forEach((e, i) => {
      if (e?.from !== edges[i]?.to) bad("road_chain", `gap between ${edges[i]?.id} and ${e?.id}`);
    });
    const meters = edges.reduce((s, e) => s + (e?.distanceM ?? 0), 0);
    if (plan.distanceM !== meters) bad("distance_matches_edges", `${plan.distanceM} m ≠ edges ${meters} m`);
  }

  const dayLimit = DAY_START_MINUTE + input.dailyMinutes;
  const attractions = plan.stops.filter((s) => !bases.has(s.poiId));
  if (new Set(attractions.map((s) => s.poiId)).size !== attractions.length) bad("no_duplicate_attractions", "repeated POI");
  for (const s of attractions) {
    if (s.departureMinute > dayLimit) bad("daily_limit", `${s.poiId} day ${s.day} leaves at ${s.departureMinute} > ${dayLimit}`);
  }
  const overnightDays = plan.stops.filter((s) => bases.has(s.poiId)).map((s) => s.day);
  const expectedDays = Array.from({ length: input.days - 1 }, (_, i) => i + 1);
  if (overnightDays.join(",") !== expectedDays.join(",")) {
    bad("overnights_at_bases", `overnights on days [${overnightDays}], expected [${expectedDays}]`);
  }
  for (const id of input.requiredPoiIds) {
    if (!attractions.some((s) => s.poiId === id)) bad("required_stops", `${id} missing`);
  }
  if (attractions.length === 0) bad("has_attraction", "no attraction");

  if (input.nightDriving === "forbid") {
    if (plan.warnings.some((w) => w.startsWith(NIGHT_WARNING_PREFIX))) bad("no_night_driving_when_forbidden", "night warning present");
    for (const s of attractions) {
      const poi = poiById.get(s.poiId);
      if (poi?.access !== "car") continue;
      const sunset = sunTimes(tripDate(input.startDate, s.day), poi.coordinates).sunsetMin;
      if (s.arrivalMinute > sunset) bad("no_night_driving_when_forbidden", `${s.poiId} reached at ${s.arrivalMinute} after sunset ${sunset}`);
    }
  }
  return out;
}
