/**
 * "Leave by": what the traveler is told about the current and the next departure. Pure; the numbers come
 * from the engine, this file decides only which limit still can be met and what "now" is.
 */
import { DAY_START_MINUTE } from "@/domain/optimizer";
import type { Plan, RegionPack, Trip, TripInput } from "@/domain/types";
import { stopStates } from "@/components/trip/trip-progress";
import { planDayChains, remainingDay, type DayChain } from "./engine/day-chain";
import { addDays, almatyClock } from "./engine/daylight";
import {
  ALL_LIMITS,
  departureAfterVisit,
  latestDeparture,
  projectLegs,
  type DepartureLimit,
  type ProjectedLeg,
  type SlackLimit,
} from "./engine/slack";

/** Product choice, not a measured value: with less than this in hand the screen says time is short. */
export const SHORT_RESERVE_MIN = 30;

export type DepartureState = "ok" | "short" | "late";

/** A limit that is missed even when leaving as expected, and by how many minutes at the place it applies to. */
export type MissedLimit = DepartureLimit & { byMin: number; arrivalMin: number };

export type Departure = {
  poiId: string;
  tomorrow: boolean;
  /** When the traveler is expected to leave: now, or the planned departure if it is still ahead. */
  expectedMin: number;
  /** The nearest limit that can still be met; null when every limit is missed. */
  leaveBy: DepartureLimit | null;
  /** Minutes between the expected and the latest departure; null together with `leaveBy`. */
  reserveMin: number | null;
  missed: MissedLimit[];
  state: DepartureState;
};

export type ReferenceTime = {
  minute: number;
  /** `clock`: the phone's clock, because today is the current day of the trip. `trip`: the time set in "Now". */
  source: "clock" | "trip";
  /** Trip day by the phone's calendar when it is another day of this trip. */
  calendarDay: number | null;
};

export type DepartureView =
  | { kind: "finished" }
  | { kind: "nothing_to_drive" }
  | { kind: "unknown_road"; from: string; to: string }
  | {
      kind: "ready";
      day: number;
      reference: ReferenceTime;
      /** The current departure covers everything left that day, so it alone decides the state. */
      state: DepartureState;
      /** The most important missed limit, if any. */
      headline: SlackLimit | null;
      current: Departure;
      next: Departure | null;
      /** Last drive of the day when leaving as expected. */
      lastLeg: ProjectedLeg;
      /** Planned drives of later days that end after sunset. */
      laterDark: PlannedDarkLeg[];
    };

export function departureView(trip: Trip, pack: RegionPack, nowIso: string): DepartureView {
  const rest = remainingDay(trip, pack);
  if (!rest) return { kind: isFinished(trip, pack) ? "finished" : "nothing_to_drive" };

  const { chain, tomorrow, following } = rest;
  const unknown = chain.legs.find((leg) => leg.durationMin === null);
  if (unknown) return { kind: "unknown_road", from: unknown.from, to: unknown.to };

  const reference = referenceTime(trip, nowIso);
  // Tomorrow's departure does not depend on what time it is today.
  const expected = Math.max(tomorrow ? 0 : reference.minute, rest.plannedDepartureMin ?? 0);
  // Empty hops (a night in the same town) are skipped: the first node with a drive right after it leaves first.
  const first = chain.legs.findIndex((leg) => leg.drive);
  const current = assess(chain, first, expected, tomorrow);
  const legs = projectLegs(chain, first, expected);

  return {
    kind: "ready",
    day: chain.day,
    reference,
    state: current.state,
    headline: worst(current.missed),
    current,
    next: nextDeparture(chain, following, first, expected, tomorrow),
    lastLeg: legs[legs.length - 1],
    laterDark: plannedDarkLegs(trip.activePlan, trip.input, pack, upcoming(trip, pack)).filter((leg) => leg.day > chain.day),
  };
}

/** At the end of the trip on its last day with nothing ahead. */
export function isFinished(trip: Trip, pack: RegionPack): boolean {
  const open = stopStates(trip, pack).some((state) => state === "here" || state === "next" || state === "ahead");
  return !open && trip.currentDay === trip.input.days && trip.currentPoiId === trip.input.endId;
}

export function referenceTime(trip: Trip, nowIso: string): ReferenceTime {
  const clock = almatyClock(nowIso);
  if (clock.date === addDays(trip.input.startDate, trip.currentDay - 1)) {
    return { minute: clock.minute, source: "clock", calendarDay: null };
  }
  const calendarDay = Array.from({ length: trip.input.days }, (_, i) => i + 1).find((day) => addDays(trip.input.startDate, day - 1) === clock.date);
  return { minute: trip.currentMinute, source: "trip", calendarDay: calendarDay ?? null };
}

// ---- One departure ----------------------------------------------------------------------------------

