import { describe, expect, it } from "vitest";
import { departureView, isFinished, plannedDarkLegs, referenceTime, SHORT_RESERVE_MIN, upcoming, type DepartureView } from "@/components/resilience/departure";
import { setPosition } from "@/components/trip/trip-actions";
import type { RegionPack, Trip } from "@/domain/types";
import { advance, BUILT_PACK, juryTrip, manyTrips, NOW, plannedTrip } from "./resilience-fixtures";

/** Not a day of the trip, so the time set in the trip counts. */
const ELSEWHEN = "2026-11-25T10:00:00Z";
const TRIP = juryTrip();

function ready(trip: Trip, now = ELSEWHEN, pack: RegionPack = BUILT_PACK): Extract<DepartureView, { kind: "ready" }> {
  const view = departureView(trip, pack, now);
  if (view.kind !== "ready") throw new Error(view.kind);
  return view;
}

function at(trip: Trip, currentPoiId: string, currentDay: number, currentMinute: number): Trip {
  const result = setPosition(trip, { currentPoiId, currentDay, currentMinute }, BUILT_PACK, NOW);
  if (!result.ok) throw new Error(result.code);
  return result.trip;
}

describe("departureView on the jury's plan", () => {
  it("says at the start that daylight is missed and which limit still can be met", () => {
    const view = ready(TRIP);
    expect(view).toMatchObject({ day: 1, state: "late", headline: "daylight", reference: { source: "trip", minute: 480 } });
    expect(view.current).toMatchObject({ poiId: "almaty", leaveBy: { kind: "daily_limit", latestMin: 546 }, reserveMin: 66 });
    expect(view.current.missed).toMatchObject([{ kind: "daylight", limitPoiId: "saty", arrivalMin: 1014, byMin: 42 }]);
    expect(view.next).toMatchObject({ poiId: "black-canyon", expectedMin: 717, reserveMin: 66 });
    expect(view.laterDark).toMatchObject([{ day: 2, from: "charyn", to: "esik", departureMin: 890, arrivalMin: 1075, sunsetMin: 968, afterSunsetMin: 107 }]);
  });

  it("at Charyn on day 2: five minutes to the daily limit, 107 minutes after sunset", () => {
    const view = ready(at(advance(TRIP, 3), "charyn", 2, 740));
    expect(view.current).toMatchObject({ poiId: "charyn", expectedMin: 890, leaveBy: { kind: "daily_limit", latestMin: 895 }, reserveMin: 5 });
    expect(view.current.missed[0]).toMatchObject({ kind: "daylight", byMin: 107, arrivalMin: 1075, limitMin: 968 });
    expect(view.next).toMatchObject({ poiId: "esik", tomorrow: true, expectedMin: 480, reserveMin: 195, state: "ok" });
  });

  it("with the daily limit gone nothing is left to meet", () => {
    const view = ready(at(advance(TRIP, 3), "charyn", 2, 900));
    expect(view).toMatchObject({ state: "late", headline: "daily_limit" });
    expect(view.current).toMatchObject({ leaveBy: null, reserveMin: null });
    expect(view.current.missed.map((limit) => limit.kind)).toEqual(["daylight", "daily_limit"]);
    expect(view.current.missed[1].byMin).toBe(5);
  });

  it("looks at tomorrow once the traveler is where the day ends", () => {
    const inEsik = at(advance(TRIP, 4), "esik", 2, 1075);
    expect(ready(inEsik)).toMatchObject({ day: 3, state: "ok", current: { poiId: "esik", tomorrow: true, reserveMin: 195 }, next: { poiId: "kok-tobe", tomorrow: true } });
  });

  it("ends calmly", () => {
    const home = at(advance(TRIP, 99), "almaty", 3, 900);
    expect(isFinished(home, BUILT_PACK)).toBe(true);
    expect(departureView(home, BUILT_PACK, ELSEWHEN)).toEqual({ kind: "finished" });
    expect(isFinished(TRIP, BUILT_PACK)).toBe(false);
  });

  it("drives home from the last place before it is finished", () => {
    const last = advance(TRIP, 99);
    expect(last.currentPoiId).toBe("medeu");
    expect(ready(last)).toMatchObject({ day: 3, current: { poiId: "medeu" }, next: null });
  });

  it("does not guess a road it does not know", () => {
    const pack = { ...BUILT_PACK, edges: BUILT_PACK.edges.filter((edge) => edge.id !== "black-canyon__kolsai-1") };
    expect(departureView(TRIP, pack, ELSEWHEN)).toEqual({ kind: "unknown_road", from: "black-canyon", to: "kolsai-1" });
  });

  it("has nothing to say on a day at home that is the last one", () => {
    const economy = plannedTrip({ profile: "economy" });
    const atHome = advance(economy, 99);
    expect(["finished", "nothing_to_drive"]).toContain(departureView(atHome, BUILT_PACK, ELSEWHEN).kind);
  });
});

