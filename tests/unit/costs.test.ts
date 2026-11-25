import { describe, expect, it } from "vitest";
import { buildCostBreakdown, fitsBudget, fixedTripCostsKzt, fuelCostKzt, nightsFor, poiFeeKzt } from "@/domain/costs";
import { DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";

describe("cost model (T07)", () => {
  it("computes fuel from distance, consumption and price", () => {
    // 100 km at 9 L/100 km and 300 KZT/L = 9 L * 300 = 2700 KZT
    expect(fuelCostKzt(100_000, { consumptionLPer100Km: 9, fuelPriceKztPerL: 300 })).toBeCloseTo(2700, 6);
  });

  it("charges fees per person plus fixed, and returns null when any part is unknown", () => {
    expect(poiFeeKzt({ feePerPersonKzt: 1500, fixedFeeKzt: 500 }, 3)).toBe(5000);
    expect(poiFeeKzt({ feePerPersonKzt: null, fixedFeeKzt: 0 }, 2)).toBeNull();
    expect(poiFeeKzt({ feePerPersonKzt: 0, fixedFeeKzt: null }, 2)).toBeNull();
  });

  it("scales food with people and days, lodging with nights", () => {
    expect(nightsFor(1)).toBe(0);
    expect(nightsFor(3)).toBe(2);
    expect(fixedTripCostsKzt({ people: 2, days: 3, foodPerPersonDayKzt: 6000, lodgingPerGroupNightKzt: 15000 })).toEqual({
      food: 36_000,
      lodging: 30_000,
    });
    expect(fixedTripCostsKzt({ people: 4, days: 1, foodPerPersonDayKzt: 5000, lodgingPerGroupNightKzt: 15000 })).toEqual({
      food: 20_000,
      lodging: 0,
    });
  });

  it("builds an integer breakdown whose total is the sum of rounded parts", () => {
    const cost = buildCostBreakdown({ distanceM: 613_428, feesKzt: 6000, input: DEMO_TRIP_INPUT });
    // 613.428 km * 0.09 L/km * 300 = 16562.556 → 16563
    expect(cost).toEqual({ fuel: 16_563, food: 36_000, lodging: 30_000, fees: 6000, transfer: 0, other: 0, total: 88_563 });
    expect(Object.values(cost).every(Number.isInteger)).toBe(true);
  });

  it("treats the reserve as unspent allocation that must still fit the budget", () => {
    const input = { budgetKzt: 100_000, reserveKzt: 10_000 };
    expect(fitsBudget({ total: 90_000 }, input)).toBe(true);
    expect(fitsBudget({ total: 90_001 }, input)).toBe(false);
  });
});
