/**
 * Deterministic bounded beam search for 1–3 day car trips (AGENTS.md §8).
 * Pure TypeScript: no React, window, fetch, DB, AI or Date.now(). Same input + pack + now → same output.
 *
 * Model:
 * - Every day starts at DAY_START_MINUTE at the previous night's base (day 1: startId).
 * - A day may use at most `dailyMinutes` of driving + waiting + visiting, including the drive to
 *   that night's overnight base (days < last) or to `endId` (last day).
 * - Attractions = car-accessible POIs with known fees, not bases/start/end, not under a confirmed
 *   closure. Unknown opening hours are allowed with a warning; known hours are enforced.
 * - Plans with no attraction are not returned.
 *
 * Heuristic, not globally optimal. If the beam or expansion cap cut anything and nothing feasible
 * was found, the result is `search_exhausted`, not `infeasible`.
 */
import type { Failure, PlanResult } from "./contracts";
import { composeBreakdown, fitsBudget, fixedTripCostsKzt, poiFeeKzt, suffixFuelKzt, sumParts, transferCostKzt, ZERO_COST, type CostParts } from "./costs";
import { DEFAULT_NIGHT_DRIVING, sunTimes, tripDate } from "./daylight";
import { deriveEventEffects, type EventEffects } from "./events";
import { validatePack } from "./pack";
import { TripInputSchema } from "./schemas";
import type { Edge, NightDriving, POI, Plan, Profile, RegionPack, Stop, TravelEvent, TripInput } from "./types";

export const DAY_START_MINUTE = 8 * 60;
export const BEAM_WIDTH = 60;
export const MAX_EXPANSIONS = 20_000;
export const MAX_PLANS = 3;

/** AGENTS.md §8.3 initial weights (tunable, not empirically validated). */
export const PROFILE_WEIGHTS: Record<
  Profile,
  { interest: number; diversity: number; comfort: number; cost: number; drive: number; crowd: number; uncertainty: number }
> = {
  economy: { interest: 0.2, diversity: 0.1, comfort: 0.1, cost: 0.35, drive: 0.15, crowd: 0.05, uncertainty: 0.05 },
  balanced: { interest: 0.3, diversity: 0.15, comfort: 0.15, cost: 0.15, drive: 0.1, crowd: 0.1, uncertainty: 0.05 },
  adventure: { interest: 0.4, diversity: 0.25, comfort: 0.05, cost: 0.1, drive: 0.1, crowd: 0.05, uncertainty: 0.05 },
};

/** Warning codes are machine-readable `code:subjectId`; UI maps them to text. */
export const WARNING = {
  openingHoursUnknown: "opening_hours_unknown",
  unverifiedClosure: "unverified_closure",
  demoData: "demo_data",
  /** A traveler reported a wait; it is added to the visit. */
  waitReported: "wait_reported",
  /** A traveler reported a higher price; it is used as the fee estimate. */
  priceReported: "price_reported",
  /** Emergency route home that breaks the daily limit (replan only). */
  overDailyLimit: "over_daily_limit",
  /** Price/duration of a transfer (jeep, gondola) is a demo estimate. */
  transferEstimate: "transfer_estimate",
  /** Emergency route home that does not fit the budget with reserve (replan only). */
  overBudget: "over_budget",
  /** A leg ends after sunset (nightDriving "avoid" or "allow"). */
  nightDriving: "night_driving",
} as const;

/** Score penalty per hour driven after sunset when nightDriving is "avoid" (tunable, not validated). */
export const NIGHT_DRIVING_PENALTY_PER_HOUR = 0.15;

/** Score penalty per day with no attraction (tunable product weight, not validated). */
export const IDLE_DAY_PENALTY = 0.1;

/**
 * Search knobs. Production always uses the defaults; `/lab` uses an unbounded, unpruned search on
 * small instances as an exact reference to measure the beam's optimality gap.
 */
export type SearchOptions = {
  beamWidth?: number;
  maxExpansions?: number;
  /** Drop states dominated within the same day/node/visited set (default true). */
  pruneDominated?: boolean;
  /** Called once with search statistics; `capped` means the result is best-so-far, not exhaustive. */
  onStats?: (stats: SearchStats) => void;
};

export type SearchStats = { expansions: number; capped: boolean; cut: boolean };

type SearchState = {
  day: number;
  node: string;
  /** Minutes since local midnight of `day`. */
  clock: number;
  stops: Stop[];
  edgeIds: string[];
  visited: string[];
  distanceM: number;
  driveMinutes: number;
  feesKzt: number;
  transferKzt: number;
  /** Minutes driven after sunset (at the leg's destination). */
  nightDriveMin: number;
  warnings: string[];
  done: boolean;
};

