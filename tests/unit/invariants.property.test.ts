/**
 * Engine invariants on random trips over the built Almaty pack (PLAN.md §9, N10).
 * Whatever the input, a returned plan must satisfy every hard constraint; failures must be structured.
 */
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fitsBudget, sumParts } from "@/domain/costs";
import { sunTimes, tripDate } from "@/domain/daylight";
import { DAY_START_MINUTE, planTrip, WARNING } from "@/domain/optimizer";
import type { Plan, RegionPack, TripInput } from "@/domain/types";

const pack = JSON.parse(readFileSync("public/packs/almaty/pack.json", "utf8")) as RegionPack;
const NOW = "2026-12-05T02:00:00Z";
const bases = new Set(pack.overnightBaseIds);
const visitable = pack.pois.filter((p) => !bases.has(p.id) && (p.access === "car" || p.access === "transfer")).map((p) => p.id);
const edgeById = new Map(pack.edges.map((e) => [e.id, e]));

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
  // Budget with reserve; total is the sum of its parts.
  expect(fitsBudget(plan.cost, input)).toBe(true);
  const { total, ...parts } = plan.cost;
  expect(total).toBe(sumParts(parts));

  // Continuous road chain from start to end (return leg included).
  const edges = plan.edgeIds.map((id) => edgeById.get(id));
  expect(edges.every(Boolean)).toBe(true);
  if (edges.length > 0) {
    expect(edges[0]?.from).toBe(input.startId);
    expect(edges.at(-1)?.to).toBe(input.endId);
    edges.slice(1).forEach((e, i) => expect(e?.from).toBe(edges[i]?.to));
  }
  expect(plan.distanceM).toBe(edges.reduce((s, e) => s + (e?.distanceM ?? 0), 0));

  // Daily limit, no duplicate attractions, overnights only at bases, required stops present.
  const dayLimit = DAY_START_MINUTE + input.dailyMinutes;
  const attractions = plan.stops.filter((s) => !bases.has(s.poiId));
  expect(new Set(attractions.map((s) => s.poiId)).size).toBe(attractions.length);
  for (const s of attractions) expect(s.departureMinute).toBeLessThanOrEqual(dayLimit);
  const overnights = plan.stops.filter((s) => bases.has(s.poiId));
  expect(overnights.map((s) => s.day)).toEqual(Array.from({ length: input.days - 1 }, (_, i) => i + 1));
  for (const id of input.requiredPoiIds) expect(attractions.some((s) => s.poiId === id)).toBe(true);
  expect(attractions.length).toBeGreaterThan(0);

  // forbid: nothing reached by car after sunset.
  if (input.nightDriving === "forbid") {
    expect(plan.warnings.some((w) => w.startsWith(`${WARNING.nightDriving}:`))).toBe(false);
    for (const s of plan.stops) {
      const poi = pack.pois.find((p) => p.id === s.poiId);
      if (poi?.access === "car" && !bases.has(s.poiId)) {
        expect(s.arrivalMinute).toBeLessThanOrEqual(sunTimes(tripDate(input.startDate, s.day), poi.coordinates).sunsetMin);
      }
    }
  }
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
