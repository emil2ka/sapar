import { describe, expect, it } from "vitest";
import { placeName, placeOptions } from "@/components/planner/places";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import type { POI, RegionPack } from "@/domain/types";

function withPoi(id: string, patch: Partial<POI>): RegionPack {
  return { ...DEMO_PACK, pois: DEMO_PACK.pois.map((poi) => (poi.id === id ? { ...poi, ...patch } : poi)) };
}

function reasonsFor(pack: RegionPack, id: string) {
  return placeOptions(pack).blocked.find(({ poi }) => poi.id === id)?.reasons;
}

describe("placeOptions", () => {
  it("separates bases, selectable and blocked places", () => {
    const options = placeOptions(DEMO_PACK);
    expect(options.bases.map((poi) => poi.id)).toEqual(["almaty", "saty"]);
    expect(options.selectable.map((poi) => poi.id)).toEqual(["charyn", "kolsai-1"]);
    expect(options.blocked.map(({ poi }) => poi.id)).toEqual(["kaindy"]);
  });

  it("names every reason a place is blocked for", () => {
    expect(reasonsFor(DEMO_PACK, "kaindy")).toEqual(["access_unknown", "fee_unknown"]);
    expect(reasonsFor(withPoi("charyn", { access: "walk" }), "charyn")).toEqual(["walk"]);
    expect(reasonsFor(withPoi("charyn", { access: "transfer" }), "charyn")).toEqual(["transfer"]);
  });

  it("treats a half-known price as unknown and a zero price as known", () => {
    expect(reasonsFor(withPoi("charyn", { fixedFeeKzt: null }), "charyn")).toEqual(["fee_unknown"]);
    expect(reasonsFor(withPoi("charyn", { feePerPersonKzt: 0, fixedFeeKzt: 0 }), "charyn")).toBeUndefined();
  });

  it("blocks a car place that no accessible road leads to", () => {
    const pack: RegionPack = {
      ...DEMO_PACK,
      edges: DEMO_PACK.edges.map((edge) => (edge.to === "charyn" ? { ...edge, accessible: false } : edge)),
    };
    expect(reasonsFor(pack, "charyn")).toEqual(["no_road"]);
  });
});

describe("placeName", () => {
  it("falls back to the id of an unknown place", () => {
    expect(placeName(DEMO_PACK, "saty")).toBe("Саты");
    expect(placeName(DEMO_PACK, "gone")).toBe("gone");
  });
});