/**
 * Where the search starts. planTrip seeds day 1 at startId; replan seeds the traveler's current
 * position with already visited/skipped POIs excluded and the elapsed costs committed.
 */
export type SearchSeed = {
  day: number;
  node: string;
  clock: number;
  excludedPoiIds: string[];
  requiredPoiIds: string[];
  committed: CostParts;
  /** Value of fuel already in the tank (prepaid liters not yet burned); reduces suffix fuel, never below 0. */
  fuelCreditKzt?: number;
  /** Replan may legitimately end with no further attractions (e.g. just drive home). */
  allowNoAttractions: boolean;
};

type Context = {
  input: TripInput;
  seed: SearchSeed;
  pack: RegionPack;
  poiById: Map<string, POI>;
  edgeByKey: Map<string, Edge>;
  attractions: POI[];
  bases: string[];
  /** Shortest accessible road distance from node to endId (meters), for admissible budget bounds. */
  distToEnd: Map<string, number>;
  committedTotal: number;
  effects: EventEffects;
  /** Visit duration including any reported wait. */
  visitOf: (poi: POI) => number;
  /** Group entry fee, using a reported higher price as estimate; null when unknown. */
  feeOf: (poi: POI) => number | null;
  nightDriving: NightDriving;
  /** Sunset (local minute) at a POI on a trip day, memoized. */
  sunsetAt: (poiId: string, day: number) => number;
  weekdayByDay: number[];
  norm: { interestMax: number; categoryMax: number };
};

export function planTrip(rawInput: TripInput, pack: RegionPack, now: string, options: SearchOptions = {}): PlanResult {
  const parsedInput = TripInputSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    return fail("invalid_input", "Некорректные параметры поездки", parsedInput.error.issues);
  }
  const packCheck = validatePack(pack);
  if (!packCheck.ok) return fail("invalid_input", "Некорректный пакет региона", packCheck.issues);
  if (Number.isNaN(Date.parse(now))) return fail("invalid_input", "Некорректное время now");

  const input = parsedInput.data;
  const { food, lodging } = fixedTripCostsKzt(input);
  return searchFromSeed(input, packCheck.pack, packCheck.pack.events, now, {
    day: 1,
    node: input.startId,
    clock: DAY_START_MINUTE,
    excludedPoiIds: input.avoidPoiIds ?? [],
    requiredPoiIds: input.requiredPoiIds,
    committed: { ...ZERO_COST, food, lodging },
    allowNoAttractions: false,
  }, options);
}

/** Shared search entry for planTrip and replan. Inputs must already be validated. */
export function searchFromSeed(
  input: TripInput,
  pack: RegionPack,
  events: readonly TravelEvent[],
  now: string,
  seed: SearchSeed,
  options: SearchOptions = {},
): PlanResult {
  const ctxOrFailure = buildContext(input, pack, events, now, seed);
  if ("ok" in ctxOrFailure) return ctxOrFailure;
  return search(ctxOrFailure, options);
}

/** Convenience wrapper for the results page: best plans for each profile, deduplicated across profiles. */
export function planAllProfiles(
  input: TripInput,
  pack: RegionPack,
  now: string,
): { profile: Profile; result: PlanResult }[] {
  const seen = new Set<string>();
  return (["economy", "balanced", "adventure"] as const).map((profile) => {
    const result = planTrip({ ...input, profile }, pack, now);
    if (!result.ok) return { profile, result };
    // Each profile shows its best plan that is not equivalent to one an earlier profile already shows.
    const plan = result.plans.find((p) => !seen.has(equivalenceKey(p, pack)));
    if (plan) seen.add(equivalenceKey(plan, pack));
    return { profile, result: { ok: true as const, plans: plan ? [plan] : [] } };
  });
}

/** Two plans are equivalent when they visit the same set of attractions (order and bases ignored). */
export function equivalenceKey(plan: Pick<Plan, "stops">, pack: Pick<RegionPack, "overnightBaseIds">): string {
  return plan.stops
    .map((s) => s.poiId)
    .filter((id) => !pack.overnightBaseIds.includes(id))
    .sort()
    .join(",");
}

// ---------------------------------------------------------------------------------------------

