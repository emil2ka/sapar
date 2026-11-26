/**
 * Engine invariants on random trips over the built Almaty pack (PLAN.md §9, N10).
 * Whatever the input, a returned plan must satisfy every hard constraint; failures must be structured.
 */
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkPlanInvariants } from "@/domain/invariants";
import { planTrip } from "@/domain/optimizer";
import type { Plan, RegionPack, TripInput } from "@/domain/types";

const pack = JSON.parse(readFileSync("public/packs/almaty/pack.json", "utf8")) as RegionPack;
const NOW = "2026-12-05T02:00:00Z";
const bases = new Set(pack.overnightBaseIds);
const visitable = pack.pois.filter((p) => !bases.has(p.id) && (p.access === "car" || p.access === "transfer")).map((p) => p.id);

const tripInput: fc.Arbitrary<TripInput> = fc.record({
  startId: fc.constant("almaty"),
  endId: fc.constant("almaty"),
  startDate: fc.constantFrom("2026-12-05", "2027-03-20", "2027-06-21"),
  days: fc.integer({ min: 1, max: 3 }),
  people: fc.integer({ min: 1, max: 6 }),
  budgetKzt: fc.integer({ min: 30_000, max: 300_000 }),
  reserveKzt: fc.integer({ min: 0, max: 20_000 }),
  interests: fc.subarray(["nature", "lake", "canyon", "mountains", "waterfall", "hiking", "photo", "desert", "history", "city"]),
  requiredPoiIds: fc.subarray(visitable, { maxLength: 1 }),
  dailyMinutes: fc.integer({ min: 360, max: 780 }),
  fuelPriceKztPerL: fc.integer({ min: 250, max: 400 }),
  consumptionLPer100Km: fc.integer({ min: 6, max: 14 }),
  foodPerPersonDayKzt: fc.integer({ min: 3_000, max: 10_000 }),
  lodgingPerGroupNightKzt: fc.integer({ min: 8_000, max: 30_000 }),
  profile: fc.constantFrom("economy", "balanced", "adventure"),
  nightDriving: fc.constantFrom("allow", "avoid", "forbid"),
});

function assertInvariants(plan: Plan, input: TripInput) {
  expect(checkPlanInvariants(plan, input, pack)).toEqual([]);
}

describe("engine invariants (fast-check, built pack)", () => {
  it("every returned plan satisfies the hard constraints; failures are structured", () => {
    fc.assert(
      fc.property(tripInput, (input) => {
        const result = planTrip(input, pack, NOW);
        if (!result.ok) {
          expect(["infeasible", "search_exhausted"]).toContain(result.code);
          expect(result.message.length).toBeGreaterThan(0);
          return;
        }
        expect(result.plans.length).toBeLessThanOrEqual(3);
        for (const plan of result.plans) assertInvariants(plan, input);
      }),
      { numRuns: 60, seed: 20261125 },
    );
  }, 60_000);

  it("is deterministic for identical input, pack and clock", () => {
    fc.assert(
      fc.property(tripInput, (input) => {
        expect(planTrip(input, pack, NOW)).toEqual(planTrip(input, pack, NOW));
      }),
      { numRuns: 15, seed: 7 },
    );
  }, 60_000);
});
