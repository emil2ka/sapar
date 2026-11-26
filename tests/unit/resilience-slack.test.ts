import { describe, expect, it } from "vitest";
import { planDayChains, type ChainNode, type DayChain } from "@/components/resilience/engine/day-chain";
import { ALL_LIMITS, computeSlack, departureAfterVisit, latestDeparture, projectLegs } from "@/components/resilience/engine/slack";
import { DAY_START_MINUTE } from "@/domain/optimizer";
import type { RegionPack } from "@/domain/types";
import { BUILT_PACK, homeDayTrip, juryTrip, manyTrips } from "./resilience-fixtures";

const TRIPS = manyTrips();
const plain = (poiId: string, visitMinutes = 60, windows: ChainNode["windows"] = null): ChainNode => ({ poiId, stopIndex: null, visitMinutes, windows });

/** a —60→ b(visit) —60→ c, daily limit 18:00, sunset 17:00. */
function chain(visit: ChainNode = plain("b"), sunsetMin = 17 * 60): DayChain {
  const sun = { sunriseMin: 7 * 60, sunsetMin };
  return {
    day: 1,
    date: "2026-12-05",
    limitMinute: 18 * 60,
    nodes: [plain("a", 0), visit, plain("c", 0)],
    legs: [
      { from: "a", to: visit.poiId, durationMin: 60, drive: true, sun },
      { from: visit.poiId, to: "c", durationMin: 60, drive: true, sun },
    ],
  };
}

describe("latestDeparture: one chain by hand", () => {
  it("takes the sunset when it comes before the daily limit", () => {
    expect(latestDeparture(chain(), 1)).toEqual({ kind: "daylight", latestMin: 16 * 60, limitMin: 17 * 60, limitPoiId: "c" });
    expect(latestDeparture(chain(), 0)?.latestMin).toBe(14 * 60);
  });

  it("takes the daily limit when the sun sets later", () => {
    expect(latestDeparture(chain(undefined, 20 * 60), 0)).toEqual({ kind: "daily_limit", latestMin: 15 * 60, limitMin: 18 * 60, limitPoiId: "c" });
  });

  it("names sunset when both limits fall on the same minute", () => {
    expect(latestDeparture(chain(undefined, 18 * 60), 0)?.kind).toBe("daylight");
  });

  it("takes the closing time of a place ahead, and not for leaving that place", () => {
    const visit = plain("b", 60, [{ startMin: 9 * 60, endMin: 13 * 60 }]);
    expect(latestDeparture(chain(visit), 0)).toEqual({ kind: "opening_hours", latestMin: 11 * 60, limitMin: 13 * 60, limitPoiId: "b" });
    expect(latestDeparture(chain(visit), 1)?.kind).toBe("daylight");
  });

  it("uses the later window while its visit still fits before sunset", () => {
    const visit = plain("b", 60, [
      { startMin: 9 * 60, endMin: 12 * 60 },
      { startMin: 14 * 60, endMin: 19 * 60 },
    ]);
    // Leave b by 16:00 for daylight, so the visit may start at 15:00.
    expect(latestDeparture(chain(visit), 0)?.latestMin).toBe(14 * 60);
    // Sunset at 15:30 leaves no room in the afternoon window: the morning one decides.
    expect(latestDeparture(chain(visit, 15 * 60 + 30), 0)).toMatchObject({ kind: "opening_hours", latestMin: 10 * 60 });
  });

  it("says a place that is closed all day cannot be reached by any departure", () => {
    const limit = latestDeparture(chain(plain("b", 60, [])), 0);
    expect(limit?.kind).toBe("opening_hours");
    expect(limit?.latestMin).toBeLessThanOrEqual(0);
  });

  it("does not limit by unknown hours or an unknown sunset", () => {
    const dark = chain();
    dark.legs.forEach((leg) => (leg.sun = null));
    expect(latestDeparture(dark, 0)?.kind).toBe("daily_limit");
    expect(latestDeparture(chain(), 0, ["opening_hours"])).toBeNull();
  });

  it("knows nothing when a road ahead is unknown, and everything behind it does not matter", () => {
    const broken = chain();
    broken.legs[1].durationMin = null;
    expect(latestDeparture(broken, 0)).toBeNull();
    const behind = chain();
    behind.legs[0].durationMin = null;
    expect(latestDeparture(behind, 1)?.latestMin).toBe(16 * 60);
  });

  it("has no departure where nothing is driven", () => {
    const home = chain();
    home.legs.forEach((leg) => Object.assign(leg, { durationMin: 0, drive: false }));
    expect(latestDeparture(home, 0)).toBeNull();
  });

  it("waits for the opening on the way forward", () => {
    const visit = plain("b", 60, [{ startMin: 10 * 60, endMin: 19 * 60 }]);
    expect(departureAfterVisit(visit, 9 * 60)).toBe(11 * 60);
    expect(projectLegs(chain(visit), 0, 8 * 60).map((leg) => leg.arrivalMin)).toEqual([9 * 60, 12 * 60]);
  });

  it("leaving exactly at the limit ends exactly at it, one minute later misses it", () => {
    for (const kinds of [["daylight"], ["daily_limit"]] as const) {
      const limit = latestDeparture(chain(), 0, kinds);
      if (!limit) throw new Error("no limit");
      const end = (start: number) => projectLegs(chain(), 0, start).at(-1)?.arrivalMin;
      expect(end(limit.latestMin)).toBe(limit.limitMin);
      expect(end(limit.latestMin + 1)).toBeGreaterThan(limit.limitMin);
    }
  });
});

