/**
 * Everything the recompute sheet decides, as pure functions: what to send to `planner.replan`, how the
 * proposal differs from the active plan, why a recompute failed and whether a proposal went stale.
 * Routes, costs and times always come from the core; this file only compares and labels them.
 */
import { z } from "zod";
import type { Failure, Proposal, ReplanChanges } from "@/domain/contracts";
import { EVENT_TTL_MINUTES, isEventActive } from "@/domain/events";
import { DAY_START_MINUTE } from "@/domain/optimizer";
import type { Plan, RegionPack, Stop, TravelEvent, Trip } from "@/domain/types";
import { parseKzt, summarizeBudget, totalFromRemaining } from "./trip-budget";
import { isOvernight, stopStates } from "./trip-progress";

// ---- Form → ReplanChanges ----------------------------------------------------------------------

export type ReplanDraft = {
  /** Null until the traveler edits the field: an untouched budget is never sent as a change. */
  remainingText: string | null;
  avoidPoiIds: string[];
  releasePoiIds: string[];
  demoClosedPoiIds: string[];
  /** Plan B (E8): towns assumed to have nowhere to stay, for this calculation only. */
  noNightPoiIds: string[];
};

export const EMPTY_DRAFT: ReplanDraft = { remainingText: null, avoidPoiIds: [], releasePoiIds: [], demoClosedPoiIds: [], noNightPoiIds: [] };

/** What the budget field shows before it is edited. */
export function remainingFieldText(trip: Trip): string {
  return String(Math.max(0, summarizeBudget(trip).remainingKzt));
}

export type BudgetFieldError = "not_a_number" | "below_reserve" | "empty";
export type ChangesResult = { ok: true; changes: ReplanChanges } | { ok: false; code: BudgetFieldError };

/** An untouched or unchanged budget and empty lists are left out of the changes. */
export function changesFromDraft(trip: Trip, draft: ReplanDraft): ChangesResult {
  const changes: ReplanChanges = {};
  if (draft.remainingText !== null && draft.remainingText !== remainingFieldText(trip)) {
    const remaining = parseKzt(draft.remainingText);
    if (remaining === null) return { ok: false, code: "not_a_number" };
    const total = totalFromRemaining(remaining, trip);
    if (!total.ok) return { ok: false, code: total.code };
    if (total.totalKzt !== trip.input.budgetKzt) changes.budgetKzt = total.totalKzt;
  }
  if (draft.avoidPoiIds.length > 0) changes.avoidPoiIds = [...draft.avoidPoiIds];
  if (draft.releasePoiIds.length > 0) changes.releaseRequiredPoiIds = [...draft.releasePoiIds];
  return { ok: true, changes };
}

export function hasChanges(changes: ReplanChanges): boolean {
  return Object.values(changes).some((value) => value !== undefined);
}

/** Attractions of the active plan the traveler has not reached yet. */
export function attractionsAhead(trip: Trip, pack: RegionPack): Stop[] {
  const states = stopStates(trip, pack);
  return trip.activePlan.stops.filter((stop, i) => (states[i] === "next" || states[i] === "ahead") && !isOvernight(stop, pack));
}

/** Attractions without a mark that `replan` drops: the traveler is at them or already past them. */
export function unmarkedAttractions(trip: Trip, pack: RegionPack): Stop[] {
  const states = stopStates(trip, pack);
  return trip.activePlan.stops.filter((stop, i) => (states[i] === "here" || states[i] === "unmarked") && !isOvernight(stop, pack));
}

export function releasableRequired(trip: Trip): string[] {
  return trip.input.requiredPoiIds.filter((id) => !trip.visitedPoiIds.includes(id));
}

// ---- Events ------------------------------------------------------------------------------------

export function activeEvents(events: readonly TravelEvent[], now: string): TravelEvent[] {
  return events.filter((event) => isEventActive(event, now));
}

/** Demo mode only. Simulated closures live in the open sheet and are never stored with real events. */
export function demoClosures(poiIds: readonly string[], now: string): TravelEvent[] {
  const expiresAt = new Date(Date.parse(now) + EVENT_TTL_MINUTES.closure * 60_000).toISOString();
  return poiIds.map((poiId) => ({
    id: `demo-closure-${poiId}`,
    poiId,
    type: "closure",
    severity: "critical",
    status: "confirmed",
    confidence: 1,
    observedAt: now,
    expiresAt,
    source: "demo",
    description: "Демо: закрытие для показа, не настоящее событие",
  }));
}