function buildContext(
  input: TripInput,
  pack: RegionPack,
  events: readonly TravelEvent[],
  now: string,
  seed: SearchSeed,
): Context | Failure {
  const poiById = new Map(pack.pois.map((poi) => [poi.id, poi]));
  const effects = deriveEventEffects(events, now);

  for (const nodeId of [seed.node, input.endId]) {
    if (!poiById.has(nodeId)) return fail("invalid_input", `Неизвестная точка старта/финиша: ${nodeId}`);
  }
  if (seed.day < 1 || seed.day > input.days) return fail("invalid_input", `День ${seed.day} вне поездки`);
  const unknownRequired = seed.requiredPoiIds.filter((id) => !poiById.has(id));
  if (unknownRequired.length > 0) {
    return fail("invalid_input", "Неизвестные обязательные точки", { poiIds: unknownRequired });
  }

  const edgeByKey = new Map<string, Edge>();
  for (const edge of [...pack.edges].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!edge.accessible || effects.closedEdgeIds.has(edge.id)) continue;
    // Edges INTO a closed POI are removed; edges out of it stay so a traveler already there can leave.
    if (effects.closedPoiIds.has(edge.to)) continue;
    edgeByKey.set(edgeKey(edge.from, edge.to), edge);
  }

  const distToEnd = shortestDistancesTo(input.endId, pack.pois, edgeByKey);
  if (effects.closedPoiIds.has(input.endId)) return fail("infeasible", `Точка финиша ${input.endId} закрыта (подтверждено)`);
  if (!distToEnd.has(seed.node)) {
    return fail("infeasible", "Нет доступного маршрута до финиша", { from: seed.node, endId: input.endId });
  }

  const bases = [...new Set(pack.overnightBaseIds)]
    .filter((id) => !effects.closedPoiIds.has(id) && distToEnd.has(id))
    .sort();
  if (input.days > 1 && bases.length === 0) return fail("infeasible", "Нет доступных мест для ночёвки");

  const visitOf = (poi: POI) => poi.visitMinutes + (effects.waitByPoi.get(poi.id) ?? 0);
  const feeOf = (poi: POI) => {
    const reported = effects.reportedPriceByPoi.get(poi.id);
    const catalog = poiFeeKzt(poi, input.people);
    if (catalog === null || reported === undefined || poi.feePerPersonKzt === null) return catalog;
    return reported > poi.feePerPersonKzt ? reported * input.people + (poi.fixedFeeKzt ?? 0) : catalog;
  };

  // Shortest possible day spent on a POI: from any place a day can start to any place it can end.
  const dayStarts = [...new Set([seed.node, input.startId, ...bases])];
  const dayEnds = [...new Set([input.endId, ...bases])];
  const minDayMinutes = (poi: POI): number => {
    const node = poi.transfer?.fromPoiId ?? poi.id;
    const legIn = Math.min(...dayStarts.map((s) => ctxEdge(edgeByKey, s, node)?.durationMin ?? Infinity));
    const legOut = Math.min(...dayEnds.map((e) => ctxEdge(edgeByKey, node, e)?.durationMin ?? Infinity));
    return legIn + (poi.transfer?.durationMin ?? 0) + visitOf(poi) + legOut;
  };

  const nonAttraction = new Set([input.startId, input.endId, seed.node, ...pack.overnightBaseIds]);
  const excluded = new Set(seed.excludedPoiIds);
  const exclusionReason = (poi: POI): string | null => {
    if (excluded.has(poi.id)) return "уже посещено, пропущено или исключено";
    if (nonAttraction.has(poi.id)) return "это база, текущая точка или старт/финиш";
    if (effects.closedPoiIds.has(poi.id)) return "закрыто (подтверждено)";
    const viaTransfer = poi.access === "transfer" && poi.transfer !== undefined;
    if (poi.access !== "car" && !viaTransfer) return "нет подтверждённого доступа на автомобиле";
    if (viaTransfer && effects.closedPoiIds.has(poi.transfer?.fromPoiId ?? "")) return "точка трансфера закрыта";
    if (feeOf(poi) === null) return "неизвестна стоимость входа";
    if (!distToEnd.has(poi.transfer?.fromPoiId ?? poi.id)) return "нет доступных дорог";
    const needed = minDayMinutes(poi);
    if (needed > input.dailyMinutes) {
      return Number.isFinite(needed)
        ? `не помещается в один день: нужно минимум ${needed} мин (дорога туда, визит, дорога до ночёвки) при дневном лимите ${input.dailyMinutes} мин`
        : "нет дороги от мест ночёвки";
    }
    return null;
  };

  const attractions = pack.pois.filter((poi) => exclusionReason(poi) === null).sort((a, b) => a.id.localeCompare(b.id));
  const blockedRequired = seed.requiredPoiIds
    .map((id) => ({ id, reason: exclusionReason(poiById.get(id) as POI) }))
    .filter((r): r is { id: string; reason: string } => r.reason !== null);
  if (blockedRequired.length > 0) {
    return fail("infeasible", "Обязательные точки недоступны", { required: blockedRequired });
  }

  const committedTotal = sumParts(seed.committed);
  // A required POI whose cheapest possible round trip (seed → it → end) already breaks the budget is
  // proven infeasible; say so instead of letting the beam give up with search_exhausted.
  const distFromSeed = shortestDistancesFrom(seed.node, pack.pois, edgeByKey);
  const unaffordable = seed.requiredPoiIds.flatMap((id) => {
    const poi = poiById.get(id) as POI;
    const node = poi.transfer?.fromPoiId ?? poi.id;
    const meters = (distFromSeed.get(node) ?? Infinity) + (distToEnd.get(node) ?? Infinity);
    const minimum =
      committedTotal +
      (feeOf(poi) ?? 0) +
      transferCostKzt(poi, input.people) +
      suffixFuelKzt(meters, input, seed.fuelCreditKzt ?? 0);
    return Math.round(minimum) + input.reserveKzt > input.budgetKzt
      ? [{ id, reason: `не хватает бюджета: минимум ${Math.round(minimum)} ₸ + резерв ${input.reserveKzt} ₸ при бюджете ${input.budgetKzt} ₸` }]
      : [];
  });
  if (unaffordable.length > 0) return fail("infeasible", "Обязательные точки не помещаются в бюджет", { required: unaffordable });
  if (Math.round(committedTotal) + input.reserveKzt > input.budgetKzt) {
    return fail("infeasible", "Бюджет не покрывает уже понесённые и обязательные расходы (питание, проживание) и резерв", {
      committed: seed.committed,
      reserveKzt: input.reserveKzt,
      budgetKzt: input.budgetKzt,
    });
  }

  return {
    input,
    seed,
    pack,
    poiById,
    edgeByKey,
    attractions,
    bases,
    distToEnd,
    committedTotal,
    effects,
    visitOf,
    feeOf,
    nightDriving: input.nightDriving ?? DEFAULT_NIGHT_DRIVING,
    sunsetAt: memoSunset(input, poiById),
    weekdayByDay: Array.from({ length: input.days }, (_, i) => weekdayOf(input.startDate, i)),
    norm: {
      interestMax: attractions.reduce((sum, poi) => sum + interestOf(poi, input.interests), 0),
      categoryMax: new Set(attractions.map((poi) => poi.category)).size,
    },
  };
}

