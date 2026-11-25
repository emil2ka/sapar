/** Turns a planner Failure into a typed reason the UI can word in any language. Pure. */
import { z } from "zod";
import type { Failure } from "@/domain/contracts";
import { sumParts } from "@/domain/costs";

export type RequiredBlock = "excluded" | "base" | "closed" | "no_car_access" | "fee_unknown" | "no_road" | "unknown";

export type FailureReason =
  | { kind: "required_unavailable"; places: { poiId: string; block: RequiredBlock }[] }
  | {
      kind: "budget_below_fixed_costs";
      foodKzt: number;
      lodgingKzt: number;
      reserveKzt: number;
      budgetKzt: number;
      shortfallKzt: number;
    }
  | { kind: "no_road"; fromId: string; endId: string }
  | { kind: "no_combination" }
  | { kind: "search_limit" }
  | { kind: "unknown_places"; poiIds: string[] }
  | { kind: "invalid_fields"; fields: string[] }
  | { kind: "invalid_pack" }
  /** `message` is the core's own Russian text: shown as is in Russian, left out elsewhere. */
  | { kind: "other"; message: string };

const RequiredDetails = z.object({ required: z.array(z.object({ id: z.string(), reason: z.string() })).min(1) });
/** Not CostBreakdownSchema: committed parts are not rounded to whole tenge yet. */
const CommittedParts = z.object({
  fuel: z.number(),
  food: z.number(),
  lodging: z.number(),
  fees: z.number(),
  transfer: z.number(),
  other: z.number(),
});
const BudgetDetails = z.object({ committed: CommittedParts, reserveKzt: z.number(), budgetKzt: z.number() });
const RoadDetails = z.object({ from: z.string(), endId: z.string() });
const SearchDetails = z.object({ expansions: z.number() });
const UnknownPlaces = z.object({ poiIds: z.array(z.string()).min(1) });
const ZodIssues = z.array(z.object({ path: z.array(z.union([z.string(), z.number()])) })).min(1);
const PackIssues = z.array(z.string()).min(1);

/** The core words these reasons in Russian; codes are requested from B (see the hand-over note). */
const REQUIRED_BLOCK: Record<string, RequiredBlock> = {
  "уже посещено, пропущено или исключено": "excluded",
  "это база, текущая точка или старт/финиш": "base",
  "закрыто (подтверждено)": "closed",
  "нет подтверждённого доступа на автомобиле": "no_car_access",
  "неизвестна стоимость входа": "fee_unknown",
  "нет доступных дорог": "no_road",
};

export function failureReason(failure: Failure): FailureReason {
  const { details } = failure;
  if (failure.code === "search_exhausted") return { kind: "search_limit" };

  if (failure.code === "invalid_input") {
    const issues = ZodIssues.safeParse(details);
    if (issues.success) {
      return { kind: "invalid_fields", fields: [...new Set(issues.data.map((issue) => String(issue.path[0] ?? "")))] };
    }
    const unknown = UnknownPlaces.safeParse(details);
    if (unknown.success) return { kind: "unknown_places", poiIds: unknown.data.poiIds };
    if (PackIssues.safeParse(details).success) return { kind: "invalid_pack" };
    return { kind: "other", message: failure.message };
  }

  if (failure.code === "infeasible") {
    const required = RequiredDetails.safeParse(details);
    if (required.success) {
      return {
        kind: "required_unavailable",
        places: required.data.required.map(({ id, reason }) => ({ poiId: id, block: REQUIRED_BLOCK[reason] ?? "unknown" })),
      };
    }
    const budget = BudgetDetails.safeParse(details);
    if (budget.success) {
      const { committed, reserveKzt, budgetKzt } = budget.data;
      return {
        kind: "budget_below_fixed_costs",
        foodKzt: Math.round(committed.food),
        lodgingKzt: Math.round(committed.lodging),
        reserveKzt,
        budgetKzt,
        shortfallKzt: Math.round(sumParts(committed)) + reserveKzt - budgetKzt,
      };
    }
    const road = RoadDetails.safeParse(details);
    if (road.success) return { kind: "no_road", fromId: road.data.from, endId: road.data.endId };
    if (SearchDetails.safeParse(details).success) return { kind: "no_combination" };
  }
  return { kind: "other", message: failure.message };
}

/** True when every profile failed for exactly the same reason, so it is said once instead of three times. */
export function sharedFailure(failures: readonly Failure[]): Failure | null {
  const [first, ...rest] = failures;
  if (first === undefined) return null;
  const key = (failure: Failure) => JSON.stringify([failure.code, failureReason(failure)]);
  return rest.every((failure) => key(failure) === key(first)) ? first : null;
}
