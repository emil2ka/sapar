/**
 * Every change of a trip, as pure functions over the domain types. Nothing is mutated; each result
 * is validated with TripSchema. `now` is ISO UTC and is passed in.
 *
 * Marking follows what `replan` expects: a visited place is in `visitedPoiIds` and its stop has status
 * "visited"; a skipped place is in neither list. Only the stop the traveler is at, the next one and the
 * ones left behind without a mark can be marked: `replan` treats everything before a marked stop as past.
 */
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/domain/replan";
import { DAY_START_MINUTE } from "@/domain/optimizer";
import { TripSchema } from "@/domain/schemas";
import type { Expense, RegionPack, Stop, Trip } from "@/domain/types";
import { isOvernight, MINUTES_PER_DAY, positionPoiIds, stopStates, type StopState } from "./trip-progress";

export type TripActionError =
  | "unknown_stop"
  | "not_markable"
  | "not_undoable"
  | "unknown_place"
  | "invalid_time"
  | "invalid_expense"
  | "unknown_expense"
  | "invalid_trip";

export type TripActionResult = { ok: true; trip: Trip } | { ok: false; code: TripActionError };
export type TripAction = (trip: Trip) => TripActionResult;

export const MAX_EXPENSE_KZT = 100_000_000;

// ---- Stops -------------------------------------------------------------------------------------

const MARKABLE: readonly StopState[] = ["here", "next", "unmarked"];

export function canMark(state: StopState): boolean {
  return MARKABLE.includes(state);
}

/** A visited place, or a night spent: an overnight stay moves the trip to the next morning. */
export function markVisited(trip: Trip, index: number, pack: RegionPack, now: string): TripActionResult {
  const stop = trip.activePlan.stops[index];
  if (!stop) return fail("unknown_stop");
  const state = stopStates(trip, pack)[index];
  if (!canMark(state)) return fail("not_markable");

  const overnight = isOvernight(stop, pack);
  const next: Trip = {
    ...withStatus(trip, index, "visited"),
    visitedPoiIds: overnight || trip.visitedPoiIds.includes(stop.poiId) ? trip.visitedPoiIds : [...trip.visitedPoiIds, stop.poiId],
    updatedAt: now,
  };
  // A place left behind only gets its mark; the traveler is already somewhere else.
  return checked(state === "unmarked" ? next : { ...next, ...positionAfter(stop, overnight, trip) });
}

export function markSkipped(trip: Trip, index: number, pack: RegionPack, now: string): TripActionResult {
  const stop = trip.activePlan.stops[index];
  if (!stop) return fail("unknown_stop");
  if (isOvernight(stop, pack) || !canMark(stopStates(trip, pack)[index])) return fail("not_markable");
  return checked({
    ...withStatus(trip, index, "skipped"),
    visitedPoiIds: trip.visitedPoiIds.filter((id) => id !== stop.poiId),
    updatedAt: now,
  });
}

export function canUndo(trip: Trip, index: number, pack: RegionPack): boolean {
  const stop = trip.activePlan.stops[index];
  if (!stop || stop.status === "planned") return false;
  // Taking a night back changes the day, so only the latest mark can do that.
  if (isOvernight(stop, pack)) return index === lastMarkedIndex(trip) && trip.currentDay === stop.day + 1;
  return true;
}

/** Back to "planned". The position returns to the previous mark only if this mark had set it. */
export function undoMark(trip: Trip, index: number, pack: RegionPack, now: string): TripActionResult {
  const stop = trip.activePlan.stops[index];
  if (!stop) return fail("unknown_stop");
  if (!canUndo(trip, index, pack)) return fail("not_undoable");

  const overnight = isOvernight(stop, pack);
  const setPosition =
    stop.status === "visited" &&
    index === lastMarkedIndex(trip) &&
    trip.currentPoiId === stop.poiId &&
    trip.currentDay === (overnight ? stop.day + 1 : stop.day);
  return checked({
    ...withStatus(trip, index, "planned"),
    visitedPoiIds: overnight ? trip.visitedPoiIds : trip.visitedPoiIds.filter((id) => id !== stop.poiId),
    ...(setPosition || overnight ? positionBefore(trip, index, pack) : {}),
    updatedAt: now,
  });
}