function search(ctx: Context, options: SearchOptions): PlanResult {
  const { input, seed } = ctx;
  const beamWidth = options.beamWidth ?? BEAM_WIDTH;
  const maxExpansions = options.maxExpansions ?? MAX_EXPANSIONS;
  const prune = options.pruneDominated ?? true;
  let frontier: SearchState[] = [
    {
      day: seed.day,
      node: seed.node,
      clock: seed.clock,
      stops: [],
      edgeIds: [],
      visited: [],
      distanceM: 0,
      driveMinutes: 0,
      feesKzt: 0,
      transferKzt: 0,
      nightDriveMin: 0,
      warnings: ctx.pack.version.startsWith("demo") ? [`${WARNING.demoData}:${ctx.pack.regionId}`] : [],
      done: false,
    },
  ];
  const complete: SearchState[] = [];
  let expansions = 0;
  /** Expansion cap hit: search stops. */
  let capped = false;
  /** Beam dropped states: a missing plan is not proof of infeasibility. */
  let cut = false;

  while (frontier.length > 0 && !capped) {
    const next: SearchState[] = [];
    for (const state of frontier) {
      for (const child of expand(state, ctx)) {
        expansions += 1;
        if (expansions > maxExpansions) {
          capped = true;
          break;
        }
        (child.done ? complete : next).push(child);
      }
      if (capped) break;
    }
    // One beam per day: "close the day" states must not be crowded out by "visit one more" states
    // of an earlier day, or multi-day plans never reach their last day.
    const byDay = new Map<number, SearchState[]>();
    for (const state of prune ? pruneDominated(next) : next) {
      const group = byDay.get(state.day);
      if (group) group.push(state);
      else byDay.set(state.day, [state]);
    }
    frontier = [];
    for (const day of [...byDay.keys()].sort((a, b) => a - b)) {
      const ranked = (byDay.get(day) as SearchState[]).sort((a, b) => compareStates(a, b, ctx));
      if (ranked.length > beamWidth) cut = true;
      // Loop, not spread: the exhaustive /lab reference can hold more states than the call stack allows.
      for (const state of ranked.slice(0, beamWidth)) frontier.push(state);
    }
  }

  options.onStats?.({ expansions, capped, cut });
  const plans: Plan[] = [];
  const seen = new Set<string>();
  const ranked = complete
    .filter((s) => (seed.allowNoAttractions || s.visited.length > 0) && seed.requiredPoiIds.every((id) => s.visited.includes(id)))
    .map((s) => toPlan(s, ctx))
    .filter((plan) => fitsBudget(plan.cost, input))
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.cost.total - b.cost.total ||
        attractionDaySum(a, ctx) - attractionDaySum(b, ctx) ||
        routeKey(a.stops).localeCompare(routeKey(b.stops)),
    );
  for (const plan of ranked) {
    const key = equivalenceKey(plan, ctx.pack);
    if (seen.has(key)) continue;
    seen.add(key);
    plans.push(plan);
    if (plans.length === MAX_PLANS) break;
  }

  if (plans.length > 0) return { ok: true, plans };
  return capped || cut
    ? fail("search_exhausted", "Поиск остановлен по лимиту, допустимый маршрут не найден. Попробуйте ослабить ограничения.", {
        expansions,
      })
    : fail("infeasible", "Нет маршрута, удовлетворяющего бюджету, времени и обязательным точкам", { expansions });
}

