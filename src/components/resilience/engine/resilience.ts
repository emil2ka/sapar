/**
 * TEMPORARY: contract of PLAN §3, written by A until B moves it to `src/domain/resilience.ts` (N8).
 *
 * Plan B for everything still ahead: one place at a time leaves the route (see `placeCase`), or one
 * town at a time is assumed to have nowhere to stay, and the real `planner.replan` answers what happens
 * then. There is no second optimizer here. An assumed closure lives in memory for the length of one
 * call; it is never a real event, never shown and never stored.
 */
import type { FailureCode, Proposal, ReplanChanges, ReplanResult } from "@/domain/contracts";
import { EVENT_TTL_MINUTES } from "@/domain/events";
import { planner } from "@/domain/planner";
import type { RegionPack, TravelEvent, Trip } from "@/domain/types";
import { isOvernight, stopStates } from "@/components/trip/trip-progress";

export type ContingencyOutcome = "ok" | "drops_required" | "none";
export type Contingency = { poiId: string; outcome: ContingencyOutcome; proposal: Proposal | null };

/** `place`: an attraction closes. `night`: there is nowhere to stay in an overnight town. */
export type ContingencyKind = "place" | "night";
export type ContingencyCase = Contingency & {
  kind: ContingencyKind;
  /** Days of the trip the place is planned on. */
  days: number[];
  required: boolean;
  /** Why there is no plan B: `search_exhausted` is not a proof that none exists. */
  failure: FailureCode | null;
};

/**
 * Nothing is assumed closed: does a recompute keep the route at all? If it does not, the differences in
 * the cases below are not only about the closure, and the screen has to say so.
 */
export type ContingencyBaseline = { proposal: Proposal | null; failure: FailureCode | null };

export type ContingencyTargets = {
  places: string[];
  nights: string[];
  /**
   * Towns whose closure cannot be expressed honestly: a closure event shuts the whole point, and these
   * are also where the trip ends, so "nowhere to stay" would turn into "cannot get home".
   */
  uncheckedNights: string[];
};

export type ContingencyStep =
  | { type: "baseline"; baseline: ContingencyBaseline }
  | { type: "case"; case: ContingencyCase };

export function computeContingencies(trip: Trip, pack: RegionPack, events: TravelEvent[], now: string): Contingency[] {
  const result: Contingency[] = [];
  for (const step of contingencySteps(trip, pack, events, now)) {
    if (step.type !== "case") continue;
    const { poiId, outcome, proposal } = step.case;
    result.push({ poiId, outcome, proposal });
  }
  return result;
}

export function contingencyTargets(trip: Trip, pack: RegionPack): ContingencyTargets {
  const states = stopStates(trip, pack);
  const ahead = trip.activePlan.stops.filter((_, i) => states[i] === "next" || states[i] === "ahead");
  const unique = (ids: string[]) => [...new Set(ids)];
  const nights = unique(ahead.filter((stop) => isOvernight(stop, pack)).map((stop) => stop.poiId));
  return {
    places: unique(ahead.filter((stop) => !isOvernight(stop, pack)).map((stop) => stop.poiId)),
    nights: nights.filter((id) => id !== trip.input.endId),
    uncheckedNights: nights.filter((id) => id === trip.input.endId),
  };
}

/** Number of steps `contingencySteps` yields, for progress. Zero when there is nothing to check. */
export function contingencyStepCount(trip: Trip, pack: RegionPack): number {
  const { places, nights } = contingencyTargets(trip, pack);
  const cases = places.length + nights.length;
  return cases === 0 ? 0 : cases + 1;
}

/** One `replan` (two for a required place) per step, so the caller can pause or stop between steps. */
export function* contingencySteps(trip: Trip, pack: RegionPack, events: readonly TravelEvent[], now: string): Generator<ContingencyStep, void> {
  const { places, nights } = contingencyTargets(trip, pack);
  if (places.length + nights.length === 0) return;

  const baseline = planner.replan(trip, pack, [...events], {}, now);
  yield { type: "baseline", baseline: { proposal: proposalOf(baseline), failure: failureOf(baseline) } };
  for (const poiId of places) yield { type: "case", case: placeCase(trip, pack, events, now, poiId) };
  for (const poiId of nights) yield { type: "case", case: nightCase(trip, pack, events, now, poiId) };
}

// ------------------------------------------------------------------------------------------------

type CaseArgs = [trip: Trip, pack: RegionPack, events: readonly TravelEvent[], now: string, poiId: string];

/**
 * The place leaves the route the way the traveler takes it out in the recompute sheet: avoided, and released
 * if it was required. So the panel promises exactly the route that accepting it gives. A closure event would
 * also shut what starts from the place (the gondola from Medeu, the jeep from Saty) and answer differently.
 */
function placeCase(...[trip, pack, events, now, poiId]: CaseArgs): ContingencyCase {
  const required = trip.input.requiredPoiIds.includes(poiId);
  const changes: ReplanChanges = required ? { avoidPoiIds: [poiId], releaseRequiredPoiIds: [poiId] } : { avoidPoiIds: [poiId] };
  const result = planner.replan(trip, pack, [...events], changes, now);
  const base = { poiId, kind: "place" as const, days: plannedDays(trip, pack, poiId, "place"), required };
  return result.ok
    ? { ...base, outcome: required ? "drops_required" : "ok", proposal: result.proposal, failure: null }
    : { ...base, outcome: "none", proposal: null, failure: result.code };
}

function nightCase(...[trip, pack, events, now, poiId]: CaseArgs): ContingencyCase {
  const result = planner.replan(trip, pack, [...events, assumedClosure(poiId, now)], {}, now);
  return {
    poiId,
    kind: "night",
    days: plannedDays(trip, pack, poiId, "night"),
    required: false,
    outcome: result.ok ? "ok" : "none",
    proposal: proposalOf(result),
    failure: failureOf(result),
  };
}

function plannedDays(trip: Trip, pack: RegionPack, poiId: string, kind: ContingencyKind): number[] {
  const states = stopStates(trip, pack);
  const days = trip.activePlan.stops
    .filter((stop, i) => (states[i] === "next" || states[i] === "ahead") && stop.poiId === poiId && isOvernight(stop, pack) === (kind === "night"))
    .map((stop) => stop.day);
  return [...new Set(days)];
}

/** In memory only. "Confirmed" is what makes the planner treat it as closed; nobody confirmed anything. */
export function assumedClosure(poiId: string, now: string): TravelEvent {
  return {
    id: `assumed-closure-${poiId}`,
    poiId,
    type: "closure",
    severity: "critical",
    status: "confirmed",
    confidence: 1,
    observedAt: now,
    expiresAt: new Date(Date.parse(now) + EVENT_TTL_MINUTES.closure * 60_000).toISOString(),
    source: "demo",
    description: "Предположение для расчёта плана Б, не настоящее событие",
  };
}

function proposalOf(result: ReplanResult): Proposal | null {
  return result.ok ? result.proposal : null;
}

function failureOf(result: ReplanResult): FailureCode | null {
  return result.ok ? null : result.code;
}
