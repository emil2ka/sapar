/** Which light a scene is shown in. Pure: the sun comes from the domain. */
import { sunPosition } from "@/domain/daylight";

export type ScenePhase = "dawn" | "day" | "dusk" | "night";

/** Almaty. The region is small enough for one answer. */
export const REGION_CENTRE: readonly [number, number] = [76.94573, 43.23639];

/** Below this the sky is dark; above the second one the light is plain daylight. Degrees. */
const DARK_BELOW = -5;
const LOW_SUN_BELOW = 8;

export function phaseAt(date: string, minute: number, at: readonly [number, number] = REGION_CENTRE): ScenePhase {
  const { altitudeDeg } = sunPosition(date, minute, at);
  if (altitudeDeg < DARK_BELOW) return "night";
  if (altitudeDeg >= LOW_SUN_BELOW) return "day";
  return minute < 12 * 60 ? "dawn" : "dusk";
}

/** Local date and minute in Almaty (UTC+5 since 2024-03-01), independent of the device time zone. */
export function almatyNow(epochMs: number): { date: string; minute: number } {
  const local = new Date(epochMs + 5 * 3_600_000);
  return { date: local.toISOString().slice(0, 10), minute: local.getUTCHours() * 60 + local.getUTCMinutes() };
}