describe("computeSlack on the jury's plan", () => {
  it("is already past sunset on the road from Charyn, with five minutes of the daily limit left", () => {
    const { activePlan, input } = juryTrip();
    const charyn = computeSlack(activePlan, input, BUILT_PACK).find((row) => row.poiId === "charyn");
    expect(charyn).toEqual({ poiId: "charyn", day: 2, latestDepartureMin: 783, slackMin: -107, limitedBy: "daylight" });

    const day2 = planDayChains(activePlan, input, BUILT_PACK)[1];
    const atCharyn = day2.nodes.findIndex((node) => node.poiId === "charyn");
    expect(latestDeparture(day2, atCharyn, ["daily_limit"])?.latestMin).toBe(14 * 60 + 50 + 5);
  });

  it("counts a night on the scale of its own stop and the day after it", () => {
    const { activePlan, input } = juryTrip();
    const esik = computeSlack(activePlan, input, BUILT_PACK).find((row) => row.poiId === "esik");
    const stop = activePlan.stops.find((s) => s.poiId === "esik");
    expect(esik?.day).toBe(2);
    expect(esik?.latestDepartureMin).toBe((stop?.departureMinute ?? 0) + (esik?.slackMin ?? 0));
    expect(esik?.latestDepartureMin).toBeGreaterThan(1440);
  });

  it("skips skipped stops and has nothing to say about a day at home", () => {
    const trip = juryTrip();
    const stops = trip.activePlan.stops.map((stop) => (stop.poiId === "kok-tobe" ? { ...stop, status: "skipped" as const } : stop));
    const rows = computeSlack({ ...trip.activePlan, stops }, trip.input, BUILT_PACK);
    expect(rows.some((row) => row.poiId === "kok-tobe")).toBe(false);

    // Day 2 is spent at home: the night before it has no road to leave by.
    const home = homeDayTrip();
    const days = computeSlack(home.activePlan, home.input, BUILT_PACK).map((row) => [row.poiId, row.day]);
    expect(days).toEqual([
      ["medeu", 1],
      ["almaty", 2],
      ["kok-tobe", 3],
    ]);
  });

  it("leaves out stops whose road is missing from the pack instead of guessing it", () => {
    const { activePlan, input } = juryTrip();
    const pack: RegionPack = { ...BUILT_PACK, edges: BUILT_PACK.edges.filter((edge) => edge.id !== "charyn__esik") };
    const rows = computeSlack(activePlan, input, pack);
    expect(rows.some((row) => row.day === 2 && row.poiId === "charyn")).toBe(false);
    expect(rows.some((row) => row.day === 3 && row.poiId === "medeu")).toBe(true);
  });

  it("limits by known opening hours", () => {
    const { activePlan, input } = juryTrip();
    const allDay = Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: "09:00", end: "13:00" }));
    const pack: RegionPack = { ...BUILT_PACK, pois: BUILT_PACK.pois.map((poi) => (poi.id === "medeu" ? { ...poi, openingWindows: allDay } : poi)) };
    const kokTobe = computeSlack(activePlan, input, pack).find((row) => row.poiId === "kok-tobe");
    expect(kokTobe?.limitedBy).toBe("opening_hours");
  });
});

describe("computeSlack: properties over many trips", () => {
  it("covers a real variety of trips", () => {
    expect(TRIPS.length).toBeGreaterThan(40);
  });

  it.each(TRIPS)("$name: never larger than any of its limits, and tight", ({ trip }) => {
    for (const day of planDayChains(trip.activePlan, trip.input, BUILT_PACK)) {
      for (let node = 0; node < day.nodes.length; node += 1) {
        const all = latestDeparture(day, node);
        const single = ALL_LIMITS.flatMap((kind) => latestDeparture(day, node, [kind]) ?? []);
        if (!all) {
          expect(single).toEqual([]);
          continue;
        }
        expect(all.latestMin).toBe(Math.min(...single.map((limit) => limit.latestMin)));
        const legs = projectLegs(day, node, all.latestMin);
        // Leaving at the latest minute breaks none of the limits…
        expect(legs.every((leg) => leg.afterSunsetMin === 0)).toBe(true);
        expect(legs.at(-1)?.arrivalMin).toBeLessThanOrEqual(day.limitMinute);
        // …and a minute later breaks one.
        const late = projectLegs(day, node, all.latestMin + 1);
        expect(late.some((leg) => leg.afterSunsetMin > 0) || (late.at(-1)?.arrivalMin ?? 0) > day.limitMinute).toBe(true);
      }
    }
  });

  it.each(TRIPS)("$name: deterministic, in plan order, consistent with the planner's own daily limit", ({ trip }) => {
    const before = JSON.stringify([trip, trip.input]);
    const rows = computeSlack(trip.activePlan, trip.input, BUILT_PACK);
    expect(computeSlack(trip.activePlan, trip.input, BUILT_PACK)).toEqual(rows);
    expect(JSON.stringify([trip, trip.input])).toBe(before);

    const order = rows.map((row) =>
      trip.activePlan.stops.findIndex((stop) => stop.poiId === row.poiId && stop.day === row.day && stop.departureMinute + row.slackMin === row.latestDepartureMin),
    );
    expect(order).not.toContain(-1);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The planner keeps every day inside the limit, so only daylight can make a planned departure late.
    expect(rows.filter((row) => row.slackMin < 0).every((row) => row.limitedBy === "daylight")).toBe(true);
    for (const day of planDayChains(trip.activePlan, trip.input, BUILT_PACK)) {
      const limit = latestDeparture(day, 0, ["daily_limit"]);
      if (limit && day.day > 1) expect(limit.latestMin).toBeGreaterThanOrEqual(DAY_START_MINUTE);
    }
  });
});
