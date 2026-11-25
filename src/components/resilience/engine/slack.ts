/**
 * TEMPORARY: contract of PLAN §3, written by A until B moves it to `src/domain/slack.ts` (N8).
 *
 * The latest departure from every place: a backward pass over the day. A departure is late when, even
 * leaving at once, the traveler misses one of three limits:
 * - daylight: every drive of the day ends before sunset (computed; not a ban on driving at night);
 * - daily_limit: the day ends within the traveler's own `dailyMinutes`, as in the planner;
 * - opening_hours: every place ahead can still be visited within its known hours.
 * Unknown hours and unknown roads limit nothing and are never guessed. Pure and deterministic.
 */
import type { Plan, RegionPack, TripInput } from "@/domain/types";
import { MINUTES_PER_DAY } from "@/components/trip/trip-progress";
import { planDayChains, type ChainNode, type DayChain } from "./day-chain";

export type SlackLimit = "daylight" | "daily_limit" | "opening_hours";
export type StopSlack = {
  poiId: string;
  day: number;
  /** Same scale as `Stop.departureMinute`: an overnight stay counts past its own midnight. */
  latestDepartureMin: number;
  /** Latest minus planned departure. Negative: the plan itself already misses the limit. */
  slackMin: number;
  limitedBy: SlackLimit;
};

/**
 * One entry per stop of the plan that still has a drive after it that day (for a night: the next
 * morning), in plan order. Skipped stops, a stop the trip ends at and stops with an unknown road
 * ahead have no entry. The start of the trip is not a stop.
 */
export function computeSlack(plan: Plan, input: TripInput, pack: RegionPack): StopSlack[] {
  return planDayChains(plan, input, pack).flatMap((chain) =>
    chain.nodes.flatMap((node, i): StopSlack[] => {
      const limit = latestDeparture(chain, i);
      if (node.stopIndex === null || limit === null) return [];
      const stop = plan.stops[node.stopIndex];
      const latestDepartureMin = limit.latestMin + (stop.day < chain.day ? MINUTES_PER_DAY : 0);
      return [
        {
          poiId: stop.poiId,
          day: stop.day,
          latestDepartureMin,
          slackMin: latestDepartureMin - stop.departureMinute,
          limitedBy: limit.kind,
        },
      ];
    }),
  );
}

export type DepartureLimit = {
  kind: SlackLimit;
  latestMin: number;
  /** What sets the limit: sunset, end of the daily limit or closing time, and the place it applies to. */
  limitMin: number;
  limitPoiId: string;
};

export const ALL_LIMITS: readonly SlackLimit[] = ["daylight", "daily_limit", "opening_hours"];

/**
 * The binding limit for leaving `fromNode`, counting only `kinds`. Null when there is nothing left to
 * drive, a road ahead is unknown, or none of the kinds applies. Equal limits: the first kind wins.
 */
export function latestDeparture(chain: DayChain, fromNode: number, kinds: readonly SlackLimit[] = ALL_LIMITS): DepartureLimit | null {
  const legs = chain.legs.slice(fromNode);
  if (!legs.some((leg) => leg.drive) || legs.some((leg) => leg.durationMin === null)) return null;

  let bound: DepartureLimit | null = null;
  for (let i = chain.legs.length - 1; i >= fromNode; i -= 1) {
    const leg = chain.legs[i];
    const target = chain.nodes[i + 1];
    const isLast = i === chain.legs.length - 1;

    const arrivals: DepartureLimit[] = [];
    if (kinds.includes("daylight") && leg.drive && leg.sun) {
      arrivals.push({ kind: "daylight", latestMin: leg.sun.sunsetMin, limitMin: leg.sun.sunsetMin, limitPoiId: target.poiId });
    }
    if (kinds.includes("daily_limit") && isLast) {
      const end = chain.limitMinute;
      arrivals.push({ kind: "daily_limit", latestMin: end, limitMin: end, limitPoiId: target.poiId });
    }
    const visit = latestArrivalForVisit(target, bound, kinds.includes("opening_hours"));
    if (visit) arrivals.push(visit);

    bound = arrivals.reduce<DepartureLimit | null>((min, next) => (min === null || next.latestMin < min.latestMin ? next : min), null);
    if (bound) bound = { ...bound, latestMin: bound.latestMin - (leg.durationMin as number) };
  }
  return bound;
}

/** Latest arrival at a place so that its visit fits its hours and ends by `departBy`. */
function latestArrivalForVisit(node: ChainNode, departBy: DepartureLimit | null, useHours: boolean): DepartureLimit | null {
  const byDeparture = departBy ? { ...departBy, latestMin: departBy.latestMin - node.visitMinutes } : null;
  if (!useHours || node.windows === null) return byDeparture;

  let best: DepartureLimit | null = null;
  for (const window of node.windows) {
    const closing: DepartureLimit = {
      kind: "opening_hours",
      latestMin: window.endMin - node.visitMinutes,
      limitMin: window.endMin,
      limitPoiId: node.poiId,
    };
    const start = byDeparture && byDeparture.latestMin <= closing.latestMin ? byDeparture : closing;
    if (start.latestMin >= window.startMin && (best === null || start.latestMin > best.latestMin)) best = start;
  }
  if (best) return best;
  // No window works any more: closed that day, or it opens too late. No departure of the day can meet it.
  const never: DepartureLimit = { kind: "opening_hours", latestMin: 0, limitMin: node.windows[0]?.startMin ?? 0, limitPoiId: node.poiId };
  return byDeparture && byDeparture.latestMin < never.latestMin ? byDeparture : never;
}

// ---- Forward pass ----------------------------------------------------------------------------------

export type ProjectedLeg = {
  from: string;
  to: string;
  departureMin: number;
  arrivalMin: number;
  sunsetMin: number | null;
  /** Minutes of the arrival past sunset; 0 when it ends in daylight or sunset is unknown. */
  afterSunsetMin: number;
};

/** The drives of the day when the traveler leaves `fromNode` at `departureMin`. Stops at an unknown road. */
export function projectLegs(chain: DayChain, fromNode: number, departureMin: number): ProjectedLeg[] {
  const result: ProjectedLeg[] = [];
  let clock = departureMin;
  for (let i = fromNode; i < chain.legs.length; i += 1) {
    const leg = chain.legs[i];
    if (leg.durationMin === null) break;
    const arrivalMin = clock + leg.durationMin;
    if (leg.drive) {
      const sunsetMin = leg.sun?.sunsetMin ?? null;
      result.push({
        from: leg.from,
        to: leg.to,
        departureMin: clock,
        arrivalMin,
        sunsetMin,
        afterSunsetMin: sunsetMin === null ? 0 : Math.max(0, arrivalMin - sunsetMin),
      });
    }
    clock = departureAfterVisit(chain.nodes[i + 1], arrivalMin);
  }
  return result;
}

/** Waits for the opening when the traveler is early; a visit that no longer fits starts on arrival. */
export function departureAfterVisit(node: ChainNode, arrivalMin: number): number {
  const window = node.windows?.find((w) => Math.max(arrivalMin, w.startMin) + node.visitMinutes <= w.endMin);
  return Math.max(arrivalMin, window?.startMin ?? arrivalMin) + node.visitMinutes;
}