function expand(state: SearchState, ctx: Context): SearchState[] {
  const { input } = ctx;
  const dayLimit = DAY_START_MINUTE + input.dailyMinutes;
  const children: SearchState[] = [];

  // 1a. Visit by transfer (jeep, gondola) from the current node; the car stays and we come back here.
  for (const poi of ctx.attractions) {
    const transfer = poi.transfer;
    if (!transfer || poi.access !== "transfer" || state.visited.includes(poi.id) || transfer.fromPoiId !== state.node) continue;
    const half = Math.round(transfer.durationMin / 2);
    const arrival = state.clock + half;
    const visitMinutes = ctx.visitOf(poi);
    const visitStart = fitOpeningWindow(poi, ctx.weekdayByDay[state.day - 1], arrival, visitMinutes);
    if (visitStart === null) continue;
    const departure = visitStart + visitMinutes;
    const back = departure + (transfer.durationMin - half);
    if (back > dayLimit || !canCloseDay(state.node, back, state.day, ctx)) continue;
    const night = Math.min(transfer.durationMin - half, Math.max(0, back - ctx.sunsetAt(state.node, state.day)));
    if (night > 0 && ctx.nightDriving === "forbid") continue;
    const feesKzt = state.feesKzt + (ctx.feeOf(poi) as number);
    const transferKzt = state.transferKzt + transferCostKzt(poi, input.people);
    if (!withinBudgetBound(state.distanceM, feesKzt + transferKzt, state.node, ctx)) continue;

    const warnings = [...state.warnings, `${WARNING.transferEstimate}:${poi.id}`];
    if (poi.openingWindows === undefined) warnings.push(`${WARNING.openingHoursUnknown}:${poi.id}`);
    if (ctx.effects.cautionPoiIds.has(poi.id)) warnings.push(`${WARNING.unverifiedClosure}:${poi.id}`);
    if (ctx.effects.waitByPoi.has(poi.id)) warnings.push(`${WARNING.waitReported}:${poi.id}`);
    if (night > 0) warnings.push(`${WARNING.nightDriving}:${state.day}`);
    children.push({
      ...state,
      clock: back,
      // Stop times are at the POI itself; the round-trip transfer is outside them.
      stops: [...state.stops, { poiId: poi.id, day: state.day, arrivalMinute: arrival, departureMinute: departure, status: "planned" }],
      visited: [...state.visited, poi.id],
      feesKzt,
      transferKzt,
      nightDriveMin: state.nightDriveMin + night,
      warnings,
    });
  }

  // 1b. Drive to an attraction.
  for (const poi of ctx.attractions) {
    if (poi.access !== "car" || state.visited.includes(poi.id)) continue;
    const edge = ctx.edgeByKey.get(edgeKey(state.node, poi.id));
    if (!edge) continue;
    const arrival = state.clock + edge.durationMin;
    const visitMinutes = ctx.visitOf(poi);
    const visitStart = fitOpeningWindow(poi, ctx.weekdayByDay[state.day - 1], arrival, visitMinutes);
    if (visitStart === null) continue;
    const departure = visitStart + visitMinutes;
    if (departure > dayLimit || !canCloseDay(poi.id, departure, state.day, ctx)) continue;

    const night = nightMinutes(arrival, edge.durationMin, poi.id, state.day, ctx);
    if (night > 0 && ctx.nightDriving === "forbid") continue;
    const feesKzt = state.feesKzt + (ctx.feeOf(poi) as number);
    const distanceM = state.distanceM + edge.distanceM;
    if (!withinBudgetBound(distanceM, feesKzt + state.transferKzt, poi.id, ctx)) continue;

    const warnings = [...state.warnings];
    if (poi.openingWindows === undefined) warnings.push(`${WARNING.openingHoursUnknown}:${poi.id}`);
    if (ctx.effects.cautionPoiIds.has(poi.id)) warnings.push(`${WARNING.unverifiedClosure}:${poi.id}`);
    if (ctx.effects.cautionEdgeIds.has(edge.id)) warnings.push(`${WARNING.unverifiedClosure}:${edge.id}`);
    if (ctx.effects.waitByPoi.has(poi.id)) warnings.push(`${WARNING.waitReported}:${poi.id}`);
    if (ctx.feeOf(poi) !== poiFeeKzt(poi, input.people)) warnings.push(`${WARNING.priceReported}:${poi.id}`);
    if (night > 0) warnings.push(`${WARNING.nightDriving}:${state.day}`);

    children.push({
      ...state,
      node: poi.id,
      clock: departure,
      stops: [...state.stops, { poiId: poi.id, day: state.day, arrivalMinute: arrival, departureMinute: departure, status: "planned" }],
      edgeIds: [...state.edgeIds, edge.id],
      visited: [...state.visited, poi.id],
      distanceM,
      driveMinutes: state.driveMinutes + edge.durationMin,
      feesKzt,
      nightDriveMin: state.nightDriveMin + night,
      warnings,
    });
  }

  // 2. Close the day: overnight base (not last day) or end (last day).
  const targets = state.day < input.days ? ctx.bases : [input.endId];
  for (const target of targets) {
    const edge = target === state.node ? null : ctx.edgeByKey.get(edgeKey(state.node, target));
    if (target !== state.node && !edge) continue;
    const arrival = state.clock + (edge?.durationMin ?? 0);
    if (arrival > dayLimit) continue;
    const night = edge ? nightMinutes(arrival, edge.durationMin, target, state.day, ctx) : 0;
    if (night > 0 && ctx.nightDriving === "forbid") continue;
    const distanceM = state.distanceM + (edge?.distanceM ?? 0);
    if (!withinBudgetBound(distanceM, state.feesKzt + state.transferKzt, target, ctx)) continue;

    const warnings = [...state.warnings];
    if (edge && ctx.effects.cautionEdgeIds.has(edge.id)) warnings.push(`${WARNING.unverifiedClosure}:${edge.id}`);
    if (night > 0) warnings.push(`${WARNING.nightDriving}:${state.day}`);
    const isLastDay = state.day === input.days;
    children.push({
      ...state,
      day: isLastDay ? state.day : state.day + 1,
      node: target,
      clock: isLastDay ? arrival : DAY_START_MINUTE,
      // Overnight stop: departure is next morning, expressed as minutes past this day's midnight.
      stops: isLastDay
        ? state.stops
        : [...state.stops, { poiId: target, day: state.day, arrivalMinute: arrival, departureMinute: 1440 + DAY_START_MINUTE, status: "planned" }],
      edgeIds: edge ? [...state.edgeIds, edge.id] : state.edgeIds,
      distanceM,
      driveMinutes: state.driveMinutes + (edge?.durationMin ?? 0),
      nightDriveMin: state.nightDriveMin + night,
      warnings,
      done: isLastDay,
    });
  }
  return children;
}