// ---- Proposal review ---------------------------------------------------------------------------

export type ReviewMark = "removed" | "added" | "moved" | "time" | null;
export type ReviewItem = { stop: Stop; overnight: boolean; mark: ReviewMark };
export type ReviewDay = { day: number; before: ReviewItem[]; after: ReviewItem[] };

/**
 * - same: the route and its times did not change. It must not look like a new plan;
 * - timing: the same places on the same days, but other times or another night's stay;
 * - changed: places were added, removed or moved.
 */
export type ReviewKind = "same" | "timing" | "changed";

export type ProposalReview = {
  kind: ReviewKind;
  addedPoiIds: string[];
  removedPoiIds: string[];
  movedPoiIds: string[];
  days: ReviewDay[];
  /**
   * False when the core's own diff contradicts the two plans it returned (it takes tonight's base for
   * reached when the traveler starts the day there). Its deltas and summary are then shown as unreliable.
   */
  coreDiffReliable: boolean;
};

export function reviewProposal(trip: Trip, proposal: Proposal, pack: RegionPack): ProposalReview {
  const before = trip.activePlan.stops.filter((stop) => stop.status !== "skipped");
  const after = proposal.plan.stops.filter((stop) => stop.status !== "skipped");
  const ahead = attractionsAhead(trip, pack);
  const aheadNew = proposal.plan.stops.filter((stop) => stop.status === "planned" && !isOvernight(stop, pack));

  const aheadIds = ahead.map((stop) => stop.poiId);
  const aheadNewIds = aheadNew.map((stop) => stop.poiId);
  const addedPoiIds = aheadNewIds.filter((id) => !aheadIds.includes(id));
  const removedPoiIds = aheadIds.filter((id) => !aheadNewIds.includes(id));
  const commonOld = ahead.filter((stop) => aheadNewIds.includes(stop.poiId));
  const commonNew = aheadNew.filter((stop) => aheadIds.includes(stop.poiId));
  const movedPoiIds = commonOld
    .filter((stop, i) => commonNew[i].poiId !== stop.poiId || commonNew.find((other) => other.poiId === stop.poiId)?.day !== stop.day)
    .map((stop) => stop.poiId);

  const changed = addedPoiIds.length + removedPoiIds.length + movedPoiIds.length > 0;
  const same = before.map(stopKey).join() === after.map(stopKey).join();
  return {
    kind: changed ? "changed" : same ? "same" : "timing",
    addedPoiIds,
    removedPoiIds,
    movedPoiIds,
    days: reviewDays(trip.input.days, before, after, movedPoiIds, pack),
    coreDiffReliable:
      !coreSkipsAhead(trip, pack) &&
      sameSet(addedPoiIds, proposal.diff.addedPoiIds) &&
      sameSet(removedPoiIds, proposal.diff.removedPoiIds) &&
      sameSet(movedPoiIds, proposal.diff.reorderedPoiIds),
  };
}

/** `replan` counts any stop at the current place and day as reached, even one that is still ahead. */
function coreSkipsAhead(trip: Trip, pack: RegionPack): boolean {
  const states = stopStates(trip, pack);
  return trip.activePlan.stops.some(
    (stop, i) => (states[i] === "next" || states[i] === "ahead") && stop.poiId === trip.currentPoiId && stop.day === trip.currentDay,
  );
}

function reviewDays(days: number, before: Stop[], after: Stop[], moved: readonly string[], pack: RegionPack): ReviewDay[] {
  const mark = (stop: Stop, others: Stop[], gone: "removed" | "added"): ReviewMark => {
    const overnight = isOvernight(stop, pack);
    const twin = others.find(
      (other) => other.poiId === stop.poiId && isOvernight(other, pack) === overnight && (!overnight || other.day === stop.day),
    );
    if (!twin) return gone;
    if (!overnight && moved.includes(stop.poiId)) return "moved";
    if (twin.day !== stop.day) return "moved";
    return stopKey(twin) === stopKey(stop) ? null : "time";
  };
  return Array.from({ length: days }, (_, i): ReviewDay => {
    const day = i + 1;
    const items = (own: Stop[], others: Stop[], gone: "removed" | "added") =>
      own
        .filter((stop) => stop.day === day)
        .map((stop): ReviewItem => ({ stop, overnight: isOvernight(stop, pack), mark: mark(stop, others, gone) }));
    return { day, before: items(before, after, "removed"), after: items(after, before, "added") };
  });
}

