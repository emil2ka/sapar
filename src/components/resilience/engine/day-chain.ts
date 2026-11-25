/**
 * TEMPORARY, with `slack.ts` and `resilience.ts`: moves to `src/domain` with N8 (B).
 *
 * One day of driving as a chain of places and roads, the shape both passes of the slack calculation need.
 * Roads and times come from the pack and the plan; a missing road stays unknown and is never guessed.
 */
import { DAY_START_MINUTE } from "@/domain/optimizer";
import type { Plan, POI, RegionPack, Trip, TripInput } from "@/domain/types";
import { buildTimeline, stopStates, type TimelineDay, type TimelineStop } from "@/components/trip/trip-progress";
import { addDays, sunTimes, weekdayOf, type SunTimes } from "./daylight";

export type ChainWindow = { startMin: number; endMin: number };
export type ChainNode = {
  poiId: string;
  /** Index in `plan.stops`; null for the start and the finish of the trip and for a position off the plan. */
  stopIndex: number | null;
  /** 0 at the first node and at the end of the day. */
  visitMinutes: number;
  /** Opening windows of that weekday; null when the hours are unknown, so they cannot limit anything. */
  windows: ChainWindow[] | null;
};
export type ChainLeg = {
  from: string;
  to: string;
  /** null = the pack has no usable road, so the time is unknown; 0 and `drive: false` = no drive at all. */
  durationMin: number | null;
  drive: boolean;
  /**
   * The car is somewhere between the two places, so the leg takes the later sunrise and the earlier
   * sunset of its ends. null when the pack has no coordinates for either.
   */
  sun: SunTimes | null;
};
export type DayChain = {
  day: number;
  date: string;
  /** End of the traveler's own daily limit, minutes since local midnight. */
  limitMinute: number;
  nodes: ChainNode[];
  /** legs[i] goes from nodes[i] to nodes[i + 1]. */
  legs: ChainLeg[];
};

/** Every day of the plan from its morning. Skipped stops are left out. */
export function planDayChains(plan: Plan, input: TripInput, pack: RegionPack): DayChain[] {
  const build = chainBuilder(input, pack);
  let nightIndex: number | null = null;
  return buildTimeline(plan, input, pack).map((day) => {
    const chain = build(day.day, { poiId: day.startPoiId, stopIndex: nightIndex }, day.stops, day.finish);
    nightIndex = day.stops.findLast((item) => item.overnight)?.index ?? null;
    return chain;
  });
}

export type RemainingDay = {
  chain: DayChain;
  /** When the plan leaves the first node: the planned departure, or the morning start of the day. */
  plannedDepartureMin: number | null;
  /** True when the next drive is tomorrow's: the traveler is where today ends. */
  tomorrow: boolean;
  /** The day after `chain`, when it has a drive. */
  following: DayChain | null;
};

/**
 * What is still to be driven, from where the traveler is. Null when nothing is left to drive.
 * An attraction the traveler stands at is the first node; places without a mark behind them are not.
 */
export function remainingDay(trip: Trip, pack: RegionPack): RemainingDay | null {
  const { input } = trip;
  const build = chainBuilder(input, pack);
  const states = stopStates(trip, pack);
  const days = buildTimeline(trip.activePlan, input, pack);
  const today = days.find((day) => day.day === trip.currentDay);
  if (!today) return null;

  const hereIndex = states.indexOf("here");
  const here = hereIndex === -1 ? null : trip.activePlan.stops[hereIndex];
  const ahead = (day: TimelineDay) => day.stops.filter((item) => states[item.index] === "next" || states[item.index] === "ahead");

  const later = (day: number, stopIndex: number | null): DayChain | null => {
    const found = days.find((candidate) => candidate.day === day);
    const chain = found ? build(found.day, { poiId: found.startPoiId, stopIndex }, ahead(found), found.finish) : null;
    return chain && hasDrive(chain) ? chain : null;
  };
  const tonight = (day: TimelineDay) => day.stops.findLast((item) => item.overnight)?.index ?? null;

  const chain = build(today.day, { poiId: trip.currentPoiId, stopIndex: here ? hereIndex : null }, ahead(today), today.finish);
  if (hasDrive(chain)) {
    const atDayStart = !today.stops.some((item) => states[item.index] === "visited" || states[item.index] === "here");
    return {
      chain,
      plannedDepartureMin: here ? here.departureMinute : atDayStart ? DAY_START_MINUTE : null,
      tomorrow: false,
      following: later(trip.currentDay + 1, tonight(today)),
    };
  }
  const next = later(trip.currentDay + 1, tonight(today));
  if (!next) return null;
  const nextDay = days.find((candidate) => candidate.day === next.day);
  return {
    chain: next,
    plannedDepartureMin: DAY_START_MINUTE,
    tomorrow: true,
    following: later(next.day + 1, nextDay ? tonight(nextDay) : null),
  };
}

export function hasDrive(chain: DayChain, fromNode = 0): boolean {
  return chain.legs.slice(fromNode).some((leg) => leg.drive);
}

// ------------------------------------------------------------------------------------------------

type DayFinish = TimelineDay["finish"];

function chainBuilder(input: TripInput, pack: RegionPack) {
  const poiById = new Map(pack.pois.map((poi) => [poi.id, poi]));
  const edgeById = new Map(pack.edges.map((edge) => [edge.id, edge]));

  return (day: number, start: Pick<ChainNode, "poiId" | "stopIndex">, stops: readonly TimelineStop[], finish: DayFinish): DayChain => {
    const date = addDays(input.startDate, day - 1);
    const weekday = weekdayOf(date);
    const nodes: ChainNode[] = [{ ...start, visitMinutes: 0, windows: null }];
    for (const { stop, index, overnight } of stops) {
      if (stop.status === "skipped") continue;
      const poi = poiById.get(stop.poiId);
      nodes.push({
        poiId: stop.poiId,
        stopIndex: index,
        visitMinutes: overnight ? 0 : (poi?.visitMinutes ?? stop.departureMinute - stop.arrivalMinute),
        windows: overnight ? null : windowsOn(poi, weekday),
      });
    }
    if (finish) nodes.push({ poiId: finish.poiId, stopIndex: null, visitMinutes: 0, windows: null });

    const legs = nodes.slice(1).map(({ poiId: to }, i): ChainLeg => {
      const from = nodes[i].poiId;
      if (from === to) return { from, to, durationMin: 0, drive: false, sun: null };
      const edge = edgeById.get(`${from}__${to}`);
      return {
        from,
        to,
        durationMin: edge?.accessible ? edge.durationMin : null,
        drive: true,
        sun: sunBetween(date, poiById.get(from), poiById.get(to)),
      };
    });
    return { day, date, limitMinute: DAY_START_MINUTE + input.dailyMinutes, nodes, legs };
  };
}

function sunBetween(date: string, ...ends: (POI | undefined)[]): SunTimes | null {
  const times = ends.flatMap((poi) => (poi ? [sunTimes(date, poi.coordinates)] : []));
  if (times.length === 0) return null;
  return { sunriseMin: Math.max(...times.map((t) => t.sunriseMin)), sunsetMin: Math.min(...times.map((t) => t.sunsetMin)) };
}

function windowsOn(poi: POI | undefined, weekday: number): ChainWindow[] | null {
  if (poi?.openingWindows === undefined) return null;
  return poi.openingWindows
    .filter((window) => window.weekday === weekday)
    .map((window) => ({ startMin: toMinute(window.start), endMin: toMinute(window.end) }))
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
}

function toMinute(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