function canCloseDay(node: string, clock: number, day: number, ctx: Context): boolean {
  const dayLimit = DAY_START_MINUTE + ctx.input.dailyMinutes;
  const targets = day < ctx.input.days ? ctx.bases : [ctx.input.endId];
  return targets.some((target) => {
    if (target === node) return clock <= dayLimit;
    const edge = ctx.edgeByKey.get(edgeKey(node, target));
    return edge !== undefined && clock + edge.durationMin <= dayLimit;
  });
}

/** Admissible bound: cost so far + cheapest possible fuel home must leave room for the reserve. */
function withinBudgetBound(distanceM: number, spentKzt: number, node: string, ctx: Context): boolean {
  const remaining = ctx.distToEnd.get(node);
  if (remaining === undefined) return false;
  const lowerBound = ctx.committedTotal + spentKzt + suffixFuelKzt(distanceM + remaining, ctx.input, ctx.seed.fuelCreditKzt ?? 0);
  return Math.round(lowerBound) + ctx.input.reserveKzt <= ctx.input.budgetKzt;
}

/** Earliest visit start within a known window, or arrival when hours are unknown; null if closed. */
function fitOpeningWindow(poi: POI, weekday: number, arrival: number, visitMinutes: number): number | null {
  if (poi.openingWindows === undefined) return arrival;
  for (const window of poi.openingWindows.filter((w) => w.weekday === weekday).sort((a, b) => a.start.localeCompare(b.start))) {
    const start = Math.max(arrival, toMinute(window.start));
    if (start + visitMinutes <= toMinute(window.end)) return start;
  }
  return null;
}

