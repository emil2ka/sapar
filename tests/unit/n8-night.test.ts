import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sunTimes, tripDate } from "@/domain/daylight";
import { planTrip, WARNING } from "@/domain/optimizer";
import { computeSlack } from "@/domain/slack";
import type { Plan, RegionPack, TripInput } from "@/domain/types";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";

const pack = JSON.parse(readFileSync("public/packs/almaty/pack.json", "utf8")) as RegionPack;
const base: TripInput = { ...DEMO_TRIP_INPUT, requiredPoiIds: ["charyn"] };

function best(input: TripInput): Plan {
  const r = planTrip(input, pack, DEMO_NOW);
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.plans[0];
}

/** Minutes of driving after sunset at each leg's destination, recomputed from the plan. */
function nightMinutes(plan: Plan, input: TripInput): number {
  const edge = (id: string) => pack.edges.find((e) => e.id === id);
  const poi = (id: string) => pack.pois.find((p) => p.id === id);
  let total = 0;
  for (const stop of plan.stops) {
    const leg = plan.edgeIds.map(edge).find((e) => e?.to === stop.poiId && stop.arrivalMinute >= (e?.durationMin ?? 0));
    if (!leg) continue;
    const sunset = sunTimes(tripDate(input.startDate, stop.day), poi(stop.poiId)!.coordinates).sunsetMin;
    total += Math.min(leg.durationMin, Math.max(0, stop.arrivalMinute - sunset));
  }
  return total;
}

describe("N8: night driving", () => {
  it("allow keeps the old behaviour and flags night legs", () => {
    const plan = best({ ...base, nightDriving: "allow" });
    expect(nightMinutes(plan, base)).toBeGreaterThan(0); // known: Charyn → base after a 16:09 sunset
    expect(plan.warnings.some((w) => w.startsWith(`${WARNING.nightDriving}:`))).toBe(true);
  });

  it("avoid drives less in the dark than allow", () => {
    const allow = best({ ...base, nightDriving: "allow" });
    const avoid = best({ ...base, nightDriving: "avoid" });
    expect(nightMinutes(avoid, base)).toBeLessThan(nightMinutes(allow, base));
  });

  it("forbid never arrives anywhere after sunset, so daylight slack is never negative", () => {
    const input = { ...base, nightDriving: "forbid" as const };
    const r = planTrip(input, pack, DEMO_NOW);
    if (!r.ok) {
      expect(r.code).toBe("infeasible"); // acceptable: honest failure, never a night route
      return;
    }
    for (const plan of r.plans) {
      expect(nightMinutes(plan, input)).toBe(0);
      expect(plan.warnings.some((w) => w.startsWith(`${WARNING.nightDriving}:`))).toBe(false);
      for (const s of computeSlack(plan, input, pack)) expect(s.slackMin).toBeGreaterThanOrEqual(0);
    }
  });

  it("defaults to avoid when nightDriving is not set", () => {
    const { nightDriving: _, ...noSetting } = base;
    void _;
    expect(best(noSetting)).toEqual(best({ ...base, nightDriving: "avoid" }));
  });
});