describe("what counts as now", () => {
  it("is the phone's clock on the day itself, in Almaty time", () => {
    expect(referenceTime(TRIP, "2026-12-05T04:30:00Z")).toEqual({ minute: 570, source: "clock", calendarDay: null });
    expect(ready(TRIP, "2026-12-05T04:30:00Z").current).toMatchObject({ expectedMin: 570, reserveMin: null, leaveBy: null });
    // Before 08:00 the plan has not started yet.
    expect(ready(TRIP, "2026-12-05T00:30:00Z").current.expectedMin).toBe(480);
  });

  it("is the time of the trip on any other day, and says which day the calendar shows", () => {
    expect(referenceTime(TRIP, "2026-12-06T04:30:00Z")).toEqual({ minute: 480, source: "trip", calendarDay: 2 });
    expect(referenceTime(TRIP, "2026-12-20T04:30:00Z").calendarDay).toBeNull();
  });

  it("keeps the planned departure while the visit is still going on", () => {
    const atCharyn = at(advance(TRIP, 3), "charyn", 2, 740);
    expect(ready(atCharyn, "2026-12-06T08:00:00Z").current.expectedMin).toBe(890); // 13:00, leaves at 14:50 by plan
    expect(ready(atCharyn, "2026-12-06T09:53:00Z").current.expectedMin).toBe(893); // 14:53, later than planned
  });

  it("uses the moment itself after a place is marked", () => {
    const marked = advance(TRIP, 4); // Moon canyon marked, planned departure 11:13
    expect(ready(marked, "2026-12-06T05:30:00Z").current).toMatchObject({ poiId: "moon-canyon", expectedMin: 630 });
  });
});

describe("states", () => {
  /** A summer trip: the sun is no problem, only the daily limit. */
  const summer = plannedTrip({ startDate: "2026-06-20", requiredPoiIds: ["charyn", "kolsai-1"] });

  it("is ok, short, then late as the same departure is delayed", () => {
    const first = ready(summer);
    const limit = first.current.leaveBy;
    if (!limit) throw new Error("no limit");
    const when = (minute: number) => ready({ ...summer, currentMinute: minute });
    expect(when(limit.latestMin - SHORT_RESERVE_MIN)).toMatchObject({ state: "ok", headline: null });
    expect(when(limit.latestMin - SHORT_RESERVE_MIN + 1)).toMatchObject({ state: "short", headline: null });
    expect(when(limit.latestMin)).toMatchObject({ state: "short", current: { reserveMin: 0 } });
    expect(when(limit.latestMin + 1)).toMatchObject({ state: "late", headline: limit.kind });
  });

  it("puts the daily limit before sunset in the headline when both are missed", () => {
    expect(ready({ ...TRIP, currentMinute: 600 }).headline).toBe("daily_limit");
  });

  it("is late for closing time when a place ahead closes first", () => {
    const hours = Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: "08:00", end: "13:00" }));
    const pack = { ...BUILT_PACK, pois: BUILT_PACK.pois.map((poi) => (poi.id === "medeu" ? { ...poi, openingWindows: hours } : poi)) };
    const view = ready(at(advance(TRIP, 4), "esik", 3, 530), ELSEWHEN, pack);
    expect(view).toMatchObject({ state: "late", headline: "opening_hours" });
    expect(view.current.missed[0]).toMatchObject({ kind: "opening_hours", limitPoiId: "medeu", limitMin: 780 });
    expect(view.current.leaveBy).not.toBeNull();
  });
});

describe("plannedDarkLegs", () => {
  it("lists only drives ending after sunset, by the plan's own times", () => {
    const legs = plannedDarkLegs(TRIP.activePlan, TRIP.input, BUILT_PACK);
    expect(legs.map((leg) => `${leg.day} ${leg.from} ${leg.to} ${leg.afterSunsetMin}`)).toEqual(["1 kolsai-1 saty 42", "2 charyn esik 107"]);
  });

  it("has nothing in summer, and forgets what has been driven", () => {
    const summer = plannedTrip({ startDate: "2026-06-20", requiredPoiIds: ["charyn", "kolsai-1"] });
    expect(plannedDarkLegs(summer.activePlan, summer.input, BUILT_PACK)).toEqual([]);
    const later = advance(TRIP, 3);
    expect(plannedDarkLegs(later.activePlan, later.input, BUILT_PACK, upcoming(later, BUILT_PACK)).map((leg) => leg.day)).toEqual([2]);
  });
});

describe("departureView: properties over many trips", () => {
  it.each(manyTrips())("$name", ({ trip }) => {
    const before = JSON.stringify(trip);
    const view = departureView(trip, BUILT_PACK, ELSEWHEN);
    expect(departureView(trip, BUILT_PACK, ELSEWHEN)).toEqual(view);
    expect(JSON.stringify(trip)).toBe(before);
    if (view.kind !== "ready") return;
    for (const departure of [view.current, ...(view.next ? [view.next] : [])]) {
      const { leaveBy, reserveMin, missed, expectedMin, state } = departure;
      // The reserve is never negative and never larger than any limit that can still be met.
      if (leaveBy) expect(reserveMin).toBe(leaveBy.latestMin - expectedMin);
      if (reserveMin !== null) expect(reserveMin).toBeGreaterThanOrEqual(0);
      for (const limit of missed) expect(limit.latestMin).toBeLessThan(expectedMin);
      expect(missed.every((limit) => limit.kind !== leaveBy?.kind)).toBe(true);
      expect(state === "late").toBe(missed.length > 0 || leaveBy === null);
    }
    expect(view.headline === null).toBe(view.current.missed.length === 0);
  });
});
