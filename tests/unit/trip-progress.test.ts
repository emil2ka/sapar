import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseKzt, summarizeBudget, totalFromRemaining } from "@/components/trip/trip-budget";
import { buildTimeline, currentOrNextIndex, positionPoiIds, stopStates } from "@/components/trip/trip-progress";
import { DEMO_PACK as PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW as NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import { createTrip, planTrip } from "@/domain/planner";
import { RegionPackSchema } from "@/domain/schemas";
import type { RegionPack, Trip, TripInput } from "@/domain/types";

const BUILT_PACK: RegionPack = RegionPackSchema.parse(JSON.parse(readFileSync("public/packs/almaty/pack.json", "utf8")));
const LATER = "2026-12-06T03:00:00Z";

/** Demo plan: day 1 Charyn → night in Saty; day 2 Kolsai → night in Almaty; day 3 at home. */
function demoTrip(input: Partial<TripInput> = {}, pack: RegionPack = PACK): Trip {
  const full = { ...DEMO_TRIP_INPUT, ...input };
  const result = planTrip(full, pack, NOW);
  if (!result.ok) throw new Error(result.message);
  return createTrip("trip-1", full, result.plans[0], NOW);
}

describe("stop states", () => {
  it("a new trip has one next stop and the rest ahead", () => {
    const states = stopStates(demoTrip(), PACK);
    expect(states).toEqual(["next", "ahead", "ahead", "ahead"]);
    expect(currentOrNextIndex(states)).toBe(0);
  });

  it("standing at an unmarked stop is 'here', driving past one is 'unmarked'", () => {
    const trip = demoTrip();
    expect(stopStates({ ...trip, currentPoiId: "charyn", currentMinute: 700 }, PACK)).toEqual(["here", "next", "ahead", "ahead"]);
    expect(stopStates({ ...trip, currentPoiId: "saty", currentMinute: 1100 }, PACK)).toEqual(["unmarked", "here", "next", "ahead"]);
  });

  it("starting the day in the town where it ends does not end the day", () => {
    const trip = demoTrip({ profile: "economy" }, BUILT_PACK);
    const night = trip.activePlan.stops.findIndex((s) => s.day === 1 && s.poiId === "almaty");
    expect(night).toBeGreaterThan(0); // day 1 ends where it started
    const states = stopStates(trip, BUILT_PACK);
    expect(states[0]).toBe("next");
    expect(states[night]).toBe("ahead");
    expect(stopStates({ ...trip, currentMinute: 1300 }, BUILT_PACK)[night]).toBe("here");
  });

  it("a day with nothing but the night is at its night from the morning", () => {
    const trip = demoTrip({ profile: "economy" }, BUILT_PACK);
    const second = trip.activePlan.stops.findIndex((s) => s.day === 2);
    expect(stopStates({ ...trip, currentDay: 2 }, BUILT_PACK)[second]).toBe("here");
  });
});

describe("timeline", () => {
  it("builds days with real legs, overnight stays and the finish", () => {
    const trip = demoTrip();
    const days = buildTimeline(trip.activePlan, trip.input, PACK);
    expect(days.map((d) => d.startPoiId)).toEqual(["almaty", "saty", "almaty"]);
    expect(days[0].stops.map((s) => [s.stop.poiId, s.overnight, s.leg?.edge?.id])).toEqual([
      ["charyn", false, "almaty__charyn"],
      ["saty", true, "charyn__saty"],
    ]);
    expect(days[2]).toMatchObject({ stops: [], finish: { poiId: "almaty", leg: null } });
    expect(days[0].finish).toBeNull();
  });

  it("a skipped stop has no leg and the road continues from the previous place", () => {
    const trip = demoTrip();
    const stops = trip.activePlan.stops.map((s, i) => (i === 0 ? { ...s, status: "skipped" as const } : s));
    const [day] = buildTimeline({ ...trip.activePlan, stops }, trip.input, PACK);
    expect(day.stops[0].leg).toBeNull();
    expect(day.stops[1].leg?.edge?.id).toBe("almaty__saty");
  });

  it("reports an unknown road instead of inventing one", () => {
    const trip = demoTrip();
    const pack = { ...PACK, edges: PACK.edges.filter((e) => e.id !== "charyn__saty") };
    expect(buildTimeline(trip.activePlan, trip.input, pack)[0].stops[1].leg).toEqual({ from: "charyn", to: "saty", edge: null });
  });

  it("offers only places with roads as a position", () => {
    expect(positionPoiIds(PACK)).toEqual(["almaty", "charyn", "kolsai-1", "saty"]);
  });
});

describe("budget", () => {
  const spend = (amounts: [string, number][]): Trip => ({
    ...demoTrip(),
    expenses: amounts.map(([category, amountKzt], i) => ({ id: `e${i}`, tripId: "trip-1", category, amountKzt, createdAt: LATER })),
  });

  it("compares plan and actual per category and counts unknown ones as other", () => {
    const summary = summarizeBudget(spend([["fuel", 9000], ["fuel", 500], ["souvenirs", 700]]));
    const row = (category: string) => summary.rows.find((r) => r.category === category);
    expect(row("fuel")?.actualKzt).toBe(9500);
    expect(row("other")?.actualKzt).toBe(700);
    expect(row("food")).toMatchObject({ plannedKzt: 36_000, actualKzt: 0 });
    expect(summary).toMatchObject({ spentKzt: 10_200, remainingKzt: 89_800, belowReserve: false });
    expect(summary.rows.reduce((sum, r) => sum + r.plannedKzt, 0)).toBe(summary.plannedKzt);
  });

  it("flags a balance below the reserve and below zero", () => {
    expect(summarizeBudget(spend([["food", 95_000]]))).toMatchObject({ remainingKzt: 5000, belowReserve: true });
    expect(summarizeBudget(spend([["food", 101_000]]))).toMatchObject({ remainingKzt: -1000, belowReserve: true });
  });

  it("turns the remaining amount into the new total using actual spending", () => {
    expect(totalFromRemaining(50_000, spend([["fuel", 9000]]))).toEqual({ ok: true, totalKzt: 59_000 });
    expect(totalFromRemaining(500, spend([["fuel", 9000]]))).toEqual({ ok: false, code: "below_reserve" });
    expect(totalFromRemaining(0, demoTrip())).toEqual({ ok: false, code: "empty" });
  });

  it("reads whole tenge only", () => {
    expect(parseKzt("100 000")).toBe(100_000);
    expect(parseKzt("100 000")).toBe(100_000);
    for (const bad of ["", "-5", "10.5", "1e5", "abc", "9999999999"]) expect(parseKzt(bad)).toBeNull();
  });
});
