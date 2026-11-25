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

/** Unrounded KZT per category. */
export type CostParts = Omit<CostBreakdown, "total">;

export const ZERO_COST: CostParts = { fuel: 0, food: 0, lodging: 0, fees: 0, transfer: 0, other: 0 };

export function sumParts(parts: CostParts): number {
  return parts.fuel + parts.food + parts.lodging + parts.fees + parts.transfer + parts.other;
}

/** Round each category, then total = sum of rounded categories. */
export function roundBreakdown(parts: CostParts): CostBreakdown {
  const rounded: CostParts = {
    fuel: Math.round(parts.fuel),
    food: Math.round(parts.food),
    lodging: Math.round(parts.lodging),
    fees: Math.round(parts.fees),
    transfer: Math.round(parts.transfer),
    other: Math.round(parts.other),
  };
  return { ...rounded, total: sumParts(rounded) };
}

/**
 * Committed costs (food/lodging for a fresh plan; elapsed + future fixed on replan)
 * plus the fuel and fees of a searched route suffix.
 */
export function composeBreakdown(
  committed: CostParts,
  suffix: { distanceM: number; feesKzt: number; fuelCreditKzt?: number; transferKzt?: number },
  input: FuelInput,
): CostBreakdown {
  return roundBreakdown({
    ...committed,
    fuel: committed.fuel + suffixFuelKzt(suffix.distanceM, input, suffix.fuelCreditKzt ?? 0),
    fees: committed.fees + suffix.feesKzt,
    transfer: committed.transfer + (suffix.transferKzt ?? 0),
  });
}

/** Fuel still to buy for a suffix, after fuel already in the tank (prepaid liters) is used up. */
export function suffixFuelKzt(distanceM: number, input: FuelInput, fuelCreditKzt: number): number {
  return Math.max(0, fuelCostKzt(distanceM, input) - fuelCreditKzt);
}

/** Full-trip breakdown for a fresh plan. */
export function buildCostBreakdown(args: {
  distanceM: number;
  feesKzt: number;
  input: TripInput;
  transferKzt?: number;
  otherKzt?: number;
}): CostBreakdown {
  const { food, lodging } = fixedTripCostsKzt(args.input);
  return composeBreakdown(
    { ...ZERO_COST, food, lodging, transfer: args.transferKzt ?? 0, other: args.otherKzt ?? 0 },
    { distanceM: args.distanceM, feesKzt: args.feesKzt },
    args.input,
  );
}

/** Group cost of a POI's transfer (e.g. jeep from Saty), 0 when the POI has none. */
export function transferCostKzt(poi: Pick<POI, "transfer">, people: number): number {
  return poi.transfer ? poi.transfer.priceKzt * people : 0;
}

/** Where a vehicle actually goes for a POI: the transfer's departure point, or the POI itself. */
export function routeNodeOf(poi: Pick<POI, "id" | "transfer"> | undefined, fallbackId: string): string {
  return poi?.transfer?.fromPoiId ?? fallbackId;
}

/** Hard budget constraint: planned expenses plus reserve must fit the budget. */
export function fitsBudget(cost: Pick<CostBreakdown, "total">, input: Pick<TripInput, "budgetKzt" | "reserveKzt">): boolean {
  return cost.total + input.reserveKzt <= input.budgetKzt;
}
