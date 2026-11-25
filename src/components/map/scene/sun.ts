/**
 * The sun of the map. One place: the formulas are the domain's (`src/domain/daylight.ts`), the same the planner uses for its
 * night-driving rule, so the picture and the plan never disagree. A ridge hides the sun earlier than computed.
 */
import { tripDate } from "@/domain/daylight";

export { sunPosition, sunTimes } from "@/domain/daylight";

/** Local date `days` after `date`. */
export function addDays(date: string, days: number): string {
  return tripDate(date, days + 1);
}
