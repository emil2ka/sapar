/**
 * Adaptive replanning (AGENTS.md §8.5, BACKEND.md "Replan"). Pure and deterministic.
 *
 * - History is frozen: visited/skipped stops and past overnights stay as they are.
 * - The remaining suffix is re-optimized from the traveler's current POI/day/minute.
 * - Cost = elapsed part + planned future. For the elapsed part each category counts
 *   max(actual expenses, planned elapsed cost), so recorded spending is never double counted
 *   and unrecorded spending is not silently dropped. Future part = remaining food/lodging + fuel
 *   and fees of the new suffix.
 * - replan never mutates the trip; acceptProposal checks revision + fingerprint and returns a new trip.
 */
import type { AcceptResult, Failure, PlanDiff, Proposal, ReplanChanges, ReplanResult } from "./contracts";
import { composeBreakdown, fitsBudget, poiFeeKzt, routeNodeOf, transferCostKzt, ZERO_COST, type CostParts } from "./costs";
import { deriveEventEffects } from "./events";
import { DAY_START_MINUTE, searchFromSeed, WARNING } from "./optimizer";
import { validatePack } from "./pack";
import { canonicalJson } from "./relay";
import { TripInputSchema, TripSchema } from "./schemas";
import type { Edge, Expense, Plan, RegionPack, Stop, TravelEvent, Trip, TripInput } from "./types";

