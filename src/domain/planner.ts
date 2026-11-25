/** Public entry point for the UI: the PlannerPort from INTEGRATION.md §2 plus trip helpers. */
import type { PlannerPort } from "./contracts";
import { DAY_START_MINUTE, planTrip } from "./optimizer";
import { acceptProposal, replan } from "./replan";
import type { Plan, Trip, TripInput } from "./types";

export const planner: PlannerPort = { planTrip, replan, acceptProposal };

/** New trip from a selected plan: traveler at the start, day 1, 08:00, nothing visited or spent. */
export function createTrip(id: string, input: TripInput, plan: Plan, now: string): Trip {
  return {
    id,
    input,
    activePlan: plan,
    previousPlans: [],
    currentPoiId: input.startId,
    currentDay: 1,
    currentMinute: DAY_START_MINUTE,
    visitedPoiIds: [],
    expenses: [],
    updatedAt: now,
  };
}

export { planAllProfiles, planTrip } from "./optimizer";
export { acceptProposal, replan, tripFingerprint, EXPENSE_CATEGORIES } from "./replan";
