import { describe, expect, it } from "vitest";
import type { PlanResult } from "@/domain/contracts";
import { buildCostBreakdown, fitsBudget } from "@/domain/costs";
import { DAY_START_MINUTE, equivalenceKey, planAllProfiles, planTrip, WARNING } from "@/domain/optimizer";
import type { Plan, POI, RegionPack, TravelEvent, TripInput } from "@/domain/types";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";

const edgeById = new Map(DEMO_PACK.edges.map((e) => [e.id, e]));
const attractionIds = (plan: Plan) =>
  plan.stops.map((s) => s.poiId).filter((id) => !DEMO_PACK.overnightBaseIds.includes(id));

function plansOf(result: PlanResult): Plan[] {
  if (!result.ok) throw new Error(`expected plans, got ${result.code}: ${result.message}`);
  return result.plans;
}

function withPoi(pack: RegionPack, id: string, patch: Partial<POI>): RegionPack {
  return { ...pack, pois: pack.pois.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

function closure(patch: Partial<TravelEvent>): TravelEvent {
  return {
    id: "evt-1",
    type: "closure",
    severity: "critical",
    status: "confirmed",
    confidence: 1,
    observedAt: "2026-12-05T00:00:00Z",
    expiresAt: "2026-12-05T06:00:00Z",
    source: "demo",
    description: "Демо: объект закрыт",
    ...patch,
  };
}

function assertPlanInvariants(plan: Plan, input: TripInput) {
  // Budget includes reserve; cost parts are consistent with the route.
  expect(fitsBudget(plan.cost, input)).toBe(true);
  const distance = plan.edgeIds.reduce((sum, id) => sum + (edgeById.get(id)?.distanceM ?? NaN), 0);
  expect(plan.distanceM).toBe(distance);
  const fees = attractionIds(plan).reduce((sum, id) => {
    const poi = DEMO_PACK.pois.find((p) => p.id === id) as POI;
    return sum + (poi.feePerPersonKzt as number) * input.people + (poi.fixedFeeKzt as number);
  }, 0);
  expect(plan.cost).toEqual(buildCostBreakdown({ distanceM: distance, feesKzt: fees, input }));

  // Route is a continuous chain from start to end, including the return leg.
  const edges = plan.edgeIds.map((id) => edgeById.get(id));
  expect(edges.every(Boolean)).toBe(true);
  expect(edges[0]?.from).toBe(input.startId);
  expect(edges.at(-1)?.to).toBe(input.endId);
  edges.slice(1).forEach((edge, i) => expect(edge?.from).toBe(edges[i]?.to));

  // No repeated attraction, every overnight stop is a configured base, daily limits respected.
  const attractions = attractionIds(plan);
  expect(new Set(attractions).size).toBe(attractions.length);
  const dayLimit = DAY_START_MINUTE + input.dailyMinutes;
  for (const stop of plan.stops) {
    expect(stop.day).toBeGreaterThanOrEqual(1);
    expect(stop.day).toBeLessThanOrEqual(input.days);
    expect(stop.arrivalMinute).toBeLessThanOrEqual(dayLimit);
    if (DEMO_PACK.overnightBaseIds.includes(stop.poiId)) {
      expect(stop.departureMinute).toBe(1440 + DAY_START_MINUTE);
    } else {
      expect(stop.departureMinute).toBeLessThanOrEqual(dayLimit);
    }
  }
  const overnights = plan.stops.filter((s) => DEMO_PACK.overnightBaseIds.includes(s.poiId));
  expect(overnights.map((s) => s.day)).toEqual(Array.from({ length: input.days - 1 }, (_, i) => i + 1));
}

describe("planTrip: feasible plans (T01)", () => {
  it("returns ranked feasible plans for the demo scenario", () => {
    const plans = plansOf(planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW));
    expect(plans.length).toBeGreaterThan(0);
    expect(plans.length).toBeLessThanOrEqual(3);
    for (const plan of plans) assertPlanInvariants(plan, DEMO_TRIP_INPUT);
    const scores = plans.map((p) => p.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("works for a 1-day trip with no overnight stops", () => {
    const input = { ...DEMO_TRIP_INPUT, days: 1 };
    for (const plan of plansOf(planTrip(input, DEMO_PACK, DEMO_NOW))) assertPlanInvariants(plan, input);
  });

  it("returns only non-equivalent plans and labels demo data and unknown hours", () => {
    const plans = plansOf(planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW));
    const keys = plans.map((p) => equivalenceKey(p, DEMO_PACK));
    expect(new Set(keys).size).toBe(keys.length);
    for (const plan of plans) {
      expect(plan.warnings).toContain(`${WARNING.demoData}:almaty`);
      for (const id of attractionIds(plan)) expect(plan.warnings).toContain(`${WARNING.openingHoursUnknown}:${id}`);
    }
  });

  it("never routes to the display-only Kaindy POI", () => {
    const plans = plansOf(planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW));
    expect(plans.some((p) => p.stops.some((s) => s.poiId === "kaindy"))).toBe(false);
  });

  it("finishes the demo scenario well under the 2 s target", () => {
    const started = performance.now();
    planAllProfiles(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("planTrip: structured failures (T02)", () => {
  it("rejects invalid input", () => {
    const result = planTrip({ ...DEMO_TRIP_INPUT, days: 0 }, DEMO_PACK, DEMO_NOW);
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
  });

  it("returns infeasible when the budget cannot cover food, lodging and reserve", () => {
    const result = planTrip({ ...DEMO_TRIP_INPUT, budgetKzt: 50_000 }, DEMO_PACK, DEMO_NOW);
    expect(result).toMatchObject({ ok: false, code: "infeasible" });
  });

  it("returns infeasible when no attraction fits the remaining budget", () => {
    // 36 000 food + 30 000 lodging + 10 000 reserve = 76 000; the cheapest trip costs more than 79 000.
    const result = planTrip({ ...DEMO_TRIP_INPUT, budgetKzt: 79_000 }, DEMO_PACK, DEMO_NOW);
    expect(result).toMatchObject({ ok: false, code: "infeasible" });
  });

  it("explains why a required stop cannot be routed", () => {
    const result = planTrip({ ...DEMO_TRIP_INPUT, requiredPoiIds: ["kaindy"] }, DEMO_PACK, DEMO_NOW);
    expect(result).toMatchObject({ ok: false, code: "infeasible" });
    expect(JSON.stringify(result)).toContain("kaindy");
  });

  it("rejects an unknown required stop as invalid input", () => {
    const result = planTrip({ ...DEMO_TRIP_INPUT, requiredPoiIds: ["atlantis"] }, DEMO_PACK, DEMO_NOW);
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
  });
});

describe("planTrip: determinism and profiles (T03)", () => {
  it("returns identical output for identical input, pack and clock", () => {
    expect(planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW)).toEqual(planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW));
  });

  it("gives every profile a distinct plan when distinct feasible plans exist", () => {
    const results = planAllProfiles(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW);
    expect(results.map((r) => r.profile)).toEqual(["economy", "balanced", "adventure"]);
    const plans = results.flatMap((r) => (r.result.ok ? r.result.plans : []));
    expect(plans.length).toBeGreaterThan(1);
    const keys = plans.map((p) => equivalenceKey(p, DEMO_PACK));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("planTrip: constraints", () => {
  it("includes required stops in every plan", () => {
    const input = { ...DEMO_TRIP_INPUT, requiredPoiIds: ["kolsai-1"] };
    for (const plan of plansOf(planTrip(input, DEMO_PACK, DEMO_NOW))) {
      expect(attractionIds(plan)).toContain("kolsai-1");
    }
  });

  it("excludes POIs with unknown entry fees instead of treating them as free", () => {
    const pack = withPoi(DEMO_PACK, "kolsai-1", { feePerPersonKzt: null });
    const plans = plansOf(planTrip(DEMO_TRIP_INPUT, pack, DEMO_NOW));
    expect(plans.some((p) => attractionIds(p).includes("kolsai-1"))).toBe(false);
  });

  it("waits for known opening hours and skips POIs closed that day", () => {
    const allDays = [0, 1, 2, 3, 4, 5, 6];
    const opensAtNoon = withPoi(DEMO_PACK, "charyn", {
      openingWindows: allDays.map((weekday) => ({ weekday, start: "12:00", end: "20:00" })),
    });
    const charynStops = plansOf(planTrip(DEMO_TRIP_INPUT, opensAtNoon, DEMO_NOW))
      .flatMap((p) => p.stops)
      .filter((s) => s.poiId === "charyn");
    expect(charynStops.length).toBeGreaterThan(0);
    for (const stop of charynStops) {
      expect(stop.departureMinute - stop.arrivalMinute).toBeGreaterThanOrEqual(150);
      expect(stop.departureMinute).toBeLessThanOrEqual(20 * 60);
      expect(stop.departureMinute).toBeGreaterThanOrEqual(12 * 60 + 150);
    }

    const tooShort = withPoi(DEMO_PACK, "charyn", {
      openingWindows: allDays.map((weekday) => ({ weekday, start: "09:00", end: "10:00" })),
    });
    const plans = plansOf(planTrip(DEMO_TRIP_INPUT, tooShort, DEMO_NOW));
    expect(plans.some((p) => attractionIds(p).includes("charyn"))).toBe(false);
  });
});

describe("planTrip: events (T04)", () => {
  it("excludes a POI under an active confirmed closure", () => {
    const pack = { ...DEMO_PACK, events: [closure({ poiId: "charyn" })] };
    const plans = plansOf(planTrip(DEMO_TRIP_INPUT, pack, DEMO_NOW));
    expect(plans.some((p) => attractionIds(p).includes("charyn"))).toBe(false);
  });

  it("excludes an edge under an active confirmed closure", () => {
    const pack = { ...DEMO_PACK, events: [closure({ edgeId: "almaty__charyn" })] };
    for (const plan of plansOf(planTrip(DEMO_TRIP_INPUT, pack, DEMO_NOW))) {
      expect(plan.edgeIds).not.toContain("almaty__charyn");
    }
  });

  it("ignores expired closures", () => {
    const expired = { ...DEMO_PACK, events: [closure({ poiId: "charyn", expiresAt: "2026-12-05T01:00:00Z" })] };
    const statusExpired = { ...DEMO_PACK, events: [closure({ poiId: "charyn", status: "expired" })] };
    expect(planTrip(DEMO_TRIP_INPUT, expired, DEMO_NOW)).toEqual(planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW));
    expect(planTrip(DEMO_TRIP_INPUT, statusExpired, DEMO_NOW)).toEqual(planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW));
  });

  it("does not treat an unverified closure as official: keeps the POI but warns (T08)", () => {
    const pack = { ...DEMO_PACK, events: [closure({ poiId: "charyn", status: "unverified", source: "community", confidence: 0.5 })] };
    const plans = plansOf(planTrip(DEMO_TRIP_INPUT, pack, DEMO_NOW));
    const withCharyn = plans.filter((p) => attractionIds(p).includes("charyn"));
    expect(withCharyn.length).toBeGreaterThan(0);
    for (const plan of withCharyn) expect(plan.warnings).toContain(`${WARNING.unverifiedClosure}:charyn`);
  });

  it("fails clearly when a required stop is under a confirmed closure", () => {
    const pack = { ...DEMO_PACK, events: [closure({ poiId: "charyn" })] };
    const result = planTrip({ ...DEMO_TRIP_INPUT, requiredPoiIds: ["charyn"] }, pack, DEMO_NOW);
    expect(result).toMatchObject({ ok: false, code: "infeasible" });
  });
});
