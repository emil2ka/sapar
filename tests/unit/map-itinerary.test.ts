import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildItinerary, isOvernight } from "@/components/map/itinerary";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import { planAllProfiles } from "@/domain/optimizer";
import { validatePack } from "@/domain/pack";
import type { Edge, Stop } from "@/domain/types";

const edge = (from: string, to: string): Edge => ({
  id: `${from}__${to}`,
  from,
  to,
  distanceM: 10_000,
  durationMin: 15,
  geometryId: `${from}__${to}`,
  accessible: true,
  provenance: { source: "demo", observedAt: "2026-11-25T00:00:00Z" },
});
const visit = (poiId: string, day: number, status: Stop["status"] = "planned"): Stop => ({
  poiId,
  day,
  arrivalMinute: 600,
  departureMinute: 660,
  status,
});
const night = (poiId: string, day: number): Stop => ({
  poiId,
  day,
  arrivalMinute: 1080,
  departureMinute: 1440 + 480,
  status: "planned",
});
const outline = (itinerary: ReturnType<typeof buildItinerary>) =>
  itinerary.days.map((day) => [
    day.day,
    day.items.map((item) => (item.kind === "leg" ? item.leg.edge.id : item.stop.poiId)),
  ]);

describe("buildItinerary", () => {
  it("gives each leg the day of the stop it leads to, and the way home the last day", () => {
    const edges = [edge("home", "a"), edge("a", "base"), edge("base", "b"), edge("b", "home")];
    const itinerary = buildItinerary(
      { stops: [visit("a", 1), night("base", 1), visit("b", 2)], edgeIds: edges.map((e) => e.id) },
      edges,
    );
    expect(outline(itinerary)).toEqual([
      [1, ["home__a", "a", "a__base", "base"]],
      [2, ["base__b", "b", "b__home"]],
    ]);
    expect(itinerary.days[0]).toMatchObject({ distanceM: 20_000, driveMinutes: 30 });
    expect(itinerary).toMatchObject({ startId: "home", endId: "home", unknownEdgeIds: [] });
  });

  it("handles nights spent where the traveler already is (no leg)", () => {
    const edges = [edge("home", "a"), edge("a", "home")];
    const itinerary = buildItinerary(
      { stops: [night("home", 1), night("home", 2), visit("a", 3)], edgeIds: edges.map((e) => e.id) },
      edges,
    );
    expect(outline(itinerary)).toEqual([
      [1, ["home"]],
      [2, ["home"]],
      [3, ["home__a", "a", "a__home"]],
    ]);
  });

  it("drives home on the day after the last night", () => {
    const edges = [edge("home", "a"), edge("a", "base"), edge("base", "home")];
    const itinerary = buildItinerary(
      { stops: [visit("a", 1), night("base", 1), night("base", 2)], edgeIds: edges.map((e) => e.id) },
      edges,
    );
    expect(itinerary.legs.map((leg) => leg.day)).toEqual([1, 1, 3]);
  });

  it("keeps skipped stops that have no leg", () => {
    const edges = [edge("home", "a"), edge("a", "c"), edge("c", "home")];
    const itinerary = buildItinerary(
      { stops: [visit("a", 1, "visited"), visit("b", 1, "skipped"), visit("c", 1)], edgeIds: edges.map((e) => e.id) },
      edges,
    );
    expect(outline(itinerary)).toEqual([[1, ["home__a", "a", "b", "a__c", "c", "c__home"]]]);
  });

  it("reports edges the pack does not have instead of inventing them", () => {
    const itinerary = buildItinerary({ stops: [visit("a", 1)], edgeIds: ["home__a", "a__gone"] }, [edge("home", "a")]);
    expect(itinerary.unknownEdgeIds).toEqual(["a__gone"]);
    expect(itinerary.legs.map((leg) => leg.edge.id)).toEqual(["home__a"]);
  });

  it("covers every stop and leg of real plans", () => {
    const file = path.resolve(import.meta.dirname, "../../public/packs/almaty/pack.json");
    const checked = validatePack(JSON.parse(readFileSync(file, "utf8")));
    if (!checked.ok) throw new Error(checked.issues[0]);
    const { pack } = checked;
    const plans = [DEMO_TRIP_INPUT, { ...DEMO_TRIP_INPUT, requiredPoiIds: ["charyn"] }]
      .flatMap((input) => planAllProfiles(input, pack, DEMO_NOW))
      .flatMap(({ result }) => (result.ok ? result.plans : []));
    expect(plans.length).toBeGreaterThan(0);

    for (const plan of plans) {
      const itinerary = buildItinerary(plan, pack.edges);
      expect(itinerary.unknownEdgeIds).toEqual([]);
      expect(itinerary.legs.map((leg) => leg.edge.id)).toEqual(plan.edgeIds);
      expect(itinerary.days.reduce((sum, day) => sum + day.distanceM, 0)).toBe(plan.distanceM);
      expect(itinerary.days.reduce((sum, day) => sum + day.driveMinutes, 0)).toBe(plan.driveMinutes);
      const stops = itinerary.days.flatMap((day) =>
        day.items.flatMap((item) => (item.kind === "stop" ? [item.stop] : [])),
      );
      expect(stops).toEqual(plan.stops);
      const legDays = itinerary.legs.map((leg) => leg.day);
      expect(legDays).toEqual([...legDays].sort((a, b) => a - b));
      expect(Math.max(...legDays)).toBeLessThanOrEqual(DEMO_TRIP_INPUT.days);
      expect(itinerary.startId).toBe(DEMO_TRIP_INPUT.startId);
      expect(itinerary.endId).toBe(DEMO_TRIP_INPUT.endId);
    }
  });
});

describe("isOvernight", () => {
  it("recognises a departure on the next morning", () => {
    expect(isOvernight(night("base", 1))).toBe(true);
    expect(isOvernight(visit("a", 1))).toBe(false);
  });
});