/** Keep only states not dominated by another with the same day/node/visited set. */
function pruneDominated(states: SearchState[]): SearchState[] {
  const groups = new Map<string, SearchState[]>();
  for (const state of states) {
    const key = `${state.done}|${state.day}|${state.node}|${[...state.visited].sort().join(",")}`;
    const group = groups.get(key) ?? [];
    groups.set(key, [...group, state]);
  }
  const kept: SearchState[] = [];
  for (const group of groups.values()) {
    for (const state of group) {
      const dominated = group.some(
        (other) =>
          other !== state &&
          other.clock <= state.clock &&
          other.distanceM <= state.distanceM &&
          other.feesKzt <= state.feesKzt &&
          other.transferKzt <= state.transferKzt &&
          other.nightDriveMin <= state.nightDriveMin &&
          (other.clock < state.clock ||
            other.distanceM < state.distanceM ||
            other.feesKzt < state.feesKzt ||
            visitDaySum(other) < visitDaySum(state) ||
            (visitDaySum(other) === visitDaySum(state) && stateKey(other) < stateKey(state))),
      );
      if (!dominated) kept.push(state);
    }
  }
  return kept;
}

/** Sum of the days attractions are visited on; lower = experiences earlier, later days left as buffer. */
function visitDaySum(state: SearchState): number {
  return state.stops.filter((s) => state.visited.includes(s.poiId)).reduce((sum, s) => sum + s.day, 0);
}

function compareStates(a: SearchState, b: SearchState, ctx: Context): number {
  const requiredBonus = (s: SearchState) => ctx.seed.requiredPoiIds.filter((id) => s.visited.includes(id)).length;
  return (
    requiredBonus(b) - requiredBonus(a) ||
    scoreState(b, ctx) - scoreState(a, ctx) ||
    a.distanceM - b.distanceM ||
    stateKey(a).localeCompare(stateKey(b))
  );
}

function scoreState(state: SearchState, ctx: Context): number {
  const { input, norm, effects } = ctx;
  const w = PROFILE_WEIGHTS[input.profile];
  const visited = state.visited.map((id) => ctx.poiById.get(id) as POI);
  const n = Math.max(visited.length, 1);

  const interest = norm.interestMax > 0 ? visited.reduce((s, p) => s + interestOf(p, input.interests), 0) / norm.interestMax : 0;
  const diversity = norm.categoryMax > 0 ? new Set(visited.map((p) => p.category)).size / norm.categoryMax : 0;
  const comfort =
    visited.length === 0
      ? 0
      : visited.reduce((s, p) => s + [p.infrastructure.parking, p.infrastructure.toilet, p.infrastructure.food].filter((v) => v === true).length / 3, 0) / n;
  const fuel = suffixFuelKzt(state.distanceM, input, ctx.seed.fuelCreditKzt ?? 0);
  const cost = clamp01((ctx.committedTotal + state.feesKzt + state.transferKzt + fuel) / input.budgetKzt);
  const drive = clamp01(state.driveMinutes / (input.dailyMinutes * input.days));
  const crowd = visited.reduce((s, p) => s + (effects.crowdByPoi.get(p.id) ?? 0), 0) / n;
  const uncertainty =
    visited.filter((p) => p.openingWindows === undefined || effects.cautionPoiIds.has(p.id)).length / n;

  return (
    w.interest * interest +
    w.diversity * diversity +
    w.comfort * comfort -
    w.cost * cost -
    w.drive * drive -
    w.crowd * crowd -
    w.uncertainty * uncertainty -
    IDLE_DAY_PENALTY * idleDays(state, ctx) -
    (ctx.nightDriving === "avoid" ? (NIGHT_DRIVING_PENALTY_PER_HOUR * state.nightDriveMin) / 60 : 0)
  );
}

/** Minutes of a leg (arriving at `arrival`, lasting `duration`) that fall after sunset at its destination. */
function nightMinutes(arrival: number, duration: number, destination: string, day: number, ctx: Context): number {
  return Math.min(duration, Math.max(0, arrival - ctx.sunsetAt(destination, day)));
}

