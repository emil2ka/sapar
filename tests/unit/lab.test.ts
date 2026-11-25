/**
 * /lab measurements (N10): the shared invariant checker catches broken plans, the lab is deterministic,
 * and the exhaustive reference never scores below the beam.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkPlanInvariants } from "@/domain/invariants";
import { createRng, randomTripInput, runLab } from "@/domain/lab";
import { planTrip } from "@/domain/optimizer";
import type { RegionPack, TripInput } from "@/domain/types";
import { createDirectEngine } from "@/lib/engine";

const pack = JSON.parse(readFileSync("public/packs/almaty/pack.json", "utf8")) as RegionPack;
const NOW = "2026-12-05T02:00:00Z";
let tick = 0;
const fakeClock = () => (tick += 1);

const input: TripInput = {
  startId: "almaty",
  endId: "almaty",
  startDate: "2026-12-05",
  days: 1,
  people: 2,
  budgetKzt: 100_000,
  reserveKzt: 10_000,
  interests: ["nature", "canyon"],
  requiredPoiIds: [],
  dailyMinutes: 720,
  fuelPriceKztPerL: 300,
  consumptionLPer100Km: 9,
  foodPerPersonDayKzt: 5_000,
  lodgingPerGroupNightKzt: 20_000,
  profile: "balanced",
};

describe("checkPlanInvariants", () => {
  const result = planTrip(input, pack, NOW);
  if (!result.ok) throw new Error(result.message);
  const plan = result.plans[0];
  if (!plan) throw new Error("no plan");

  it("accepts a real plan", () => {
    expect(checkPlanInvariants(plan, input, pack)).toEqual([]);
  });

  it("flags over-budget, broken chain, missing required stop and late departure", () => {
    const ids = (p: typeof plan, i: TripInput = input) => checkPlanInvariants(p, i, pack).map((v) => v.id);
    expect(ids(plan, { ...input, budgetKzt: plan.cost.total })).toContain("budget_with_reserve");
    expect(ids({ ...plan, edgeIds: plan.edgeIds.slice(1) })).toContain("road_chain");
    expect(ids(plan, { ...input, requiredPoiIds: ["not-visited"] })).toContain("required_stops");
    expect(ids({ ...plan, stops: plan.stops.map((s) => ({ ...s, departureMinute: 2000 })) })).toContain("daily_limit");
    expect(ids({ ...plan, cost: { ...plan.cost, total: plan.cost.total + 1 } })).toContain("cost_parts_sum");
    expect(ids({ ...plan, stops: [] })).toContain("has_attraction");
  });
});

describe("runLab", () => {
  it("random inputs are deterministic per seed", () => {
    expect(randomTripInput(createRng(3), pack)).toEqual(randomTripInput(createRng(3), pack));
    expect(randomTripInput(createRng(3), pack)).not.toEqual(randomTripInput(createRng(4), pack));
  });

  it("reports zero violations and a non-negative gap; same seed gives the same report", () => {
    const options = { now: NOW, clock: fakeClock, seed: 11, runs: 25, gapRuns: 4, packBytes: 123 };
    const a = runLab(pack, options);
    const b = runLab(pack, options);
    expect({ ...a, latencyMs: null }).toEqual({ ...b, latencyMs: null });
    expect(a.runs).toBe(25);
    expect(Object.values(a.outcomes).reduce((s, n) => s + n, 0)).toBe(25);
    expect(Object.values(a.violations).every((n) => n === 0)).toBe(true);
    expect(a.gap.beamMissed).toBe(0);
    expect(a.gap.maxScoreGap).toBeGreaterThanOrEqual(0);
    expect(a.gap.exactSolved).toBeLessThanOrEqual(a.gap.instances);
    expect(a.packBytes).toBe(123);
  }, 60_000);

  it("runs through the engine port with the thread's own clock", async () => {
    const report = await createDirectEngine().runLab(pack, { now: NOW, runs: 5, gapRuns: 0 });
    expect(report.runs).toBe(5);
    expect(report.latencyMs.max).toBeGreaterThanOrEqual(report.latencyMs.p50);
  });
});
