import type { ExpenseCategory } from "@/domain/replan";
import type { TripMessages } from "@/i18n/trip";
import { isExpenseCategory } from "./trip-budget";

const KEY = {
  fuel: "catFuel",
  food: "catFood",
  lodging: "catLodging",
  fees: "catFees",
  transfer: "catTransfer",
  other: "catOther",
} as const satisfies Record<ExpenseCategory, keyof TripMessages>;

/** Categories the core does not know are counted as "other", so they are named that way. */
export function categoryLabel(category: string, t: TripMessages): string {
  return t[KEY[isExpenseCategory(category) ? category : "other"]];
}
