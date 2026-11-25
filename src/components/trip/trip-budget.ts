/** Budget figures for the workspace. Category sums come from the core; nothing is priced here. */
import { actualSpendByCategory, EXPENSE_CATEGORIES, type ExpenseCategory } from "@/domain/replan";
import type { Trip, TripInput } from "@/domain/types";

export type BudgetRow = { category: ExpenseCategory; plannedKzt: number; actualKzt: number };
export type BudgetSummary = {
  rows: BudgetRow[];
  budgetKzt: number;
  reserveKzt: number;
  plannedKzt: number;
  spentKzt: number;
  /** Budget minus recorded spending; includes the reserve and can be negative. */
  remainingKzt: number;
  belowReserve: boolean;
};

export function summarizeBudget(trip: Trip): BudgetSummary {
  const actual = actualSpendByCategory(trip.expenses);
  const spentKzt = spentTotal(trip);
  const remainingKzt = trip.input.budgetKzt - spentKzt;
  return {
    rows: EXPENSE_CATEGORIES.map((category) => ({
      category,
      plannedKzt: trip.activePlan.cost[category],
      actualKzt: actual[category],
    })),
    budgetKzt: trip.input.budgetKzt,
    reserveKzt: trip.input.reserveKzt,
    plannedKzt: trip.activePlan.cost.total,
    spentKzt,
    remainingKzt,
    belowReserve: remainingKzt < trip.input.reserveKzt,
  };
}

export function spentTotal(trip: Pick<Trip, "expenses">): number {
  return trip.expenses.reduce((sum, expense) => sum + expense.amountKzt, 0);
}

export type TotalBudgetResult = { ok: true; totalKzt: number } | { ok: false; code: "below_reserve" | "empty" };

/**
 * The core takes the new TOTAL budget, the traveler thinks in what is left: total = spent + left.
 * The total may not fall below the reserve (TripInputSchema).
 */
export function totalFromRemaining(
  remainingKzt: number,
  trip: Pick<Trip, "expenses"> & { input: Pick<TripInput, "reserveKzt"> },
): TotalBudgetResult {
  const totalKzt = spentTotal(trip) + remainingKzt;
  if (totalKzt <= 0) return { ok: false, code: "empty" };
  return totalKzt < trip.input.reserveKzt ? { ok: false, code: "below_reserve" } : { ok: true, totalKzt };
}

/** Whole tenge from a text field; spaces are allowed as thousands separators. Null when it is not one. */
export function parseKzt(text: string): number | null {
  const compact = text.replace(/[\s  ]/g, "");
  return /^\d{1,9}$/.test(compact) ? Number(compact) : null;
}

export function isExpenseCategory(value: string): value is ExpenseCategory {
  return (EXPENSE_CATEGORIES as readonly string[]).includes(value);
}