// ---- Failures ----------------------------------------------------------------------------------

export type FailureCause =
  | { kind: "pack_version" }
  | { kind: "past_daily_limit"; lastDay: boolean; limitMinute: number }
  | { kind: "required_blocked"; poiIds: string[] }
  | { kind: "budget_committed"; committedKzt: number; reserveKzt: number; budgetKzt: number }
  | { kind: "no_road" }
  | { kind: "infeasible" }
  | { kind: "search_exhausted" }
  | { kind: "stale" }
  | { kind: "invalid" };

const CommittedDetails = z.object({ committed: z.record(z.string(), z.number()), reserveKzt: z.number(), budgetKzt: z.number() });
const RequiredDetails = z.object({ required: z.array(z.object({ id: z.string() })) });
const RoadDetails = z.object({ from: z.string(), endId: z.string() });

export function failureCause(failure: Failure, trip: Trip, pack: RegionPack): FailureCause {
  if (failure.code === "stale_revision") return { kind: "stale" };
  if (failure.code === "invalid_input") {
    return { kind: trip.activePlan.packVersion === pack.version ? "invalid" : "pack_version" };
  }
  const committed = CommittedDetails.safeParse(failure.details);
  if (committed.success) {
    const { committed: parts, reserveKzt, budgetKzt } = committed.data;
    const committedKzt = Math.round(Object.values(parts).reduce((sum, value) => sum + value, 0));
    return { kind: "budget_committed", committedKzt, reserveKzt, budgetKzt };
  }
  const required = RequiredDetails.safeParse(failure.details);
  if (required.success) return { kind: "required_blocked", poiIds: required.data.required.map((row) => row.id) };
  if (RoadDetails.safeParse(failure.details).success) return { kind: "no_road" };
  const limitMinute = DAY_START_MINUTE + trip.input.dailyMinutes;
  if (isPastDailyLimit(trip, pack)) return { kind: "past_daily_limit", lastDay: trip.currentDay === trip.input.days, limitMinute };
  return { kind: failure.code };
}

/**
 * No way to finish today inside the daily limit from here and now, even straight to the end (last day)
 * or to the nearest overnight base. The core then finds no route; see `brain/KNOWLEDGE.md`, problem 2.
 */
export function isPastDailyLimit(trip: Trip, pack: RegionPack): boolean {
  const clock = Math.max(trip.currentMinute, DAY_START_MINUTE);
  const targets = trip.currentDay === trip.input.days ? [trip.input.endId] : pack.overnightBaseIds;
  const arrivals = targets.flatMap((target) => {
    if (target === trip.currentPoiId) return [clock];
    const edge = pack.edges.find((candidate) => candidate.accessible && candidate.from === trip.currentPoiId && candidate.to === target);
    return edge ? [clock + edge.durationMin] : [];
  });
  return arrivals.length > 0 && Math.min(...arrivals) > DAY_START_MINUTE + trip.input.dailyMinutes;
}

// ---- Staleness ---------------------------------------------------------------------------------

/** What a preview was computed from, beyond what the core's fingerprint covers. */
export type PreviewBase = { trip: Trip; events: readonly TravelEvent[]; now: string };

/**
 * The fingerprint does not include stop marks, and an event may start or expire while the sheet is
 * open, so both are compared here before `acceptProposal` checks the rest.
 */
export function isPreviewStale(base: PreviewBase, stored: Trip, now: string): boolean {
  return marksKey(base.trip.activePlan) !== marksKey(stored.activePlan) || eventsKey(base.events, base.now) !== eventsKey(base.events, now);
}

function marksKey(plan: Plan): string {
  return `${plan.revision}|${plan.stops.map((stop) => `${stopKey(stop)}:${stop.status}`).join()}`;
}

function eventsKey(events: readonly TravelEvent[], now: string): string {
  return activeEvents(events, now)
    .map((event) => event.id)
    .sort()
    .join();
}

// ------------------------------------------------------------------------------------------------

function stopKey(stop: Stop): string {
  return `${stop.day}:${stop.poiId}@${stop.arrivalMinute}-${stop.departureMinute}`;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