function memoSunset(input: TripInput, poiById: Map<string, POI>): (poiId: string, day: number) => number {
  const cache = new Map<string, number>();
  return (poiId, day) => {
    const key = `${poiId}|${day}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const poi = poiById.get(poiId);
    const sunset = poi ? sunTimes(tripDate(input.startDate, day), poi.coordinates).sunsetMin : 24 * 60;
    cache.set(key, sunset);
    return sunset;
  };
}

/** Days of this search (from the seed day) that are closed and contain no attraction. */
function idleDays(state: SearchState, ctx: Context): number {
  const lastClosed = state.done ? state.day : state.day - 1;
  let idle = 0;
  for (let day = ctx.seed.day; day <= lastClosed; day += 1) {
    if (!state.stops.some((s) => s.day === day && state.visited.includes(s.poiId))) idle += 1;
  }
  return idle;
}

function toPlan(state: SearchState, ctx: Context): Plan {
  const cost = composeBreakdown(
    ctx.seed.committed,
    { distanceM: state.distanceM, feesKzt: state.feesKzt, transferKzt: state.transferKzt, fuelCreditKzt: ctx.seed.fuelCreditKzt },
    ctx.input,
  );
  const key = routeKey(state.stops);
  return {
    id: `plan-${ctx.input.profile}-${hash(key)}`,
    revision: 0,
    stops: state.stops,
    edgeIds: state.edgeIds,
    cost,
    driveMinutes: state.driveMinutes,
    distanceM: state.distanceM,
    score: Math.round(scoreState(state, ctx) * 1e6) / 1e6,
    warnings: [...new Set(state.warnings)].sort(),
    packVersion: ctx.pack.version,
  };
}

// ---- small helpers -----------------------------------------------------------------------------

function shortestDistancesTo(target: string, pois: POI[], edges: Map<string, Edge>): Map<string, number> {
  // Dijkstra on the reversed graph; tiny pilot graph, so a linear scan for the minimum is fine.
  const dist = new Map<string, number>([[target, 0]]);
  const done = new Set<string>();
  const incoming = new Map<string, Edge[]>();
  for (const edge of edges.values()) incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge]);
  while (done.size < pois.length) {
    let current: string | null = null;
    for (const [node, d] of dist) {
      if (!done.has(node) && (current === null || d < (dist.get(current) as number))) current = node;
    }
    if (current === null) break;
    done.add(current);
    for (const edge of incoming.get(current) ?? []) {
      const candidate = (dist.get(current) as number) + edge.distanceM;
      if (candidate < (dist.get(edge.from) ?? Infinity)) dist.set(edge.from, candidate);
    }
  }
  return dist;
}

function shortestDistancesFrom(source: string, pois: POI[], edges: Map<string, Edge>): Map<string, number> {
  const dist = new Map<string, number>([[source, 0]]);
  const done = new Set<string>();
  const outgoing = new Map<string, Edge[]>();
  for (const edge of edges.values()) outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
  while (done.size < pois.length) {
    let current: string | null = null;
    for (const [node, d] of dist) {
      if (!done.has(node) && (current === null || d < (dist.get(current) as number))) current = node;
    }
    if (current === null) break;
    done.add(current);
    for (const edge of outgoing.get(current) ?? []) {
      const candidate = (dist.get(current) as number) + edge.distanceM;
      if (candidate < (dist.get(edge.to) ?? Infinity)) dist.set(edge.to, candidate);
    }
  }
  return dist;
}

function interestOf(poi: POI, interests: string[]): number {
  if (interests.length === 0) return 0;
  return poi.tags.filter((tag) => interests.includes(tag)).length / interests.length;
}

function weekdayOf(startDate: string, offsetDays: number): number {
  const [y, m, d] = startDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + offsetDays)).getUTCDay();
}

function toMinute(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function ctxEdge(edges: Map<string, Edge>, from: string, to: string): Pick<Edge, "durationMin"> | undefined {
  return from === to ? { durationMin: 0 } : edges.get(edgeKey(from, to));
}

function edgeKey(from: string, to: string): string {
  return `${from}__${to}`;
}

/** Tie-break: among equal plans prefer seeing attractions earlier, leaving later days as buffer. */
function attractionDaySum(plan: Plan, ctx: Context): number {
  return plan.stops.filter((s) => !ctx.pack.overnightBaseIds.includes(s.poiId)).reduce((sum, s) => sum + s.day, 0);
}

export function routeKey(stops: readonly Stop[]): string {
  return stops.map((s) => `${s.day}:${s.poiId}`).join(">");
}

function stateKey(state: SearchState): string {
  return `${routeKey(state.stops)}|${state.edgeIds.join(",")}`;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, "0");
}

function fail(code: Failure["code"], message: string, details?: unknown): Failure {
  return details === undefined ? { ok: false, code, message } : { ok: false, code, message, details };
}