/** Expense categories the cost model understands. Anything else is counted as `other`. */
export const EXPENSE_CATEGORIES = ["fuel", "food", "lodging", "fees", "transfer", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const REASON = {
  poiClosed: "poi_closed",
  edgeClosed: "edge_closed",
  avoided: "avoided",
  requiredReleased: "required_released",
  budgetChanged: "budget_changed",
  oldPlanOverBudget: "old_plan_over_budget",
  spendingAbovePlan: "spending_above_plan",
  oldRouteUnavailable: "old_route_unavailable",
  noRouteChange: "no_route_change",
  /** No regular plan fits; the proposal is the shortest road home (see plan warnings). */
  emergencyRouteHome: "emergency_route_home",
} as const;

export function replan(
  trip: Trip,
  pack: RegionPack,
  events: TravelEvent[],
  changes: ReplanChanges,
  now: string,
): ReplanResult {
  const parsedTrip = TripSchema.safeParse(trip);
  if (!parsedTrip.success) return fail("invalid_input", "Некорректное состояние поездки", parsedTrip.error.issues);
  const packCheck = validatePack(pack);
  if (!packCheck.ok) return fail("invalid_input", "Некорректный пакет региона", packCheck.issues);
  if (Number.isNaN(Date.parse(now))) return fail("invalid_input", "Некорректное время now");
  if (trip.activePlan.packVersion !== pack.version) {
    return fail("invalid_input", "План построен на другой версии пакета региона", {
      planPackVersion: trip.activePlan.packVersion,
      packVersion: pack.version,
    });
  }

  const input = effectiveInput(trip.input, changes);
  const parsedInput = TripInputSchema.safeParse(input);
  if (!parsedInput.success) return fail("invalid_input", "Некорректные изменения", parsedInput.error.issues);

  const history = deriveHistory(trip, pack);
  const committed = committedCosts(trip, history, pack);

  const result = searchFromSeed(parsedInput.data, pack, events, now, {
    day: trip.currentDay,
    node: trip.currentPoiId,
    clock: Math.max(trip.currentMinute, DAY_START_MINUTE),
    excludedPoiIds: [...history.visitedIds, ...history.skippedIds, ...(input.avoidPoiIds ?? [])],
    requiredPoiIds: input.requiredPoiIds.filter((id) => !history.visitedIds.includes(id)),
    committed: committed.parts,
    fuelCreditKzt: committed.fuelCreditKzt,
    allowNoAttractions: true,
  });
  let suffix: Plan;
  let emergency = false;
  if (result.ok) {
    suffix = result.plans[0];
  } else {
    // PLAN §4.1 #2: a traveler who is late on the last day, or already past today's limit, still
    // needs a real way home. Only then do we build the shortest-time road home and flag it.
    const dayLimit = DAY_START_MINUTE + input.dailyMinutes;
    const late = trip.currentDay === input.days || Math.max(trip.currentMinute, DAY_START_MINUTE) > dayLimit;
    const home = late && result.code !== "invalid_input" ? emergencyRouteHome(trip, pack, events, now, input, committed) : null;
    if (!home) return result;
    suffix = home;
    emergency = true;
  }
  const baseRevision = trip.activePlan.revision;
  const plan: Plan = {
    id: `${trip.id}-r${baseRevision + 1}`,
    revision: baseRevision + 1,
    stops: [...history.frozenStops, ...suffix.stops],
    edgeIds: [...history.traveledEdges.map((e) => e.id), ...suffix.edgeIds],
    cost: suffix.cost,
    driveMinutes: history.traveledDriveMin + suffix.driveMinutes,
    distanceM: history.traveledDistanceM + suffix.distanceM,
    score: suffix.score,
    warnings: [...new Set([...suffix.warnings, ...history.warnings])].sort(),
    packVersion: pack.version,
  };

  const diff = computeDiff({ trip, pack, events, now, input, history, committed, suffix, changes });
  if (emergency) diff.reasonCodes = [...new Set([...diff.reasonCodes, REASON.emergencyRouteHome])].sort();
  return { ok: true, proposal: { baseRevision, plan, diff, changes, fingerprint: tripFingerprint(trip) } };
}

export function acceptProposal(trip: Trip, proposal: Proposal, now: string): AcceptResult {
  const parsedTrip = TripSchema.safeParse(trip);
  if (!parsedTrip.success) return fail("invalid_input", "Некорректное состояние поездки", parsedTrip.error.issues);
  if (proposal.baseRevision !== trip.activePlan.revision) {
    return fail("stale_revision", "План уже изменился. Пересчитайте предложение.", {
      baseRevision: proposal.baseRevision,
      activeRevision: trip.activePlan.revision,
    });
  }
  if (proposal.fingerprint !== tripFingerprint(trip)) {
    return fail("stale_revision", "Поездка изменилась после расчёта (расходы, позиция или посещения). Пересчитайте предложение.");
  }
  if (proposal.plan.revision !== proposal.baseRevision + 1) {
    return fail("invalid_input", "Ревизия предложенного плана должна быть baseRevision + 1");
  }

  const next: Trip = {
    ...trip,
    input: effectiveInput(trip.input, proposal.changes),
    activePlan: proposal.plan,
    previousPlans: [...trip.previousPlans, trip.activePlan],
    updatedAt: now,
  };
  const checked = TripSchema.safeParse(next);
  if (!checked.success) return fail("invalid_input", "Принятый план даёт некорректную поездку", checked.error.issues);
  return { ok: true, trip: checked.data };
}

/** Deterministic hash of every trip field a proposal depends on. */
export function tripFingerprint(trip: Trip): string {
  const expenses = [...trip.expenses]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => [e.id, e.category, e.amountKzt]);
  // Canonical: a trip read back from storage keeps its meaning but not always its key order.
  return hash(
    canonicalJson([
      trip.activePlan.revision,
      trip.activePlan.id,
      trip.currentPoiId,
      trip.currentDay,
      trip.currentMinute,
      [...trip.visitedPoiIds].sort(),
      expenses,
      trip.input,
    ]),
  );
}

