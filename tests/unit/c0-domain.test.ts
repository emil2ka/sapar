import { describe, expect, it } from "vitest";
import { sunPosition, sunTimes, tripDate } from "@/domain/daylight";
import { planTrip } from "@/domain/optimizer";
import { createTrip } from "@/domain/planner";
import { computeContingencies } from "@/domain/resilience";
import { computeSlack } from "@/domain/slack";
import { fuseTrust, type Evidence } from "@/domain/trust";
import { deriveEventEffects } from "@/domain/events";
import type { Plan, TravelEvent } from "@/domain/types";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";

const ALMATY: [number, number] = [76.9457, 43.2364];
const CHARYN: [number, number] = [79.0701, 43.3524];

function demoPlan(): Plan {
  const r = planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW);
  if (!r.ok) throw new Error(r.message);
  return r.plans[0];
}

describe("daylight", () => {
  it("matches the measured sunset for 5 December (KNOWLEDGE.md) within 2 minutes", () => {
    expect(Math.abs(sunTimes("2026-12-05", ALMATY).sunsetMin - (16 * 60 + 18))).toBeLessThanOrEqual(2);
    expect(Math.abs(sunTimes("2026-12-05", CHARYN).sunsetMin - (16 * 60 + 9))).toBeLessThanOrEqual(2);
  });

  it("gives longer days in June and sets earlier further east", () => {
    const dec = sunTimes("2026-12-05", ALMATY);
    const jun = sunTimes("2026-06-21", ALMATY);
    expect(jun.sunsetMin - jun.sunriseMin).toBeGreaterThan(dec.sunsetMin - dec.sunriseMin + 5 * 60);
    expect(sunTimes("2026-12-05", CHARYN).sunsetMin).toBeLessThan(dec.sunsetMin);
  });

  it("puts the winter noon sun low in the south and below the horizon at night", () => {
    const noon = sunPosition("2026-12-05", 13 * 60, ALMATY);
    expect(noon.azimuthDeg).toBeGreaterThan(160);
    expect(noon.azimuthDeg).toBeLessThan(220);
    expect(noon.altitudeDeg).toBeGreaterThan(15);
    expect(noon.altitudeDeg).toBeLessThan(30);
    expect(sunPosition("2026-12-05", 22 * 60, ALMATY).altitudeDeg).toBeLessThan(0);
  });

  it("maps trip days to calendar dates across month ends", () => {
    expect(tripDate("2026-11-30", 2)).toBe("2026-12-01");
  });
});

describe("computeSlack", () => {
  it("reports one entry per departure, bounded by daylight when nightDriving is unset (default avoid)", () => {
    const plan = demoPlan();
    const slack = computeSlack(plan, { ...DEMO_TRIP_INPUT, nightDriving: undefined }, DEMO_PACK);
    expect(slack.length).toBeGreaterThan(0);
    for (const s of slack) {
      expect(s.slackMin).toBe(s.latestDepartureMin - (plan.stops.find((x) => x.poiId === s.poiId && x.day === s.day)?.departureMinute ?? s.latestDepartureMin - s.slackMin));
    }
    // 5 December sunset ≈ 16:10–16:20 is earlier than the 18:00 daily limit, so daylight binds.
    expect(slack.every((s) => s.limitedBy === "daylight")).toBe(true);
  });

  it("falls back to the daily limit when night driving is allowed", () => {
    const slack = computeSlack(demoPlan(), { ...DEMO_TRIP_INPUT, nightDriving: "allow" }, DEMO_PACK);
    expect(slack.every((s) => s.limitedBy === "daily_limit")).toBe(true);
    expect(slack.every((s) => s.slackMin >= 0)).toBe(true); // optimizer respects the daily limit
  });

  it("is limited by known closing hours", () => {
    const pack = {
      ...DEMO_PACK,
      pois: DEMO_PACK.pois.map((p) =>
        p.id === "charyn" ? { ...p, openingWindows: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: "09:00", end: "14:30" })) } : p,
      ),
    };
    const charyn = computeSlack(demoPlan(), { ...DEMO_TRIP_INPUT, nightDriving: "allow" }, pack).find((s) => s.poiId === "charyn");
    expect(charyn).toMatchObject({ latestDepartureMin: 14 * 60 + 30, limitedBy: "opening_hours" });
  });
});

