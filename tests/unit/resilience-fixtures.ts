/** Trips the resilience tests share: the built pack, all profiles, several positions and budgets. */
import { readFileSync } from "node:fs";
import { markVisited } from "@/components/trip/trip-actions";
import { currentOrNextIndex, stopStates } from "@/components/trip/trip-progress";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import { createTrip, planTrip } from "@/domain/planner";
import { RegionPackSchema } from "@/domain/schemas";
import type { Profile, RegionPack, Stop, Trip, TripInput } from "@/domain/types";

export const NOW = DEMO_NOW;
export const BUILT_PACK: RegionPack = RegionPackSchema.parse(JSON.parse(readFileSync("public/packs/almaty/pack.json", "utf8")));
export const SMALL_PACK = DEMO_PACK;

export function plannedTrip(input: Partial<TripInput> = {}, pack: RegionPack = BUILT_PACK): Trip {
  const full: TripInput = { ...DEMO_TRIP_INPUT, ...input };
  const result = planTrip(full, pack, NOW);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return createTrip("trip-1", full, result.plans[0], NOW);
}

/** The jury's plan: day 2 drives Charyn 14:50 → Esik 17:55. */
export const juryTrip = () => plannedTrip({ requiredPoiIds: ["charyn", "kolsai-1"] });

/** Spends the first night in Almaty, which is also where the trip ends. */
export const nightAtHomeTrip = () => plannedTrip({ profile: "economy", days: 3, dailyMinutes: 720, startDate: "2026-06-20" });

/**
 * Day 1 Medeu and the night at home in Almaty, day 2 nothing but that night, day 3 Kok-Tobe. The planner
 * now avoids idle days, so this shape is written out by hand, with the times of the built pack's roads.
 */
export function homeDayTrip(): Trip {
  const trip = plannedTrip({ profile: "economy" });
  const stops: Stop[] = [
    { poiId: "medeu", day: 1, arrivalMinute: 508, departureMinute: 598, status: "planned" },
    { poiId: "almaty", day: 1, arrivalMinute: 628, departureMinute: 1920, status: "planned" },
    { poiId: "almaty", day: 2, arrivalMinute: 480, departureMinute: 1920, status: "planned" },
    { poiId: "kok-tobe", day: 3, arrivalMinute: 493, departureMinute: 583, status: "planned" },
  ];
  return { ...trip, activePlan: { ...trip.activePlan, stops } };
}

/** Marks the next stop visited `times` times. */
export function advance(trip: Trip, times: number, pack: RegionPack = BUILT_PACK): Trip {
  let current = trip;
  for (let i = 0; i < times; i += 1) {
    const index = currentOrNextIndex(stopStates(current, pack));
    if (index === -1) return current;
    const result = markVisited(current, index, pack, NOW);
    if (!result.ok) throw new Error(result.code);
    current = result.trip;
  }
  return current;
}

export function withExpense(trip: Trip, category: string, amountKzt: number): Trip {
  const expense = { id: `x${trip.expenses.length}`, tripId: trip.id, category, amountKzt, createdAt: NOW };
  return { ...trip, expenses: [...trip.expenses, expense] };
}

/** Every combination the planner can answer, plus the same trips part of the way through. */
export function manyTrips(): { name: string; trip: Trip }[] {
  const trips: { name: string; trip: Trip }[] = [];
  for (const profile of ["economy", "balanced", "adventure"] as Profile[]) {
    for (const requiredPoiIds of [[], ["charyn"], ["charyn", "kolsai-1"]]) {
      for (const [days, dailyMinutes, startDate] of [
        [3, 600, "2026-12-05"],
        [3, 720, "2026-06-20"],
        [2, 660, "2026-12-30"],
        [1, 720, "2026-12-05"],
      ] as const) {
        let trip: Trip;
        try {
          trip = plannedTrip({ profile, requiredPoiIds, days, dailyMinutes, startDate });
        } catch {
          continue; // no such plan exists: nothing to test
        }
        const name = `${profile}, ${days} d, ${dailyMinutes} min, ${startDate}, [${requiredPoiIds}]`;
        for (const steps of [0, 1, 3]) trips.push({ name: `${name}, after ${steps}`, trip: advance(trip, steps) });
      }
    }
  }
  return trips;
}
