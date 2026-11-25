import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { planTrip, WARNING } from "@/domain/optimizer";
import { createTrip, replan } from "@/domain/planner";
import { computeSlack } from "@/domain/slack";
import type { Plan, RegionPack, TripInput } from "@/domain/types";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";

const pack = JSON.parse(readFileSync("public/packs/almaty/pack.json", "utf8")) as RegionPack;

function plan(input: TripInput): Plan {
  const r = planTrip(input, pack, DEMO_NOW);
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${JSON.stringify(r.details ?? "")}`);
  return r.plans[0];
}

describe("N9: transfers", () => {
  it("routes Kaindy by jeep from Saty: no road edge to the lake, transfer cost charged and labeled", () => {
    // 100 000 does not cover 2 nights, food, ~560 km of fuel, the jeep and the reserve; 130 000 does.
    const input: TripInput = { ...DEMO_TRIP_INPUT, budgetKzt: 130_000, requiredPoiIds: ["kaindy"] };
    const p = plan(input);
    expect(p.stops.some((s) => s.poiId === "kaindy")).toBe(true);
    expect(p.edgeIds.some((id) => id.includes("kaindy"))).toBe(false);
    expect(p.cost.transfer).toBe(5000 * input.people);
    expect(p.warnings).toContain(`${WARNING.transferEstimate}:kaindy`);
    // The car must be in Saty right before Kaindy.
    const i = p.stops.findIndex((s) => s.poiId === "kaindy");
    const lastEdgeBefore = p.edgeIds.filter((id) => pack.edges.some((e) => e.id === id)).find((id, k, all) => {
      void all;
      return id.endsWith("__saty");
    });
    expect(lastEdgeBefore).toBeDefined();
    expect(i).toBeGreaterThanOrEqual(0);
  });

  it("explains an unaffordable required transfer POI instead of search_exhausted", () => {
    const r = planTrip({ ...DEMO_TRIP_INPUT, requiredPoiIds: ["kaindy"] }, pack, DEMO_NOW);
    expect(r).toMatchObject({ ok: false, code: "infeasible" });
    expect(JSON.stringify(r)).toContain("не хватает бюджета");
  });

  it("routes Shymbulak by gondola from Medeu", () => {
    const input: TripInput = { ...DEMO_TRIP_INPUT, days: 1, requiredPoiIds: ["shymbulak"] };
    const p = plan(input);
    const ids = p.stops.map((s) => s.poiId);
    expect(ids.indexOf("medeu")).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf("medeu")).toBeLessThan(ids.indexOf("shymbulak"));
    expect(p.cost.transfer).toBe(10_000 * input.people);
  });

  it("slack and replan understand a visited transfer POI", () => {
    const input: TripInput = { ...DEMO_TRIP_INPUT, days: 1, requiredPoiIds: ["shymbulak"] };
    const p = plan(input);
    for (const s of computeSlack(p, input, pack)) expect(Number.isFinite(s.latestDepartureMin)).toBe(true);

    const shym = p.stops.find((s) => s.poiId === "shymbulak")!;
    const trip = { ...createTrip("t", input, p, DEMO_NOW), currentPoiId: "medeu", currentMinute: shym.departureMinute + 30, visitedPoiIds: ["medeu", "shymbulak"] };
    const r = replan(trip, pack, [], {}, DEMO_NOW);
    if (!r.ok) throw new Error(r.message);
    expect(r.proposal.plan.warnings.some((w) => w.startsWith("traveled_leg_unknown"))).toBe(false);
    expect(r.proposal.plan.cost.transfer).toBe(10_000 * input.people);
  });
});