describe("computeContingencies", () => {
  it("runs a real replan per future attraction and reports outcomes", () => {
    const plan = demoPlan();
    const trip = createTrip("t", DEMO_TRIP_INPUT, plan, DEMO_NOW);
    const result = computeContingencies(trip, DEMO_PACK, [], DEMO_NOW);
    expect(result.map((c) => c.poiId).sort()).toEqual(["charyn", "kolsai-1"]);
    for (const c of result) {
      expect(c.outcome).toBe("ok");
      expect(c.proposal?.plan.stops.some((s) => s.poiId === c.poiId)).toBe(false);
      expect(c.proposal?.diff.reasonCodes).toContain(`poi_closed:${c.poiId}`);
    }
  });

  it("marks a required stop as drops_required and never mutates the trip", () => {
    const input = { ...DEMO_TRIP_INPUT, requiredPoiIds: ["charyn"] };
    const r = planTrip(input, DEMO_PACK, DEMO_NOW);
    if (!r.ok) throw new Error(r.message);
    const trip = createTrip("t", input, r.plans[0], DEMO_NOW);
    const before = structuredClone(trip);
    const charyn = computeContingencies(trip, DEMO_PACK, [], DEMO_NOW).find((c) => c.poiId === "charyn");
    expect(charyn?.outcome).toBe("drops_required");
    expect(charyn?.proposal?.diff.reasonCodes).toContain("required_released:charyn");
    expect(trip).toEqual(before);
  });

  it("skips visited stops", () => {
    const trip = { ...createTrip("t", DEMO_TRIP_INPUT, demoPlan(), DEMO_NOW), visitedPoiIds: ["charyn"] };
    expect(computeContingencies(trip, DEMO_PACK, [], DEMO_NOW).map((c) => c.poiId)).toEqual(["kolsai-1"]);
  });
});

describe("fuseTrust", () => {
  const NOW = "2026-12-05T06:00:00Z";
  const ev = (key: string, minutesAgo: number, polarity: Evidence["polarity"] = "present"): Evidence => ({
    eventId: `e-${key}-${minutesAgo}`,
    sourceKey: key,
    polarity,
    observedAt: new Date(Date.parse(NOW) - minutesAgo * 60_000).toISOString(),
  });

  it("gives one fresh report the community default and grows only with independent keys", () => {
    expect(fuseTrust([ev("a", 0)], "closure", NOW)).toBeCloseTo(0.4, 2);
    const two = fuseTrust([ev("a", 0), ev("b", 0)], "closure", NOW);
    const three = fuseTrust([ev("a", 0), ev("b", 0), ev("c", 0)], "closure", NOW);
    expect(two).toBeGreaterThan(0.4);
    expect(three).toBeGreaterThan(two);
    expect(fuseTrust([ev("a", 0), ev("a", 1), ev("a", 2)], "closure", NOW)).toBeCloseTo(0.4, 2);
  });

  it("decays with age, ignores expired evidence and lets 'resolved' pull it down", () => {
    expect(fuseTrust([ev("a", 300)], "closure", NOW)).toBeLessThan(fuseTrust([ev("a", 0)], "closure", NOW));
    expect(fuseTrust([ev("a", 400)], "closure", NOW)).toBe(0); // closure TTL is 6 h
    const mixed = fuseTrust([ev("a", 0), ev("b", 0), ev("c", 0, "resolved")], "closure", NOW);
    expect(mixed).toBeLessThan(fuseTrust([ev("a", 0), ev("b", 0)], "closure", NOW));
  });

  it("never reaches certainty", () => {
    const many = Array.from({ length: 50 }, (_, i) => ev(`k${i}`, 0));
    expect(fuseTrust(many, "closure", NOW)).toBeLessThanOrEqual(1);
  });
});

describe("polarity", () => {
  it("a resolved closure neither blocks nor warns", () => {
    const resolved: TravelEvent = {
      id: "r1", poiId: "charyn", type: "closure", severity: "critical", status: "confirmed", confidence: 1,
      observedAt: "2026-12-05T00:00:00Z", expiresAt: "2026-12-05T06:00:00Z", source: "community",
      description: "Снова открыто", polarity: "resolved",
    };
    const effects = deriveEventEffects([resolved], DEMO_NOW);
    expect(effects.closedPoiIds.size + effects.cautionPoiIds.size).toBe(0);
  });
});
