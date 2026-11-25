import { describe, expect, it } from "vitest";
import { newTripId, TemporaryInMemoryTripStore } from "@/components/planner/trip-store";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import { createTrip, planTrip } from "@/domain/planner";

function demoTrip() {
  const result = planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW);
  if (!result.ok) throw new Error(result.message);
  return createTrip(newTripId(), DEMO_TRIP_INPUT, result.plans[0], DEMO_NOW);
}

describe("TemporaryInMemoryTripStore", () => {
  it("keeps a chosen trip under its id", async () => {
    const store = new TemporaryInMemoryTripStore();
    const trip = demoTrip();
    await store.save(trip);
    expect(store.trips.get(trip.id)).toEqual(trip);
  });

  it("rejects a trip that breaks the schema", async () => {
    const store = new TemporaryInMemoryTripStore();
    await expect(store.save({ ...demoTrip(), currentDay: 0 })).rejects.toThrow();
    expect(store.trips.size).toBe(0);
  });
});

describe("newTripId", () => {
  it("gives a different id every time", () => {
    const ids = Array.from({ length: 50 }, newTripId);
    expect(new Set(ids).size).toBe(50);
    expect(ids[0]).toMatch(/^trip-[0-9a-f]{32}$/);
  });
});
