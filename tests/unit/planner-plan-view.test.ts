import { describe, expect, it } from "vitest";
import { buildTimeline, formatTripDate, groupWarnings, visitCount } from "@/components/planner/plan-view";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import { planAllProfiles } from "@/domain/planner";
import { DAY_START_MINUTE } from "@/domain/optimizer";
import type { Plan, TripInput } from "@/domain/types";

const edge = (id: string) => {
  const found = DEMO_PACK.edges.find((e) => e.id === id);
  if (!found) throw new Error(`no edge ${id}`);
  return found;
};

function plan(patch: Pick<Plan, "stops" | "edgeIds">): Plan {
  return {
    id: "plan-test",
    revision: 0,
    cost: { fuel: 0, food: 0, lodging: 0, fees: 0, transfer: 0, other: 0, total: 0 },
    driveMinutes: 0,
    distanceM: 0,
    score: 0,
    warnings: [],
    packVersion: DEMO_PACK.version,
    ...patch,
  };
}

/** Day 1: Almaty → Charyn → Saty (night). Day 2: idle in Saty. Day 3: Saty → Almaty. */
const THREE_DAYS = plan({
  stops: [
    { poiId: "charyn", day: 1, arrivalMinute: 696, departureMinute: 846, status: "planned" },
    { poiId: "saty", day: 1, arrivalMinute: 1039, departureMinute: 1920, status: "planned" },
    { poiId: "saty", day: 2, arrivalMinute: 480, departureMinute: 1920, status: "planned" },
  ],
  edgeIds: ["almaty__charyn", "charyn__saty", "saty__almaty"],
});

describe("buildTimeline", () => {
  it("attaches each road to the stop it leads to and adds the way home", () => {
    const [first, second, third] = buildTimeline(THREE_DAYS, DEMO_TRIP_INPUT, DEMO_PACK);

    expect(first.startPoiId).toBe("almaty");
    expect(first.idle).toBe(false);
    expect(first.items.map((item) => [item.kind, item.poiId, item.leg?.durationMin])).toEqual([
      ["visit", "charyn", edge("almaty__charyn").durationMin],
      ["overnight", "saty", edge("charyn__saty").durationMin],
    ]);

    expect(second).toMatchObject({ startPoiId: "saty", idle: true });

    const home = edge("saty__almaty");
    expect(third).toMatchObject({ startPoiId: "saty", idle: false });
    expect(third.items).toEqual([
      {
        kind: "finish",
        poiId: "almaty",
        arrivalMinute: DAY_START_MINUTE + home.durationMin,
        leg: { distanceM: home.distanceM, durationMin: home.durationMin },
      },
    ]);
  });

  it("counts the way home from the last visit of the last day", () => {
    const input: TripInput = { ...DEMO_TRIP_INPUT, days: 1 };
    const oneDay = plan({
      stops: [{ poiId: "charyn", day: 1, arrivalMinute: 696, departureMinute: 846, status: "planned" }],
      edgeIds: ["almaty__charyn", "charyn__almaty"],
    });
    const finish = buildTimeline(oneDay, input, DEMO_PACK)[0].items.at(-1);
    expect(finish).toMatchObject({ kind: "finish", arrivalMinute: 846 + edge("charyn__almaty").durationMin });
  });

  it("gives no road and no arrival time when the plan's edge is not the one expected", () => {
    const input: TripInput = { ...DEMO_TRIP_INPUT, days: 1 };
    const broken = plan({ stops: [], edgeIds: ["charyn__saty"] });
    const items = buildTimeline(broken, { ...input, endId: "kolsai-1" }, DEMO_PACK)[0].items;
    expect(items).toEqual([{ kind: "finish", poiId: "kolsai-1", arrivalMinute: null, leg: null }]);
  });

  it("uses every edge of a really computed plan exactly once", () => {
    const entries = planAllProfiles({ ...DEMO_TRIP_INPUT, requiredPoiIds: ["charyn"] }, DEMO_PACK, DEMO_NOW);
    const plans = entries.flatMap(({ result }) => (result.ok ? result.plans : []));
    expect(plans.length).toBeGreaterThan(0);
    for (const computed of plans) {
      const days = buildTimeline(computed, DEMO_TRIP_INPUT, DEMO_PACK);
      const legs = days.flatMap((day) => day.items.flatMap((item) => (item.leg ? [item.leg] : [])));
      expect(legs).toHaveLength(computed.edgeIds.length);
      expect(legs.reduce((sum, leg) => sum + leg.distanceM, 0)).toBe(computed.distanceM);
      expect(legs.reduce((sum, leg) => sum + leg.durationMin, 0)).toBe(computed.driveMinutes);
      expect(days).toHaveLength(DEMO_TRIP_INPUT.days);
      expect(days.at(-1)?.items.at(-1)).toMatchObject({ kind: "finish", poiId: DEMO_TRIP_INPUT.endId });
    }
  });
});

describe("visitCount", () => {
  it("counts attractions, not nights", () => {
    expect(visitCount(THREE_DAYS, DEMO_PACK)).toBe(1);
  });
});

describe("groupWarnings", () => {
  it("groups codes, separates roads from places and puts the most important first", () => {
    expect(
      groupWarnings([
        "demo_data:almaty",
        "opening_hours_unknown:charyn",
        "opening_hours_unknown:kolsai-1",
        "opening_hours_unknown:charyn",
        "unverified_closure:kolsai-1",
        "unverified_closure:almaty__charyn",
      ]),
    ).toEqual([
      { code: "unverified_closure", poiIds: ["kolsai-1"], edges: [{ from: "almaty", to: "charyn" }] },
      { code: "opening_hours_unknown", poiIds: ["charyn", "kolsai-1"] },
      { code: "demo_data" },
    ]);
  });

  it("reads every code the engine writes, so none reaches the screen as a raw code", () => {
    expect(
      groupWarnings([
        "night_driving:2",
        "night_driving:1",
        "night_driving:2",
        "transfer_estimate:kaindy",
        "wait_reported:charyn",
        "price_reported:charyn",
        "over_daily_limit:almaty",
        "over_budget:almaty",
      ]),
    ).toEqual([
      { code: "over_budget" },
      { code: "over_daily_limit" },
      { code: "night_driving", days: [1, 2] },
      { code: "wait_reported", poiIds: ["charyn"] },
      { code: "price_reported", poiIds: ["charyn"] },
      { code: "transfer_estimate", poiIds: ["kaindy"] },
    ]);
  });

  it("keeps a code it does not know", () => {
    expect(groupWarnings(["odd", "night_driving:x"])).toEqual([
      { code: "other", raw: "odd" },
      { code: "other", raw: "night_driving:x" },
    ]);
    expect(groupWarnings([])).toEqual([]);
  });
});

describe("formatTripDate", () => {
  it("adds trip days across a month end and does not shift with the time zone", () => {
    expect(formatTripDate("2026-11-30", 1, "ru")).toContain("30");
    expect(formatTripDate("2026-11-30", 2, "ru")).toMatch(/1.*декабр/);
    expect(formatTripDate("2026-12-05", 1, "kk")).toContain("5");
  });
});
