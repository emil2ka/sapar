import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildItinerary } from "@/components/map/itinerary";
import { focusBounds, networkRoads, parseGeometry, planRoads, EMPTY_PLAN_ROADS } from "@/components/map/roads";
import { validatePack } from "@/domain/pack";
import type { Coordinates, RegionPack, Stop } from "@/domain/types";

const PUBLIC_DIR = path.resolve(import.meta.dirname, "../../public");
const readJson = (file: string): unknown => JSON.parse(readFileSync(path.join(PUBLIC_DIR, file), "utf8"));

function loadPack(): RegionPack {
  const checked = validatePack(readJson("packs/almaty/pack.json"));
  if (!checked.ok) throw new Error(checked.issues[0]);
  return checked.pack;
}

const pack = loadPack();
const lines = parseGeometry(readJson(pack.geometryAssetUrl ?? ""));
const withoutLine = (edgeId: string) => new Map([...lines].filter(([id]) => id !== edgeId));

const stop = (poiId: string, day: number, overnight = false): Stop => ({
  poiId,
  day,
  arrivalMinute: 900,
  departureMinute: overnight ? 1920 : 960,
  status: "planned",
});
const itinerary = buildItinerary(
  {
    stops: [stop("charyn", 1), stop("kegen", 1, true), stop("kok-tobe", 2)],
    edgeIds: ["almaty__charyn", "charyn__kegen", "kegen__kok-tobe", "kok-tobe__almaty"],
  },
  pack.edges,
);

describe("parseGeometry", () => {
  it("rejects a line with a single point", () => {
    const feature = {
      type: "Feature",
      id: "a__b",
      properties: { edgeId: "a__b", from: "a", to: "b" },
      geometry: { type: "LineString", coordinates: [[77, 43]] },
    };
    expect(() => parseGeometry({ type: "FeatureCollection", features: [feature] })).toThrow();
  });
});

describe("networkRoads", () => {
  it("draws every road of the built pack with its own geometry", () => {
    const { roads, missing } = networkRoads(pack.edges, lines);
    expect(missing).toEqual([]);
    expect(roads.features).toHaveLength(pack.edges.length);
  });

  it("leaves out and reports an edge without a line", () => {
    const { roads, missing } = networkRoads(pack.edges, withoutLine("almaty__charyn"));
    expect(missing.map((edge) => edge.id)).toEqual(["almaty__charyn"]);
    expect(roads.features.some((feature) => feature.properties.edgeId === "almaty__charyn")).toBe(false);
  });
});

describe("planRoads", () => {
  it("marks every leg active when no day is in focus", () => {
    const { roads } = planRoads(itinerary.legs, lines, null);
    expect(roads.features.map((feature) => feature.properties.day)).toEqual([1, 1, 2, 2]);
    expect(roads.features.every((feature) => feature.properties.active)).toBe(true);
  });

  it("keeps only the day in focus active", () => {
    const { roads } = planRoads(itinerary.legs, lines, 2);
    expect(roads.features.map((feature) => feature.properties.active)).toEqual([false, false, true, true]);
  });

  it("never replaces a missing line", () => {
    const { roads, missing } = planRoads(itinerary.legs, withoutLine("charyn__kegen"), null);
    expect(missing.map((leg) => leg.edge.id)).toEqual(["charyn__kegen"]);
    expect(roads.features.map((feature) => feature.properties.edgeId)).not.toContain("charyn__kegen");
  });
});

describe("focusBounds", () => {
  const contains = (bounds: readonly number[] | null, [lng, lat]: Coordinates) =>
    bounds !== null && lng >= bounds[0] && lat >= bounds[1] && lng <= bounds[2] && lat <= bounds[3];
  const at = (id: string): Coordinates => {
    const poi = pack.pois.find((candidate) => candidate.id === id);
    if (!poi) throw new Error(id);
    return poi.coordinates;
  };

  it("covers the whole region without a plan", () => {
    const bounds = focusBounds(pack.pois, null, EMPTY_PLAN_ROADS, null);
    expect(pack.pois.every((poi) => contains(bounds, poi.coordinates))).toBe(true);
  });

  it("covers the stops and the roads of the plan", () => {
    const { roads } = planRoads(itinerary.legs, lines, null);
    const bounds = focusBounds(pack.pois, itinerary, roads, null);
    for (const id of ["almaty", "charyn", "kegen", "kok-tobe"]) expect(contains(bounds, at(id))).toBe(true);
    for (const feature of roads.features) {
      for (const point of feature.geometry.coordinates) expect(contains(bounds, point)).toBe(true);
    }
    expect(contains(bounds, at("basshi"))).toBe(false);
  });

  it("narrows to the day in focus", () => {
    const short = buildItinerary(
      {
        stops: [stop("medeu", 1), stop("esik", 1, true), stop("charyn", 2)],
        edgeIds: ["almaty__medeu", "medeu__esik", "esik__charyn", "charyn__almaty"],
      },
      pack.edges,
    );
    const boundsFor = (day: number | null) =>
      focusBounds(pack.pois, short, planRoads(short.legs, lines, day).roads, day);
    expect(contains(boundsFor(null), at("charyn"))).toBe(true);
    expect(contains(boundsFor(1), at("charyn"))).toBe(false);
    expect(contains(boundsFor(1), at("almaty"))).toBe(true);
    expect(contains(boundsFor(1), at("esik"))).toBe(true);
  });

  it("falls back to the region for a day the plan does not have", () => {
    const { roads } = planRoads(itinerary.legs, lines, 9);
    const bounds = focusBounds(pack.pois, itinerary, roads, 9);
    expect(contains(bounds, at("basshi"))).toBe(true);
  });
});
