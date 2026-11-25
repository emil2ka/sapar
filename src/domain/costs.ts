/**
 * Cost model (AGENTS.md §8.2). Pure functions; integer KZT on output.
 *
 * MVP simplifications (documented in docs/STATUS.md):
 * - nights = days − 1, lodging charged for every night regardless of where it is spent;
 * - transfer = 0 because car plans exclude non-car POIs;
 * - reserve is NOT an expense; feasibility is total + reserve ≤ budget.
 */
import type { CostBreakdown, POI, TripInput } from "./types";

type FuelInput = Pick<TripInput, "consumptionLPer100Km" | "fuelPriceKztPerL">;

/** Unrounded fuel cost for a driven distance. Round only when building the breakdown. */
export function fuelCostKzt(distanceM: number, input: FuelInput): number {
  return (distanceM / 1000) * (input.consumptionLPer100Km / 100) * input.fuelPriceKztPerL;
}

/** Entry fee for the whole group, or null when any part of the price is unknown. */
export function poiFeeKzt(poi: Pick<POI, "feePerPersonKzt" | "fixedFeeKzt">, people: number): number | null {
  if (poi.feePerPersonKzt === null || poi.fixedFeeKzt === null) return null;
  return poi.feePerPersonKzt * people + poi.fixedFeeKzt;
}

export function nightsFor(days: number): number {
  return Math.max(0, days - 1);
}

/** Costs that do not depend on the route: food and lodging. */
export function fixedTripCostsKzt(
  input: Pick<TripInput, "people" | "days" | "foodPerPersonDayKzt" | "lodgingPerGroupNightKzt">,
): { food: number; lodging: number } {
  return {
    food: input.people * input.days * input.foodPerPersonDayKzt,
    lodging: nightsFor(input.days) * input.lodgingPerGroupNightKzt,
  };
}

export function buildCostBreakdown(args: {
  distanceM: number;
  feesKzt: number;
  input: TripInput;
  transferKzt?: number;
  otherKzt?: number;
}): CostBreakdown {
  const { food, lodging } = fixedTripCostsKzt(args.input);
  const parts = {
    fuel: Math.round(fuelCostKzt(args.distanceM, args.input)),
    food: Math.round(food),
    lodging: Math.round(lodging),
    fees: Math.round(args.feesKzt),
    transfer: Math.round(args.transferKzt ?? 0),
    other: Math.round(args.otherKzt ?? 0),
  };
  const total = parts.fuel + parts.food + parts.lodging + parts.fees + parts.transfer + parts.other;
  return { ...parts, total };
}

/** Hard budget constraint: planned expenses plus reserve must fit the budget. */
export function fitsBudget(cost: Pick<CostBreakdown, "total">, input: Pick<TripInput, "budgetKzt" | "reserveKzt">): boolean {
  return cost.total + input.reserveKzt <= input.budgetKzt;
}