function withStatus(trip: Trip, index: number, status: Stop["status"]): Trip {
  const stops = trip.activePlan.stops.map((stop, i) => (i === index ? { ...stop, status } : stop));
  return { ...trip, activePlan: { ...trip.activePlan, stops } };
}

type Position = Pick<Trip, "currentPoiId" | "currentDay" | "currentMinute">;

function positionAfter(stop: Stop, overnight: boolean, trip: Trip): Position {
  if (overnight) {
    return {
      currentPoiId: stop.poiId,
      currentDay: Math.min(stop.day + 1, trip.input.days),
      currentMinute: stop.departureMinute - MINUTES_PER_DAY,
    };
  }
  return {
    currentPoiId: stop.poiId,
    currentDay: stop.day,
    // Planned departure, unless the traveler is already running later than that.
    currentMinute: trip.currentDay === stop.day ? Math.max(trip.currentMinute, stop.departureMinute) : stop.departureMinute,
  };
}

function positionBefore(trip: Trip, index: number, pack: RegionPack): Position {
  const states = stopStates(trip, pack);
  for (let i = index - 1; i >= 0; i -= 1) {
    const stop = trip.activePlan.stops[i];
    if (states[i] !== "visited") continue;
    const overnight = isOvernight(stop, pack);
    return {
      currentPoiId: stop.poiId,
      currentDay: overnight ? stop.day + 1 : stop.day,
      currentMinute: overnight ? stop.departureMinute - MINUTES_PER_DAY : stop.departureMinute,
    };
  }
  return { currentPoiId: trip.input.startId, currentDay: 1, currentMinute: DAY_START_MINUTE };
}

function lastMarkedIndex(trip: Trip): number {
  return trip.activePlan.stops.reduce((last, stop, i) => (stop.status === "planned" ? last : i), -1);
}

// ---- Position ----------------------------------------------------------------------------------

export function setPosition(trip: Trip, position: Position, pack: RegionPack, now: string): TripActionResult {
  if (!positionPoiIds(pack).includes(position.currentPoiId)) return fail("unknown_place");
  const { currentDay, currentMinute } = position;
  if (!Number.isInteger(currentDay) || currentDay < 1 || currentDay > trip.input.days) return fail("invalid_time");
  if (!Number.isInteger(currentMinute) || currentMinute < 0 || currentMinute >= MINUTES_PER_DAY) return fail("invalid_time");
  return checked({ ...trip, currentPoiId: position.currentPoiId, currentDay, currentMinute, updatedAt: now });
}

// ---- Expenses ----------------------------------------------------------------------------------

export type NewExpense = { id: string; category: ExpenseCategory; amountKzt: number; note: string };

export function addExpense(trip: Trip, draft: NewExpense, now: string): TripActionResult {
  const note = draft.note.trim();
  const valid =
    Number.isInteger(draft.amountKzt) &&
    draft.amountKzt > 0 &&
    draft.amountKzt <= MAX_EXPENSE_KZT &&
    note.length <= 500 &&
    EXPENSE_CATEGORIES.includes(draft.category) &&
    trip.expenses.every((expense) => expense.id !== draft.id);
  if (!valid) return fail("invalid_expense");
  const expense: Expense = {
    id: draft.id,
    tripId: trip.id,
    category: draft.category,
    amountKzt: draft.amountKzt,
    createdAt: now,
    ...(note === "" ? {} : { note }),
  };
  return checked({ ...trip, expenses: [...trip.expenses, expense], updatedAt: now });
}

/** Puts a just deleted expense back, unchanged. */
export function restoreExpense(trip: Trip, expense: Expense, now: string): TripActionResult {
  if (expense.tripId !== trip.id || trip.expenses.some((row) => row.id === expense.id)) return fail("invalid_expense");
  return checked({ ...trip, expenses: [...trip.expenses, expense], updatedAt: now });
}

export function removeExpense(trip: Trip, expenseId: string, now: string): TripActionResult {
  if (!trip.expenses.some((expense) => expense.id === expenseId)) return fail("unknown_expense");
  return checked({ ...trip, expenses: trip.expenses.filter((expense) => expense.id !== expenseId), updatedAt: now });
}

// ------------------------------------------------------------------------------------------------

function fail(code: TripActionError): TripActionResult {
  return { ok: false, code };
}

function checked(trip: Trip): TripActionResult {
  const parsed = TripSchema.safeParse(trip);
  return parsed.success ? { ok: true, trip: parsed.data } : fail("invalid_trip");
}
