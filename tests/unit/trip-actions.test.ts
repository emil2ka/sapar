import { describe, expect, it } from "vitest";
import {
  addExpense,
  markSkipped,
  markVisited,
  MAX_EXPENSE_KZT,
  removeExpense,
  restoreExpense,
  setPosition,
  undoMark,
  type TripActionResult,
} from "@/components/trip/trip-actions";
import { stopStates } from "@/components/trip/trip-progress";
import { DEMO_PACK as PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW as NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import { createTrip, planTrip, replan } from "@/domain/planner";
import type { Trip, TripInput } from "@/domain/types";

const LATER = "2026-12-06T03:00:00Z";

/** Demo plan: day 1 Charyn → night in Saty; day 2 Kolsai → night in Almaty; day 3 at home. */
function demoTrip(input: Partial<TripInput> = {}): Trip {
  const full = { ...DEMO_TRIP_INPUT, ...input };
  const result = planTrip(full, PACK, NOW);
  if (!result.ok) throw new Error(result.message);
  return createTrip("trip-1", full, result.plans[0], NOW);
}

function ok(result: TripActionResult): Trip {
  if (!result.ok) throw new Error(result.code);
  return result.trip;
}

const CHARYN = 0;
const SATY_NIGHT = 1;
const KOLSAI = 2;

describe("marking stops", () => {
  it("a visited place satisfies what replan expects and moves the traveler to its departure", () => {
    const trip = demoTrip();
    const next = ok(markVisited(trip, CHARYN, PACK, LATER));
    const stop = trip.activePlan.stops[CHARYN];
    expect(next.visitedPoiIds).toEqual(["charyn"]);
    expect(next.activePlan.stops[CHARYN].status).toBe("visited");
    expect(next).toMatchObject({ currentPoiId: "charyn", currentDay: 1, currentMinute: stop.departureMinute, updatedAt: LATER });

    const result = replan(next, PACK, [], {}, NOW);
    if (!result.ok) throw new Error(result.message);
    expect(result.proposal.plan.stops[0]).toEqual({ ...stop, status: "visited" });
    expect(result.proposal.plan.stops.filter((s) => s.poiId === "charyn")).toHaveLength(1);
  });

  it("never mutates the trip it was given", () => {
    const trip = demoTrip();
    const before = structuredClone(trip);
    markVisited(trip, CHARYN, PACK, LATER);
    markSkipped(trip, CHARYN, PACK, LATER);
    setPosition(trip, { currentPoiId: "saty", currentDay: 2, currentMinute: 500 }, PACK, LATER);
    addExpense(trip, { id: "e", category: "fuel", amountKzt: 100, note: "" }, LATER);
    expect(trip).toEqual(before);
  });

  it("keeps a later real time when the traveler runs late", () => {
    const late: Trip = { ...demoTrip(), currentMinute: 1000 };
    expect(ok(markVisited(late, CHARYN, PACK, LATER)).currentMinute).toBe(1000);
  });

  it("a night spent starts the next morning at the base and is not a visited place", () => {
    const next = ok(markVisited(ok(markVisited(demoTrip(), CHARYN, PACK, LATER)), SATY_NIGHT, PACK, LATER));
    expect(next).toMatchObject({ currentPoiId: "saty", currentDay: 2, currentMinute: 480, visitedPoiIds: ["charyn"] });
    expect(next.activePlan.stops[SATY_NIGHT].status).toBe("visited");
    expect(stopStates(next, PACK)).toEqual(["visited", "visited", "next", "ahead"]);

    const result = replan(next, PACK, [], {}, LATER);
    if (!result.ok) throw new Error(result.message);
    expect(result.proposal.plan.stops.map((s) => `${s.day}:${s.poiId}`)).toEqual(["1:charyn", "1:saty", "2:kolsai-1", "2:almaty"]);
  });

  it("a skipped place stays where it is in the plan, without a visit and without moving the traveler", () => {
    const next = ok(markSkipped(demoTrip(), CHARYN, PACK, LATER));
    expect(next.activePlan.stops[CHARYN].status).toBe("skipped");
    expect(next).toMatchObject({ currentPoiId: "almaty", visitedPoiIds: [] });
    const result = replan(next, PACK, [], {}, NOW);
    if (!result.ok) throw new Error(result.message);
    expect(result.proposal.plan.stops.filter((s) => s.poiId === "charyn").map((s) => s.status)).toEqual(["skipped"]);
  });

  it("refuses stops further ahead, skipped nights and unknown stops", () => {
    const trip = demoTrip();
    expect(markVisited(trip, KOLSAI, PACK, LATER)).toEqual({ ok: false, code: "not_markable" });
    expect(markSkipped(trip, KOLSAI, PACK, LATER)).toEqual({ ok: false, code: "not_markable" });
    expect(markSkipped(ok(markVisited(trip, CHARYN, PACK, LATER)), SATY_NIGHT, PACK, LATER)).toEqual({ ok: false, code: "not_markable" });
    expect(markVisited(trip, 99, PACK, LATER)).toEqual({ ok: false, code: "unknown_stop" });
  });

  it("a place left behind gets its mark without dragging the traveler back", () => {
    const moved = ok(setPosition(demoTrip(), { currentPoiId: "saty", currentDay: 2, currentMinute: 500 }, PACK, LATER));
    expect(stopStates(moved, PACK)).toEqual(["unmarked", "visited", "next", "ahead"]);
    const next = ok(markVisited(moved, CHARYN, PACK, LATER));
    expect(next).toMatchObject({ currentPoiId: "saty", currentDay: 2, currentMinute: 500, visitedPoiIds: ["charyn"] });
  });
});

describe("undo", () => {
  it("restores the exact state before a visit, a skip and a night", () => {
    const trip = demoTrip();
    const visited = ok(markVisited(trip, CHARYN, PACK, LATER));
    const slept = ok(markVisited(visited, SATY_NIGHT, PACK, LATER));
    expect(ok(undoMark(slept, SATY_NIGHT, PACK, LATER))).toEqual(visited);
    expect(ok(undoMark(visited, CHARYN, PACK, NOW))).toEqual(trip);
    expect(ok(undoMark(ok(markSkipped(trip, CHARYN, PACK, LATER)), CHARYN, PACK, NOW))).toEqual(trip);
  });

  it("keeps a position the traveler set by hand after the mark", () => {
    const visited = ok(markVisited(demoTrip(), CHARYN, PACK, LATER));
    const moved = ok(setPosition(visited, { currentPoiId: "saty", currentDay: 1, currentMinute: 1100 }, PACK, LATER));
    expect(ok(undoMark(moved, CHARYN, PACK, LATER))).toMatchObject({ currentPoiId: "saty", currentMinute: 1100, visitedPoiIds: [] });
  });

  it("returns to the morning after a night that was only implied by the day", () => {
    const moved = ok(setPosition(demoTrip(), { currentPoiId: "saty", currentDay: 2, currentMinute: 500 }, PACK, LATER));
    const visited = ok(markVisited(moved, KOLSAI, PACK, LATER));
    expect(ok(undoMark(visited, KOLSAI, PACK, LATER))).toMatchObject({ currentPoiId: "saty", currentDay: 2, currentMinute: 480 });
  });

  it("refuses planned stops and nights that later marks depend on", () => {
    const trip = demoTrip();
    expect(undoMark(trip, CHARYN, PACK, LATER)).toEqual({ ok: false, code: "not_undoable" });
    let current = trip;
    for (const index of [CHARYN, SATY_NIGHT, KOLSAI]) current = ok(markVisited(current, index, PACK, LATER));
    expect(undoMark(current, SATY_NIGHT, PACK, LATER)).toEqual({ ok: false, code: "not_undoable" });
  });
});

describe("position", () => {
  it("accepts known places with roads and rejects the rest", () => {
    const trip = demoTrip();
    const at = { currentDay: 1, currentMinute: 600 };
    expect(setPosition(trip, { ...at, currentPoiId: "charyn" }, PACK, LATER).ok).toBe(true);
    expect(setPosition(trip, { ...at, currentPoiId: "kaindy" }, PACK, LATER)).toEqual({ ok: false, code: "unknown_place" });
    expect(setPosition(trip, { ...at, currentPoiId: "nowhere" }, PACK, LATER)).toEqual({ ok: false, code: "unknown_place" });
    expect(setPosition(trip, { currentPoiId: "saty", currentDay: 4, currentMinute: 600 }, PACK, LATER)).toEqual({ ok: false, code: "invalid_time" });
    expect(setPosition(trip, { currentPoiId: "saty", currentDay: 1, currentMinute: 1440 }, PACK, LATER)).toEqual({ ok: false, code: "invalid_time" });
  });
});

describe("expenses", () => {
  const draft = { id: "e1", category: "fuel" as const, amountKzt: 9000, note: "  полный бак " };

  it("adds, removes and puts back the same row", () => {
    const added = ok(addExpense(demoTrip(), draft, LATER));
    expect(added.expenses).toEqual([
      { id: "e1", tripId: "trip-1", category: "fuel", amountKzt: 9000, createdAt: LATER, note: "полный бак" },
    ]);
    const removed = ok(removeExpense(added, "e1", LATER));
    expect(removed.expenses).toEqual([]);
    expect(ok(restoreExpense(removed, added.expenses[0], LATER)).expenses).toEqual(added.expenses);
  });

  it("rejects wrong amounts, duplicates and unknown rows", () => {
    const trip = demoTrip();
    for (const amountKzt of [0, -5, 10.5, MAX_EXPENSE_KZT + 1, Number.NaN]) {
      expect(addExpense(trip, { ...draft, amountKzt }, LATER)).toEqual({ ok: false, code: "invalid_expense" });
    }
    const added = ok(addExpense(trip, draft, LATER));
    expect(addExpense(added, draft, LATER)).toEqual({ ok: false, code: "invalid_expense" });
    expect(restoreExpense(added, added.expenses[0], LATER)).toEqual({ ok: false, code: "invalid_expense" });
    expect(removeExpense(trip, "e1", LATER)).toEqual({ ok: false, code: "unknown_expense" });
  });
});