export function actualSpendByCategory(expenses: readonly Expense[]): CostParts {
  const parts: CostParts = { ...ZERO_COST };
  for (const expense of expenses) {
    const category = (EXPENSE_CATEGORIES as readonly string[]).includes(expense.category)
      ? (expense.category as ExpenseCategory)
      : "other";
    parts[category] += expense.amountKzt;
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------

type History = {
  frozenStops: Stop[];
  /** Planned stops of the active plan still ahead of the traveler (old suffix), in order. */
  remainingStops: Stop[];
  visitedIds: string[];
  skippedIds: string[];
  traveledEdges: Edge[];
  traveledDistanceM: number;
  traveledDriveMin: number;
  warnings: string[];
};

function deriveHistory(trip: Trip, pack: RegionPack): History {
  const isOvernight = (s: Stop) => pack.overnightBaseIds.includes(s.poiId) && s.departureMinute >= 1440;
  const isVisited = (s: Stop) => s.status === "visited" || (!isOvernight(s) && trip.visitedPoiIds.includes(s.poiId));
  const isDone = (s: Stop) =>
    isVisited(s) || s.status === "skipped" || (isOvernight(s) && s.day < trip.currentDay);

  const stops = trip.activePlan.stops;
  let frozenIndex = -1;
  stops.forEach((s, i) => {
    if (isDone(s) || (s.poiId === trip.currentPoiId && s.day === trip.currentDay)) frozenIndex = i;
  });

  const frozenStops = stops
    .slice(0, frozenIndex + 1)
    .filter(isDone)
    .map((s): Stop => (isVisited(s) || isOvernight(s) ? { ...s, status: "visited" } : s));
  const remainingStops = stops.slice(frozenIndex + 1).filter((s) => s.status === "planned");

  // Path actually driven: start → visited attractions and past overnights → current position.
  // A transfer POI was reached from its transfer point, so the car only went there.
  const poiById = new Map(pack.pois.map((p) => [p.id, p]));
  const pathNodes = [
    trip.input.startId,
    ...frozenStops.filter((s) => s.status !== "skipped").map((s) => routeNodeOf(poiById.get(s.poiId), s.poiId)),
    routeNodeOf(poiById.get(trip.currentPoiId), trip.currentPoiId),
  ];
  const legs = collapse(pathNodes);
  const edgeById = new Map(pack.edges.map((e) => [e.id, e]));
  const traveledEdges: Edge[] = [];
  const warnings: string[] = [];
  for (let i = 1; i < legs.length; i += 1) {
    const edge = edgeById.get(`${legs[i - 1]}__${legs[i]}`);
    if (edge) traveledEdges.push(edge);
    else warnings.push(`traveled_leg_unknown:${legs[i - 1]}__${legs[i]}`);
  }

  return {
    frozenStops,
    remainingStops,
    visitedIds: [
      ...new Set([...trip.visitedPoiIds, ...frozenStops.filter((s) => s.status === "visited" && !isOvernight(s)).map((s) => s.poiId)]),
    ],
    skippedIds: frozenStops.filter((s) => s.status === "skipped").map((s) => s.poiId),
    traveledEdges,
    traveledDistanceM: traveledEdges.reduce((sum, e) => sum + e.distanceM, 0),
    traveledDriveMin: traveledEdges.reduce((sum, e) => sum + e.durationMin, 0),
    warnings,
  };
}

type Committed = { parts: CostParts; fuelCreditKzt: number; spendingAbovePlan: boolean };

/**
 * Elapsed + fixed-future costs before the new suffix (PLAN §4.1 fix for prepaid items).
 * - Expenses with `covers: {fromDay,toDay}` pay exactly those food days / lodging nights.
 * - Expenses with `covers: {liters}` buy fuel; unburned liters become a credit against future fuel.
 * - Expenses without `covers` pay for what was consumed: the elapsed part counts
 *   max(uncovered actual, planned elapsed not covered by prepaid units).
 * - Future units not prepaid are added at plan rates.
 */
function committedCosts(trip: Trip, history: History, pack: RegionPack): Committed {
  const { input } = trip;
  const isCovered = (e: Expense) => e.covers !== undefined;
  const actual = actualSpendByCategory(trip.expenses);
  const uncovered = actualSpendByCategory(trip.expenses.filter((e) => !isCovered(e)));
  const covered = actualSpendByCategory(trip.expenses.filter(isCovered));

  const prepaidUnits = (category: ExpenseCategory, maxUnit: number): Set<number> => {
    const units = new Set<number>();
    for (const e of trip.expenses) {
      if (e.category !== category || !e.covers || !("fromDay" in e.covers)) continue;
      for (let u = e.covers.fromDay; u <= Math.min(e.covers.toDay, maxUnit); u += 1) units.add(u);
    }
    return units;
  };
  const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const countNot = (units: number[], paid: Set<number>) => units.filter((u) => !paid.has(u)).length;

  const foodRate = input.people * input.foodPerPersonDayKzt;
  const foodPaid = prepaidUnits("food", input.days);
  const food =
    covered.food +
    Math.max(uncovered.food, foodRate * countNot(range(1, trip.currentDay), foodPaid)) +
    foodRate * countNot(range(trip.currentDay + 1, input.days), foodPaid);

  const nightRate = input.lodgingPerGroupNightKzt;
  const nightsPaid = prepaidUnits("lodging", input.days - 1);
  const lodging =
    covered.lodging +
    Math.max(uncovered.lodging, nightRate * countNot(range(1, trip.currentDay - 1), nightsPaid)) +
    nightRate * countNot(range(trip.currentDay, input.days - 1), nightsPaid);

  const litersBought = trip.expenses.reduce(
    (sum, e) => sum + (e.category === "fuel" && e.covers && "liters" in e.covers ? e.covers.liters : 0),
    0,
  );
  const litersBurned = (history.traveledDistanceM / 1000) * (input.consumptionLPer100Km / 100);
  const fuelPlannedUncovered = Math.max(0, litersBurned - litersBought) * input.fuelPriceKztPerL;
  const fuel = covered.fuel + Math.max(uncovered.fuel, fuelPlannedUncovered);
  const fuelCreditKzt = Math.max(0, litersBought - litersBurned) * input.fuelPriceKztPerL;

  const poiById = new Map(pack.pois.map((p) => [p.id, p]));
  const visitedFees = history.visitedIds.reduce((sum, id) => {
    const poi = poiById.get(id);
    return sum + (poi ? (poiFeeKzt(poi, input.people) ?? 0) : 0);
  }, 0);
  const visitedTransfers = history.visitedIds.reduce((sum, id) => {
    const poi = poiById.get(id);
    return sum + (poi ? transferCostKzt(poi, input.people) : 0);
  }, 0);

  const parts: CostParts = {
    fuel,
    food,
    lodging,
    fees: Math.max(actual.fees, visitedFees),
    transfer: Math.max(actual.transfer, visitedTransfers),
    other: actual.other,
  };
  const spendingAbovePlan =
    uncovered.fuel > Math.round(fuelPlannedUncovered) ||
    uncovered.food > foodRate * countNot(range(1, trip.currentDay), foodPaid) ||
    uncovered.lodging > nightRate * countNot(range(1, trip.currentDay - 1), nightsPaid) ||
    actual.fees > visitedFees ||
    actual.transfer > visitedTransfers ||
    actual.other > 0;
  return { parts, fuelCreditKzt, spendingAbovePlan };
}

function computeDiff(args: {
  trip: Trip;
  pack: RegionPack;
  events: TravelEvent[];
  now: string;
  input: TripInput;
  history: History;
  committed: Committed;
  suffix: Plan;
  changes: ReplanChanges;
}): PlanDiff {
  const { trip, pack, input, history, suffix, changes } = args;
  const isAttraction = (s: Stop) => !pack.overnightBaseIds.includes(s.poiId);
  const oldSeq = history.remainingStops.filter(isAttraction);
  const newSeq = suffix.stops.filter(isAttraction);
  const oldIds = oldSeq.map((s) => s.poiId);
  const newIds = newSeq.map((s) => s.poiId);

  const addedPoiIds = newIds.filter((id) => !oldIds.includes(id));
  const removedPoiIds = oldIds.filter((id) => !newIds.includes(id));
  const commonOld = oldSeq.filter((s) => newIds.includes(s.poiId));
  const commonNew = newSeq.filter((s) => oldIds.includes(s.poiId));
  const reorderedPoiIds = commonOld
    .filter((s, i) => commonNew[i].poiId !== s.poiId || commonNew.find((n) => n.poiId === s.poiId)?.day !== s.day)
    .map((s) => s.poiId);

  // Old suffix estimate from the same position, priced with today's pack (closures ignored for comparison).
  const edgeById = new Map(pack.edges.map((e) => [e.id, e]));
  const poiById = new Map(pack.pois.map((p) => [p.id, p]));
  const routeNode = (id: string) => routeNodeOf(poiById.get(id), id);
  const oldLegs = collapse([routeNode(trip.currentPoiId), ...history.remainingStops.map((s) => routeNode(s.poiId)), input.endId]);
  const oldEdges = oldLegs.slice(1).map((to, i) => edgeById.get(`${oldLegs[i]}__${to}`));
  const oldRouteKnown = oldEdges.every((e) => e !== undefined);
  const oldDistance = oldEdges.reduce((sum, e) => sum + (e?.distanceM ?? 0), 0);
  const oldDrive = oldEdges.reduce((sum, e) => sum + (e?.durationMin ?? 0), 0);
  const oldFees = oldIds.reduce((sum, id) => {
    const poi = poiById.get(id);
    return sum + (poi ? (poiFeeKzt(poi, input.people) ?? 0) : 0);
  }, 0);
  const oldTransfers = oldIds.reduce((sum, id) => {
    const poi = poiById.get(id);
    return sum + (poi ? transferCostKzt(poi, input.people) : 0);
  }, 0);
  const oldCost = composeBreakdown(
    args.committed.parts,
    { distanceM: oldDistance, feesKzt: oldFees, transferKzt: oldTransfers, fuelCreditKzt: args.committed.fuelCreditKzt },
    input,
  );

  const effects = deriveEventEffects(args.events, args.now);
  const reasons = new Set<string>();
  for (const id of removedPoiIds) {
    if (effects.closedPoiIds.has(id)) reasons.add(`${REASON.poiClosed}:${id}`);
    if (input.avoidPoiIds?.includes(id)) reasons.add(`${REASON.avoided}:${id}`);
    if (changes.releaseRequiredPoiIds?.includes(id)) reasons.add(`${REASON.requiredReleased}:${id}`);
  }
  for (const edge of oldEdges) {
    if (edge && (effects.closedEdgeIds.has(edge.id) || !edge.accessible)) reasons.add(`${REASON.edgeClosed}:${edge.id}`);
  }
  if (changes.budgetKzt !== undefined && changes.budgetKzt !== trip.input.budgetKzt) reasons.add(REASON.budgetChanged);
  if (oldCost.total + input.reserveKzt > input.budgetKzt) reasons.add(REASON.oldPlanOverBudget);
  if (args.committed.spendingAbovePlan) reasons.add(REASON.spendingAbovePlan);
  if (!oldRouteKnown) reasons.add(REASON.oldRouteUnavailable);
  for (const w of suffix.warnings) if (w.startsWith(`${WARNING.unverifiedClosure}:`)) reasons.add(w);
  if (addedPoiIds.length + removedPoiIds.length + reorderedPoiIds.length === 0) reasons.add(REASON.noRouteChange);

  return {
    addedPoiIds,
    removedPoiIds,
    reorderedPoiIds,
    costDeltaKzt: suffix.cost.total - oldCost.total,
    driveDeltaMin: suffix.driveMinutes - oldDrive,
    reasonCodes: [...reasons].sort(),
  };
}

/** Shortest-duration accessible road from the current position to the trip's end, as a plan suffix. */
function emergencyRouteHome(
  trip: Trip,
  pack: RegionPack,
  events: TravelEvent[],
  now: string,
  input: TripInput,
  committed: Committed,
): Plan | null {
  const effects = deriveEventEffects(events, now);
  if (effects.closedPoiIds.has(input.endId)) return null;
  const usable = pack.edges.filter(
    (e) => e.accessible && !effects.closedEdgeIds.has(e.id) && (!effects.closedPoiIds.has(e.to) || e.to === input.endId),
  );
  const path = shortestPathByTime(trip.currentPoiId, input.endId, usable);
  if (!path) return null;

  const distanceM = path.reduce((sum, e) => sum + e.distanceM, 0);
  const driveMinutes = path.reduce((sum, e) => sum + e.durationMin, 0);
  const cost = composeBreakdown(committed.parts, { distanceM, feesKzt: 0, fuelCreditKzt: committed.fuelCreditKzt }, input);
  const arrival = Math.max(trip.currentMinute, DAY_START_MINUTE) + driveMinutes;
  const warnings = [`${WARNING.overDailyLimit}:${input.endId}`];
  if (arrival <= DAY_START_MINUTE + input.dailyMinutes) warnings.pop();
  if (!fitsBudget(cost, input)) warnings.push(`${WARNING.overBudget}:${input.endId}`);
  if (pack.version.startsWith("demo")) warnings.push(`${WARNING.demoData}:${pack.regionId}`);
  return {
    id: "emergency",
    revision: 0,
    stops: [],
    edgeIds: path.map((e) => e.id),
    cost,
    driveMinutes,
    distanceM,
    score: 0,
    warnings,
    packVersion: pack.version,
  };
}

function shortestPathByTime(from: string, to: string, edges: Edge[]): Edge[] | null {
  if (from === to) return [];
  const best = new Map<string, { time: number; via: Edge | null }>([[from, { time: 0, via: null }]]);
  const done = new Set<string>();
  const outgoing = new Map<string, Edge[]>();
  for (const e of [...edges].sort((a, b) => a.id.localeCompare(b.id))) outgoing.set(e.from, [...(outgoing.get(e.from) ?? []), e]);
  for (;;) {
    let current: string | null = null;
    for (const [node, { time }] of best) {
      if (!done.has(node) && (current === null || time < (best.get(current) as { time: number }).time)) current = node;
    }
    if (current === null) return null;
    if (current === to) break;
    done.add(current);
    const base = (best.get(current) as { time: number }).time;
    for (const e of outgoing.get(current) ?? []) {
      const time = base + e.durationMin;
      if (time < (best.get(e.to)?.time ?? Infinity)) best.set(e.to, { time, via: e });
    }
  }
  const path: Edge[] = [];
  for (let node = to; node !== from; ) {
    const via = best.get(node)?.via;
    if (!via) return null;
    path.unshift(via);
    node = via.from;
  }
  return path;
}

function effectiveInput(input: TripInput, changes: ReplanChanges): TripInput {
  const avoid = [...new Set([...(input.avoidPoiIds ?? []), ...(changes.avoidPoiIds ?? [])])].sort();
  const released = new Set([...(changes.releaseRequiredPoiIds ?? []), ...avoid]);
  return {
    ...input,
    budgetKzt: changes.budgetKzt ?? input.budgetKzt,
    requiredPoiIds: input.requiredPoiIds.filter((id) => !released.has(id)),
    ...(avoid.length > 0 ? { avoidPoiIds: avoid } : {}),
  };
}

function collapse(nodes: string[]): string[] {
  return nodes.filter((node, i) => i === 0 || node !== nodes[i - 1]);
}

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, "0");
}

function fail(code: Failure["code"], message: string, details?: unknown): Failure {
  return details === undefined ? { ok: false, code, message } : { ok: false, code, message, details };
}
