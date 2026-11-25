import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildItinerary } from "@/components/map/itinerary";
import {
  placeKind,
  placeLabels,
  placeMarkers,
  routeBlockers,
  shortName,
  type PlaceMarker,
} from "@/components/map/places";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import { planTrip } from "@/domain/optimizer";
import { validatePack } from "@/domain/pack";
import type { POI, RegionPack, Stop } from "@/domain/types";

function loadPack(): RegionPack {
  const file = path.resolve(import.meta.dirname, "../../public/packs/almaty/pack.json");
  const checked = validatePack(JSON.parse(readFileSync(file, "utf8")));
  if (!checked.ok) throw new Error(checked.issues[0]);
  return checked.pack;
}

const pack = loadPack();
const poi = (id: string): POI => {
  const found = pack.pois.find((candidate) => candidate.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("placeKind", () => {
  it("tells attractions, overnight bases and display-only places apart", () => {
    const kind = (id: string) => placeKind(poi(id), pack.overnightBaseIds);
    expect(kind("charyn")).toBe("attraction");
    expect(kind("saty")).toBe("base");
    expect(kind("kolsai-2")).toBe("display");
    expect(kind("kaindy")).toBe("attraction");
    expect(kind("butakovka-waterfall")).toBe("display");
  });
});

describe("shortName", () => {
  it("drops a trailing remark in parentheses only", () => {
    expect(shortName("Чарынский каньон (Долина замков)")).toBe("Чарынский каньон");
    expect(shortName("Кольсай №1")).toBe("Кольсай №1");
    expect(shortName("(без названия)")).toBe("(без названия)");
  });
});

describe("routeBlockers", () => {
  it("explains display-only places", () => {
    expect(routeBlockers(poi("kolsai-2"), pack)).toEqual(["walk"]);
    expect(routeBlockers(poi("butakovka-waterfall"), pack)).toEqual(["access_unknown"]);
    // Reached by a jeep and a gondola with a known price, so they can be in a route.
    expect(routeBlockers(poi("kaindy"), pack)).toEqual([]);
    expect(routeBlockers(poi("shymbulak"), pack)).toEqual([]);
    expect(routeBlockers({ ...poi("kaindy"), transfer: undefined }, pack)).toEqual(["transfer"]);
    expect(routeBlockers(poi("charyn"), pack)).toEqual([]);
  });

  it("finds missing roads", () => {
    const edges = pack.edges.filter((edge) => edge.from !== "charyn");
    expect(routeBlockers(poi("charyn"), { edges })).toEqual(["no_roads"]);
  });

  it("agrees with the planner: a blocked place cannot be required", () => {
    for (const place of pack.pois) {
      if (routeBlockers(place, pack).length === 0) continue;
      const result = planTrip({ ...DEMO_TRIP_INPUT, requiredPoiIds: [place.id] }, pack, DEMO_NOW);
      expect(result).toMatchObject({ ok: false, code: "infeasible" });
    }
  });
});

describe("placeMarkers", () => {
  const visit = (poiId: string, day: number): Stop => ({
    poiId,
    day,
    arrivalMinute: 600,
    departureMinute: 700,
    status: "planned",
  });
  const itinerary = buildItinerary(
    {
      stops: [visit("charyn", 1), { ...visit("kegen", 1), departureMinute: 1920 }, visit("medeu", 2)],
      edgeIds: ["almaty__charyn", "charyn__kegen", "kegen__medeu", "medeu__almaty"],
    },
    pack.edges,
  );
  const byId = (markers: PlaceMarker[], id: string) => markers.find((marker) => marker.id === id);

  it("numbers visits, not nights, and puts them first", () => {
    const markers = placeMarkers(pack, itinerary, null);
    expect(markers.slice(0, 2).map((marker) => [marker.id, marker.order])).toEqual([
      ["charyn", 1],
      ["medeu", 2],
    ]);
    expect(byId(markers, "kegen")).toMatchObject({ order: null, overnight: true, days: [1], dimmed: false });
    expect(byId(markers, "almaty")).toMatchObject({ isStart: true, isEnd: true, dimmed: false });
    expect(byId(markers, "basshi")).toMatchObject({ dimmed: true });
  });

  it("dims what is not on the day in focus, except where that day starts and ends", () => {
    const markers = placeMarkers(pack, itinerary, 2);
    expect(byId(markers, "charyn")?.dimmed).toBe(true);
    expect(byId(markers, "kegen")?.dimmed).toBe(false);
    expect(byId(markers, "medeu")?.dimmed).toBe(false);
    expect(byId(markers, "almaty")?.dimmed).toBe(false);
  });

  it("dims nothing without a plan", () => {
    expect(placeMarkers(pack, null, null).some((marker) => marker.dimmed)).toBe(false);
  });
});

describe("placeLabels", () => {
  const size = { width: 400, height: 300 };
  const spots: Record<string, { x: number; y: number }> = {};
  const marker = (id: string, x: number, y: number, label = "Имя!"): PlaceMarker => {
    spots[id] = { x, y };
    return {
      id,
      name: label,
      label,
      // The projector below finds the point by this index, so the numbers carry no meaning.
      coordinates: [Object.keys(spots).indexOf(id), 0],
      kind: "attraction",
      order: null,
      days: [],
      overnight: false,
      isStart: false,
      isEnd: false,
      dimmed: false,
    };
  };
  const project = ([index]: readonly [number, number]) => Object.values(spots)[index];

  it("uses the right side, the left side at the edge, and skips places outside", () => {
    const labels = placeLabels(
      [marker("free", 100, 40), marker("edge", 390, 80), marker("outside", 500, 80)],
      null,
      size,
      project,
    );
    expect(Object.fromEntries(labels)).toEqual({ free: "right", edge: "left" });
  });

  const crowd = () => [marker("a", 100, 200), marker("b", 130, 200), marker("c", 115, 200)];

  it("never covers another marker or name", () => {
    expect(Object.fromEntries(placeLabels(crowd(), null, size, project))).toEqual({ a: "left", b: "right" });
  });

  it("always names the selected place", () => {
    expect(Object.fromEntries(placeLabels(crowd(), "c", size, project))).toEqual({ c: "right", a: "left" });
  });
});