/** Drops missed limits one by one, so the traveler still learns the nearest limit that can be met. */
export function assess(chain: DayChain, node: number, expectedMin: number, tomorrow: boolean): Departure {
  let kinds: SlackLimit[] = [...ALL_LIMITS];
  const missed: MissedLimit[] = [];
  let leaveBy = latestDeparture(chain, node, kinds);
  while (leaveBy !== null && leaveBy.latestMin < expectedMin) {
    const { kind } = leaveBy;
    missed.push(missedBy(chain, node, expectedMin, leaveBy));
    kinds = kinds.filter((other) => other !== kind);
    leaveBy = latestDeparture(chain, node, kinds);
  }
  const reserveMin = leaveBy ? leaveBy.latestMin - expectedMin : null;
  return {
    poiId: chain.nodes[node].poiId,
    tomorrow,
    expectedMin,
    leaveBy,
    reserveMin,
    missed,
    state: missed.length > 0 || reserveMin === null ? "late" : reserveMin < SHORT_RESERVE_MIN ? "short" : "ok",
  };
}

function missedBy(chain: DayChain, node: number, expectedMin: number, limit: DepartureLimit): MissedLimit {
  const legs = projectLegs(chain, node, expectedMin);
  const last = legs[legs.length - 1];
  if (limit.kind === "daylight") {
    // The last drive in the dark is the one that matters: it ends the day.
    const dark = legs.findLast((leg) => leg.afterSunsetMin > 0) ?? last;
    return { ...limit, limitMin: dark.sunsetMin ?? limit.limitMin, limitPoiId: dark.to, byMin: dark.afterSunsetMin, arrivalMin: dark.arrivalMin };
  }
  if (limit.kind === "daily_limit") return { ...limit, byMin: Math.max(0, last.arrivalMin - limit.limitMin), arrivalMin: last.arrivalMin };
  const there = legs.find((leg) => leg.to === limit.limitPoiId) ?? last;
  return { ...limit, byMin: Math.max(0, expectedMin - limit.latestMin), arrivalMin: there.arrivalMin };
}

function nextDeparture(chain: DayChain, following: DayChain | null, first: number, expectedMin: number, tomorrow: boolean): Departure | null {
  let clock = expectedMin;
  for (let i = first; i < chain.legs.length; i += 1) {
    clock = departureAfterVisit(chain.nodes[i + 1], clock + (chain.legs[i].durationMin as number));
    if (chain.legs[i + 1]?.drive) return assess(chain, i + 1, clock, tomorrow);
  }
  // The day ends at the next place. Its own departure is the next morning; "the day after tomorrow" is too far.
  if (tomorrow || !following || following.legs.some((leg) => leg.durationMin === null)) return null;
  const morning = following.legs.findIndex((leg) => leg.drive);
  return assess(following, morning, DAY_START_MINUTE, true);
}

function worst(missed: readonly MissedLimit[]): SlackLimit | null {
  return (["daily_limit", "opening_hours", "daylight"] as const).find((kind) => missed.some((limit) => limit.kind === kind)) ?? null;
}

// ---- Planned drives after sunset ----------------------------------------------------------------------

export type PlannedDarkLeg = ProjectedLeg & { day: number; stopIndex: number | null };

/** Drives of the plan, by its own times, that end after sunset. `stops` limits them to these stop indexes. */
export function plannedDarkLegs(plan: Plan, input: TripInput, pack: RegionPack, stops?: ReadonlySet<number>): PlannedDarkLeg[] {
  return planDayChains(plan, input, pack).flatMap((chain) => {
    const legs: PlannedDarkLeg[] = [];
    chain.legs.forEach((leg, i) => {
      const target = chain.nodes[i + 1];
      const before = chain.nodes[i].stopIndex;
      if (!leg.drive || leg.durationMin === null || leg.sun === null) return;
      if (stops && target.stopIndex !== null && !stops.has(target.stopIndex)) return;
      const arrivalMin =
        target.stopIndex !== null ? plan.stops[target.stopIndex].arrivalMinute : departureOf(plan, before, chain.day) + leg.durationMin;
      const afterSunsetMin = arrivalMin - leg.sun.sunsetMin;
      if (afterSunsetMin <= 0) return;
      legs.push({
        day: chain.day,
        stopIndex: target.stopIndex,
        from: leg.from,
        to: leg.to,
        departureMin: arrivalMin - leg.durationMin,
        arrivalMin,
        sunsetMin: leg.sun.sunsetMin,
        afterSunsetMin,
      });
    });
    return legs;
  });
}

function departureOf(plan: Plan, stopIndex: number | null, day: number): number {
  const stop = stopIndex === null ? undefined : plan.stops[stopIndex];
  return stop && stop.day === day ? stop.departureMinute : DAY_START_MINUTE;
}

/** Stops the traveler still drives to. */
export function upcoming(trip: Trip, pack: RegionPack): ReadonlySet<number> {
  const states = stopStates(trip, pack);
  return new Set(states.flatMap((state, i) => (state === "next" || state === "ahead" ? [i] : [])));
}
