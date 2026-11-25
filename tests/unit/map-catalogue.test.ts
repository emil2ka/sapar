import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  accessOptions,
  entranceFee,
  formatSourceDate,
  groupHours,
  groupPlaces,
  matchesFilter,
  NO_FILTER,
  tagOptions,
  toggle,
} from "@/app/explore/catalogue";
import { feeLabel, presenceLabel, signalLabel } from "@/app/explore/labels";
import { validatePack } from "@/domain/pack";
import type { POI, RegionPack } from "@/domain/types";
import { formatKzt } from "@/i18n/format";
import { categoryMessages, exploreMessages, tagMessages } from "@/i18n/map";

function loadPack(): RegionPack {
  const file = path.resolve(import.meta.dirname, "../../public/packs/almaty/pack.json");
  const checked = validatePack(JSON.parse(readFileSync(file, "utf8")));
  if (!checked.ok) throw new Error(checked.issues[0]);
  return checked.pack;
}

const pack = loadPack();
const t = exploreMessages.ru;
const poi = (id: string): POI => {
  const found = pack.pois.find((candidate) => candidate.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("filters", () => {
  it("shows everything without a filter", () => {
    expect(pack.pois.every((place) => matchesFilter(place, NO_FILTER))).toBe(true);
  });

  it("needs any of the tags and any of the access kinds", () => {
    expect(matchesFilter(poi("kolsai-1"), { tags: ["lake", "desert"], access: [] })).toBe(true);
    expect(matchesFilter(poi("charyn"), { tags: ["lake", "desert"], access: [] })).toBe(false);
    expect(matchesFilter(poi("kolsai-2"), { tags: ["lake"], access: ["car"] })).toBe(false);
    expect(matchesFilter(poi("kolsai-2"), { tags: ["lake"], access: ["car", "walk"] })).toBe(true);
  });

  it("offers only what the pack has", () => {
    expect(accessOptions(pack.pois)).toEqual(["car", "transfer", "walk", "unknown"]);
    expect(new Set(tagOptions(pack.pois))).toEqual(new Set(pack.pois.flatMap((place) => place.tags)));
  });

  it("toggles", () => {
    expect(toggle(["a"], "b")).toEqual(["a", "b"]);
    expect(toggle(["a", "b"], "a")).toEqual(["b"]);
  });
});

describe("groupPlaces", () => {
  it("puts every place in exactly one group", () => {
    const groups = groupPlaces(pack.pois, pack);
    expect(groups.map((group) => group.kind)).toEqual(["attraction", "base", "display"]);
    expect(groups.flatMap((group) => group.places)).toHaveLength(pack.pois.length);
  });

  it("has no empty groups", () => {
    expect(groupPlaces([poi("saty")], pack).map((group) => group.kind)).toEqual(["base"]);
  });
});

describe("entrance fee", () => {
  const withFee = (feePerPersonKzt: number | null, fixedFeeKzt: number | null): POI => ({
    ...poi("charyn"),
    feePerPersonKzt,
    fixedFeeKzt,
  });

  it("keeps unknown parts unknown", () => {
    expect(entranceFee(withFee(null, null))).toEqual({ kind: "unknown" });
    expect(feeLabel(withFee(null, null), t)).toBe(t.unknown);
    expect(feeLabel(withFee(null, 0), t)).toBe(t.feePerPersonUnknown);
    expect(feeLabel(withFee(0, null), t)).toBe(t.feePerGroupUnknown);
    expect(feeLabel(withFee(null, 500), t)).toContain(t.feePerPersonUnknown);
  });

  it("shows a zero as an amount, never as free", () => {
    expect(feeLabel(withFee(0, 0), t)).toBe(`${t.feePerPerson(formatKzt(0))} (${t.estimate})`);
  });

  it("shows both parts and marks demo amounts as estimates", () => {
    expect(feeLabel(withFee(1500, 700), t)).toBe(
      `${t.feePerPerson(formatKzt(1500))}, ${t.feePerGroup(formatKzt(700))} (${t.estimate})`,
    );
    const official: POI = { ...withFee(1500, 0), provenance: { ...poi("charyn").provenance, source: "official" } };
    expect(feeLabel(official, t)).toBe(t.feePerPerson(formatKzt(1500)));
  });
});

describe("facts", () => {
  it("never turns unknown into yes or no", () => {
    expect(presenceLabel(null, t)).toBe(t.unknown);
    expect(presenceLabel(false, t)).toBe(t.no);
    expect(presenceLabel(true, t)).toBe(t.yes);
    expect(signalLabel("unknown", t)).toBe(t.unknown);
  });

  it("lists opening hours from Monday", () => {
    expect(
      groupHours([
        { weekday: 0, start: "10:00", end: "16:00" },
        { weekday: 1, start: "14:00", end: "18:00" },
        { weekday: 1, start: "09:00", end: "13:00" },
      ]),
    ).toEqual([
      { weekday: 1, ranges: ["09:00–13:00", "14:00–18:00"] },
      { weekday: 0, ranges: ["10:00–16:00"] },
    ]);
  });

  it("shows the source date in Almaty time", () => {
    expect(formatSourceDate("2026-11-25T20:30:00Z")).toBe("26.11.2026");
  });

  it("has words for every tag and category of the pack", () => {
    for (const place of pack.pois) {
      for (const tag of place.tags) expect(tagMessages.ru).toHaveProperty(tag);
      expect(categoryMessages.ru).toHaveProperty(place.category);
    }
  });
});
