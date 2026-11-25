import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { checkPackDir } from "../../scripts/pack-files";
import { ALMATY_CATALOG, ALMATY_INTERESTS } from "@/data/regions/almaty.catalog";
import { findGeometryIssues } from "@/domain/pack";
import { equivalenceKey, planAllProfiles, planTrip } from "@/domain/optimizer";
import type { RegionPack } from "@/domain/types";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";

const PACK_DIR = path.resolve(import.meta.dirname, "../../public/packs/almaty");

let pack: RegionPack;
let geometry: unknown;
let issues: string[];
let totalBytes: number;

beforeAll(async () => {
  const result = await checkPackDir(PACK_DIR);
  pack = result.pack;
  geometry = result.geometry;
  issues = result.issues;
  totalBytes = result.sizes.total;
});

describe("built Almaty pack (B02)", () => {
  it("passes schema, integrity, asset hash, geometry, bbox and connectivity checks", () => {
    expect(issues).toEqual([]);
  });

  it("contains every catalog POI, labeled demo, with 15–20 POIs and at least 8 car-routable", () => {
    expect(pack.pois.map((p) => p.id).sort()).toEqual(ALMATY_CATALOG.map((c) => c.id).sort());
    expect(pack.pois.every((p) => p.provenance.source === "demo")).toBe(true);
    const attractions = pack.pois.filter((p) => !pack.overnightBaseIds.includes(p.id));
    expect(attractions.length).toBeGreaterThanOrEqual(15);
    expect(attractions.length).toBeLessThanOrEqual(20);
    expect(attractions.filter((p) => p.access === "car").length).toBeGreaterThanOrEqual(8);
  });

  it("uses only tags from the published interest vocabulary", () => {
    const allowed = new Set<string>([...ALMATY_INTERESTS, "base"]);
    for (const poi of pack.pois) for (const tag of poi.tags) expect(allowed.has(tag)).toBe(true);
  });

  it("keeps the hiking-only lake off the road graph", () => {
    expect(pack.pois.find((p) => p.id === "kolsai-2")?.access).toBe("walk");
    expect(pack.edges.some((e) => e.from === "kolsai-2" || e.to === "kolsai-2")).toBe(false);
  });

  it("stays well under the 20 MB pack target", () => {
    expect(totalBytes).toBeLessThan(20 * 1024 * 1024);
  });

  it("detects a straight-line geometry presented as a road", () => {
    const edge = pack.edges[0];
    const from = pack.pois.find((p) => p.id === edge.from)?.coordinates;
    const to = pack.pois.find((p) => p.id === edge.to)?.coordinates;
    const fake = {
      type: "FeatureCollection",
      features: [{ type: "Feature", id: edge.geometryId, properties: { edgeId: edge.id, from: edge.from, to: edge.to }, geometry: { type: "LineString", coordinates: [from, to] } }],
    };
    expect(findGeometryIssues({ ...pack, edges: [edge] }, fake)).toContain(
      `edge ${edge.id} geometry is a straight segment for a ${edge.distanceM} m road`,
    );
  });
});

describe("planner on the built pack", () => {
  it("plans the demo scenario with distinct plans per profile in under 2 s", () => {
    const started = performance.now();
    const results = planAllProfiles(DEMO_TRIP_INPUT, pack, DEMO_NOW);
    const elapsed = performance.now() - started;
    expect(elapsed).toBeLessThan(2000);

    const plans = results.flatMap((r) => (r.result.ok ? r.result.plans : []));
    expect(plans.length).toBeGreaterThanOrEqual(2);
    expect(new Set(plans.map((p) => equivalenceKey(p, pack))).size).toBe(plans.length);
    for (const plan of plans) {
      expect(plan.cost.total + DEMO_TRIP_INPUT.reserveKzt).toBeLessThanOrEqual(DEMO_TRIP_INPUT.budgetKzt);
      expect(plan.edgeIds.every((id) => pack.edges.some((e) => e.id === id))).toBe(true);
    }
  });

  it("is deterministic on the built pack", () => {
    expect(planTrip(DEMO_TRIP_INPUT, pack, DEMO_NOW)).toEqual(planTrip(DEMO_TRIP_INPUT, pack, DEMO_NOW));
  });

  it("references geometry for every edge of a returned plan", () => {
    const result = planTrip(DEMO_TRIP_INPUT, pack, DEMO_NOW);
    if (!result.ok) throw new Error(result.message);
    const ids = new Set((geometry as { features: { id: string }[] }).features.map((f) => f.id));
    for (const edgeId of result.plans[0].edgeIds) {
      const edge = pack.edges.find((e) => e.id === edgeId);
      expect(edge && ids.has(edge.geometryId)).toBe(true);
    }
  });
});
