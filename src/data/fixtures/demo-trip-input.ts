/**
 * DEMO trip input matching the jury scenario (AGENTS.md §13): 2 travelers, 3 days, 100 000 KZT.
 * Fuel, consumption, food and lodging values are demo assumptions, not verified prices.
 */
import type { TripInput } from "@/domain/types";

export const DEMO_TRIP_INPUT: TripInput = {
  startId: "almaty",
  endId: "almaty",
  startDate: "2026-12-05",
  days: 3,
  people: 2,
  budgetKzt: 100_000,
  reserveKzt: 10_000,
  interests: ["nature", "lake", "photo"],
  requiredPoiIds: [],
  dailyMinutes: 600,
  fuelPriceKztPerL: 300,
  consumptionLPer100Km: 9,
  foodPerPersonDayKzt: 6_000,
  lodgingPerGroupNightKzt: 15_000,
  profile: "balanced",
  // Unit tests pin routes that end after a December sunset; night-driving rules have their own tests.
  nightDriving: "allow",
};

/** Fixed clock for deterministic tests and demo reset. */
export const DEMO_NOW = "2026-12-05T02:00:00Z";
