import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Proposal, ReplanResult } from "@/domain/contracts";
import { fuelCostKzt } from "@/domain/costs";
import { planAllProfiles, planTrip, WARNING } from "@/domain/optimizer";
import { acceptProposal, createTrip, replan } from "@/domain/planner";
import { REASON } from "@/domain/replan";
import type { Expense, Plan, RegionPack, TravelEvent, Trip } from "@/domain/types";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";

const LATER = "2026-12-06T03:00:00Z";
const builtPack = JSON.parse(readFileSync("public/packs/almaty/pack.json", "utf8")) as RegionPack;

function plansOf(input = DEMO_TRIP_INPUT, pack = DEMO_PACK): Plan[] {
  const r = planTrip(input, pack, DEMO_NOW);
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.plans;
}
function proposalOf(r: ReplanResult): Proposal {
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.proposal;
}
function expense(id: string, category: string, amountKzt: number, covers?: Expense["covers"]): Expense {
  return { id, tripId: "trip-1", category, amountKzt, createdAt: LATER, ...(covers ? { covers } : {}) };
}
/** Day 1 Charyn → night in Saty; day 2 Kolsai → night in Almaty. Traveler in Saty, morning of day 2. */
function midTrip(expenses: Expense[]): Trip {
  const plan = plansOf()[0];
  expect(plan.stops.map((s) => `${s.day}:${s.poiId}`)).toEqual(["1:charyn", "1:saty", "2:kolsai-1", "2:almaty"]);
  return { ...createTrip("trip-1", DEMO_TRIP_INPUT, plan, DEMO_NOW), currentPoiId: "saty", currentDay: 2, currentMinute: 480, visitedPoiIds: ["charyn"], expenses };
}
const REST_M = 14_305 + 293_301; // saty → kolsai-1 → almaty
const DRIVEN_M = 214_370 + 91_452; // almaty → charyn → saty

describe("N2 #1: prepaid lodging and a full tank are not counted twice", () => {
  it("lodging prepaid for both nights stays 30 000, not 60 000", () => {
    const plan = proposalOf(replan(midTrip([expense("l", "lodging", 30_000, { fromDay: 1, toDay: 2 })]), DEMO_PACK, [], {}, LATER)).plan;
    expect(plan.cost.lodging).toBe(30_000);
  });

  it("food prepaid for day 3 only adds days 1–2 at plan rate", () => {
    const plan = proposalOf(replan(midTrip([expense("f", "food", 12_000, { fromDay: 3, toDay: 3 })]), DEMO_PACK, [], {}, LATER)).plan;
    expect(plan.cost.food).toBe(36_000);
  });

  it("unburned liters from a full tank reduce future fuel", () => {
    const liters = 50;
    const tank = expense("t", "fuel", liters * DEMO_TRIP_INPUT.fuelPriceKztPerL, { liters });
    const plan = proposalOf(replan(midTrip([tank]), DEMO_PACK, [], {}, LATER)).plan;
    const burned = (DRIVEN_M / 1000) * (DEMO_TRIP_INPUT.consumptionLPer100Km / 100);
    const credit = (liters - burned) * DEMO_TRIP_INPUT.fuelPriceKztPerL;
    expect(plan.cost.fuel).toBe(Math.round(15_000 + Math.max(0, fuelCostKzt(REST_M, DEMO_TRIP_INPUT) - credit)));
    expect(plan.cost.fuel).toBeLessThan(15_000 + Math.round(fuelCostKzt(REST_M, DEMO_TRIP_INPUT)));
  });

  it("keeps the old rule for expenses without coverage", () => {
    const plan = proposalOf(replan(midTrip([expense("x", "fuel", 9000)]), DEMO_PACK, [], {}, LATER)).plan;
    expect(plan.cost.fuel).toBe(Math.round(9000 + fuelCostKzt(REST_M, DEMO_TRIP_INPUT)));
  });
});

