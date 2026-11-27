import { describe, expect, it } from "vitest";
import { readSituation } from "@/components/assistant/situation";
import { attractionsAhead } from "@/components/trip/trip-replan";
import type { EventCandidate } from "@/domain/contracts";
import { BUILT_PACK, juryTrip } from "./resilience-fixtures";

const event = (type: EventCandidate["type"], extra: Partial<EventCandidate> = {}): EventCandidate => ({
  type,
  severity: "warning",
  description: "",
  waitMinutes: null,
  priceKzt: null,
  ...extra,
});

const trip = juryTrip();
const ahead = attractionsAhead(trip, BUILT_PACK).map((stop) => stop.poiId);
const read = (text: string, candidates: EventCandidate[] = [], resolved: EventCandidate[] = []) =>
  readSituation({ text, candidates, resolved, trip, pack: BUILT_PACK });

describe("the road assistant", () => {
  it("goes around a place that is closed, named in the text, and lets a required place go", () => {
    expect(ahead).toContain("kolsai-1");
    const { suggestions, understood } = read("Дорога на Кольсай закрыта, стоим", [event("closure", { severity: "critical" })]);
    expect(understood[0].poiId).toBe("kolsai-1");
    expect(suggestions[0]).toMatchObject({ kind: "avoid", poiId: "kolsai-1", because: "closure" });
    expect(suggestions[0]).toMatchObject({ draft: { avoidPoiIds: ["kolsai-1"], releasePoiIds: ["kolsai-1"] } });
    expect(suggestions.map((one) => one.kind)).toContain("warn");
  });

  it("takes the next place when none is named, and only a long wait is worth going around", () => {
    const long = read("очередь огромная, ждём уже час", [event("crowd", { waitMinutes: 60 })]);
    expect(long.suggestions[0]).toMatchObject({ kind: "avoid", poiId: ahead[0] });
    const short = read("очередь минут десять", [event("crowd", { waitMinutes: 10 })]);
    expect(short.suggestions.map((one) => one.kind)).toEqual(["warn"]);
  });

  it("plans the rest with the money that is left, in Russian or Kazakh", () => {
    expect(read("деньги кончаются, осталось 30 тысяч").suggestions[0]).toMatchObject({
      kind: "budget",
      remainingKzt: 30_000,
      draft: { remainingText: "30000" },
    });
    expect(read("ақша аз, 40 мың қалды").suggestions[0]).toMatchObject({ kind: "budget", remainingKzt: 40_000 });
  });

  it("offers the way home and the departure deadline when the traveler is tired or late", () => {
    expect(read("устали, хотим домой").suggestions[0]).toMatchObject({ kind: "home", draft: { avoidPoiIds: ahead } });
    expect(read("не успеваем до темноты").suggestions.map((one) => one.kind)).toEqual(["deadline"]);
  });

  it("changes nothing when the trouble is over, and never suggests going around a toilet", () => {
    expect(read("туалет уже открыли", [], [event("toilet")]).suggestions.map((one) => one.kind)).toEqual(["resolved"]);
    expect(read("туалет закрыт", [event("toilet")]).suggestions.map((one) => one.kind)).toEqual(["warn"]);
  });
});
