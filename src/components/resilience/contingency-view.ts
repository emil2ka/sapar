/** What the plan B panel says, derived from the core's proposals. Pure; it compares and counts, nothing more. */
import type { FailureCode, Proposal } from "@/domain/contracts";
import type { Plan, RegionPack, Trip } from "@/domain/types";
import { isOvernight } from "@/components/trip/trip-progress";
import { EMPTY_DRAFT, reviewProposal, type ProposalReview, type ReplanDraft } from "@/components/trip/trip-replan";
import type { ContingencyReport } from "./contingency-job";
import { contingencyTargets, type ContingencyCase } from "./engine/resilience";

/**
 * - route: there is a plan B with at least one place ahead;
 * - road_only: the recompute is feasible, but no places are left, only the way to the end;
 * - none: the planner found nothing.
 */
export type PlanBKind = "route" | "road_only" | "none";

export type NightChange = { day: number; before: string | null; after: string | null };

export type PlanBRow = {
  source: ContingencyCase;
  kind: PlanBKind;
  /** Lost besides the place assumed closed. */
  droppedPoiIds: string[];
  addedPoiIds: string[];
  movedPoiIds: string[];
  nightChanges: NightChange[];
  /** Attractions ahead in the plan B. */
  placesAhead: number;
  /** Null when the core's own comparison contradicts its plan (see `coreDiffReliable`). */
  delta: { costKzt: number; driveMin: number } | null;
  /** Opens the recompute sheet with the same question; null when there is nothing to accept. */
  draft: ReplanDraft | null;
  failure: FailureCode | null;
};

export type PlanBSummary = {
  places: { total: number; withPlanB: number; onlyByRelease: number; roadOnly: number };
  nights: { total: number; withPlanB: number };
  uncheckedNights: string[];
};

export type PlanBView = {
  summary: PlanBSummary;
  places: PlanBRow[];
  nights: PlanBRow[];
  /** A recompute changes the route even when nothing closes: part of every difference is not the closure. */
  baselineChanges: boolean;
  /** The route cannot be recomputed even when nothing closes. */
  baselineFailed: boolean;
};

export function planBView(trip: Trip, pack: RegionPack, report: ContingencyReport): PlanBView {
  const rows = report.cases.map((source) => toRow(source, trip, pack));
  const places = rows.filter((row) => row.source.kind === "place");
  const nights = rows.filter((row) => row.source.kind === "night");
  const withPlanB = (list: readonly PlanBRow[]) => list.filter((row) => row.kind === "route");
  const baseline = report.baseline?.proposal ?? null;
  return {
    summary: {
      places: {
        total: places.length,
        withPlanB: withPlanB(places).length,
        onlyByRelease: withPlanB(places).filter((row) => row.source.outcome === "drops_required").length,
        roadOnly: places.filter((row) => row.kind === "road_only").length,
      },
      nights: { total: nights.length, withPlanB: withPlanB(nights).length },
      uncheckedNights: contingencyTargets(trip, pack).uncheckedNights,
    },
    places,
    nights,
    baselineChanges: baseline !== null && reviewProposal(trip, baseline, pack).kind !== "same",
    baselineFailed: report.baseline !== null && baseline === null,
  };
}

function toRow(source: ContingencyCase, trip: Trip, pack: RegionPack): PlanBRow {
  const { proposal, poiId } = source;
  if (!proposal) {
    return {
      source,
      kind: "none",
      droppedPoiIds: [],
      addedPoiIds: [],
      movedPoiIds: [],
      nightChanges: [],
      placesAhead: 0,
      delta: null,
      draft: null,
      failure: source.failure,
    };
  }
  const review = reviewProposal(trip, proposal, pack);
  const placesAhead = proposal.plan.stops.filter((stop) => stop.status === "planned" && !isOvernight(stop, pack)).length;
  return {
    source,
    kind: placesAhead > 0 || (source.kind === "night" && review.removedPoiIds.length === 0) ? "route" : "road_only",
    droppedPoiIds: review.removedPoiIds.filter((id) => id !== poiId),
    addedPoiIds: review.addedPoiIds,
    movedPoiIds: review.movedPoiIds,
    nightChanges: nightChanges(trip.activePlan, proposal.plan, pack),
    placesAhead,
    delta: deltaOf(review, proposal),
    draft: draftFor(source),
    failure: null,
  };
}

function deltaOf(review: ProposalReview, proposal: Proposal): PlanBRow["delta"] {
  return review.coreDiffReliable ? { costKzt: proposal.diff.costDeltaKzt, driveMin: proposal.diff.driveDeltaMin } : null;
}

/**
 * A closed place becomes the traveler's own decision not to go there, so that later recomputes remember it.
 * For a night the planner has no such decision; the sheet repeats the assumption instead.
 */
export function draftFor(source: Pick<ContingencyCase, "kind" | "poiId" | "required">): ReplanDraft {
  if (source.kind === "night") return { ...EMPTY_DRAFT, noNightPoiIds: [source.poiId] };
  return { ...EMPTY_DRAFT, avoidPoiIds: [source.poiId], releasePoiIds: source.required ? [source.poiId] : [] };
}

function nightChanges(before: Plan, after: Plan, pack: RegionPack): NightChange[] {
  const nightOf = (plan: Plan, day: number) => plan.stops.find((stop) => stop.day === day && isOvernight(stop, pack))?.poiId ?? null;
  const days = [...new Set([...before.stops, ...after.stops].map((stop) => stop.day))].sort((a, b) => a - b);
  return days
    .map((day) => ({ day, before: nightOf(before, day), after: nightOf(after, day) }))
    .filter((change) => change.before !== change.after);
}