describe("N2 #2: late on the last day still gets a road home", () => {
  it("proposes the shortest road home with over_daily_limit instead of infeasible", () => {
    const trip: Trip = {
      ...createTrip("trip-1", DEMO_TRIP_INPUT, plansOf()[0], DEMO_NOW),
      currentPoiId: "charyn",
      currentDay: 3,
      currentMinute: 19 * 60,
      visitedPoiIds: ["charyn"],
    };
    const proposal = proposalOf(replan(trip, DEMO_PACK, [], {}, LATER));
    expect(proposal.diff.reasonCodes).toContain(REASON.emergencyRouteHome);
    expect(proposal.plan.warnings).toContain(`${WARNING.overDailyLimit}:almaty`);
    expect(proposal.plan.edgeIds.at(-1)).toBe("charyn__almaty");
    const accepted = acceptProposal(trip, proposal, LATER);
    expect(accepted.ok).toBe(true);
  });

  it("does not invent anything on earlier days: a too-low budget stays infeasible", () => {
    expect(replan(midTrip([]), DEMO_PACK, [], { budgetKzt: 80_000 }, LATER)).toMatchObject({ ok: false, code: "infeasible" });
  });
});

describe("N2 #4: reported wait and price affect the plan", () => {
  const event = (patch: Partial<TravelEvent>): TravelEvent => ({
    id: "e", poiId: "charyn", type: "crowd", severity: "warning", status: "unverified", confidence: 0.4,
    observedAt: "2026-12-05T00:00:00Z", expiresAt: "2026-12-05T23:00:00Z", source: "community", description: "Очередь", ...patch,
  });

  it("adds waitMinutes to the visit and warns", () => {
    const pack = { ...DEMO_PACK, events: [event({ waitMinutes: 45 })] };
    const withCharyn = plansOf(DEMO_TRIP_INPUT, pack).filter((p) => p.stops.some((s) => s.poiId === "charyn"));
    expect(withCharyn.length).toBeGreaterThan(0);
    for (const plan of withCharyn) {
      const stop = plan.stops.find((s) => s.poiId === "charyn");
      expect((stop?.departureMinute ?? 0) - (stop?.arrivalMinute ?? 0)).toBe(150 + 45);
      expect(plan.warnings).toContain(`${WARNING.waitReported}:charyn`);
    }
  });

  it("uses a reported higher price as the fee estimate and warns", () => {
    const pack = { ...DEMO_PACK, events: [event({ type: "price", priceKzt: 4000, description: "Вход 4000" })] };
    const withCharyn = plansOf(DEMO_TRIP_INPUT, pack).filter((p) => p.stops.some((s) => s.poiId === "charyn"));
    for (const plan of withCharyn) {
      expect(plan.warnings).toContain(`${WARNING.priceReported}:charyn`);
      expect(plan.cost.fees).toBeGreaterThanOrEqual(4000 * DEMO_TRIP_INPUT.people);
    }
  });
});

describe("N2 #5: a POI that cannot fit in any day gets a clear reason", () => {
  it("explains Singing Dune at 600 min/day instead of search_exhausted", () => {
    const r = planTrip({ ...DEMO_TRIP_INPUT, requiredPoiIds: ["singing-dune"] }, builtPack, DEMO_NOW);
    expect(r).toMatchObject({ ok: false, code: "infeasible" });
    expect(JSON.stringify(r)).toContain("не помещается в один день");
  });

  it("allows it once the day is long enough", () => {
    const r = planTrip({ ...DEMO_TRIP_INPUT, dailyMinutes: 720, requiredPoiIds: ["singing-dune"] }, builtPack, DEMO_NOW);
    expect(r.ok).toBe(true);
  });
});

describe("N2 #6: idle-day penalty", () => {
  it("3-day plans on the built pack visit something every day", () => {
    for (const { result } of planAllProfiles(DEMO_TRIP_INPUT, builtPack, DEMO_NOW)) {
      if (!result.ok) continue;
      for (const plan of result.plans) {
        const days = new Set(plan.stops.filter((s) => !builtPack.overnightBaseIds.includes(s.poiId)).map((s) => s.day));
        expect([...days].sort()).toEqual([1, 2, 3]);
      }
    }
  });
});
