import { describe, expect, it } from "vitest";
import { ReportPayloadSchema, ExtractResponseSchema } from "@/domain/contracts";
import { findPackIntegrityIssues, validatePack } from "@/domain/pack";
import { PoiSchema, TravelEventSchema, TripInputSchema } from "@/domain/schemas";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";

describe("demo fixtures", () => {
  it("demo pack passes schema and integrity validation", () => {
    const result = validatePack(DEMO_PACK);
    expect(result).toEqual({ ok: true, pack: DEMO_PACK });
  });

  it("every POI is labeled demo and every edge comes from a provider", () => {
    expect(DEMO_PACK.pois.every((p) => p.provenance.source === "demo")).toBe(true);
    expect(DEMO_PACK.edges.every((e) => e.provenance.source === "provider")).toBe(true);
  });

  it("routable nodes form a complete directed graph; display-only Kaindy has no edges", () => {
    const routable = ["almaty", "charyn", "kolsai-1", "saty"];
    expect(DEMO_PACK.edges).toHaveLength(routable.length * (routable.length - 1));
    expect(DEMO_PACK.edges.some((e) => e.from === "kaindy" || e.to === "kaindy")).toBe(false);
  });

  it("demo trip input is valid", () => {
    expect(TripInputSchema.safeParse(DEMO_TRIP_INPUT).success).toBe(true);
  });
});

describe("schema rules", () => {
  const poi = DEMO_PACK.pois[1];

  it("keeps unknown fees as null instead of coercing to free", () => {
    const parsed = PoiSchema.parse({ ...poi, feePerPersonKzt: null });
    expect(parsed.feePerPersonKzt).toBeNull();
  });

  it("rejects non-integer KZT and out-of-range coordinates", () => {
    expect(PoiSchema.safeParse({ ...poi, feePerPersonKzt: 10.5 }).success).toBe(false);
    expect(PoiSchema.safeParse({ ...poi, coordinates: [43.2, 191] }).success).toBe(false);
  });

  it("rejects reserve greater than budget and more than 3 days", () => {
    expect(TripInputSchema.safeParse({ ...DEMO_TRIP_INPUT, reserveKzt: 200_000 }).success).toBe(false);
    expect(TripInputSchema.safeParse({ ...DEMO_TRIP_INPUT, days: 4 }).success).toBe(false);
  });

  it("requires an event to reference a POI or an edge", () => {
    const event = {
      id: "e1",
      type: "closure",
      severity: "critical",
      status: "unverified",
      confidence: 0.4,
      observedAt: "2026-12-05T03:00:00Z",
      expiresAt: "2026-12-05T09:00:00Z",
      source: "community",
      description: "Дорога перекрыта",
    };
    expect(TravelEventSchema.safeParse(event).success).toBe(false);
    expect(TravelEventSchema.safeParse({ ...event, poiId: "charyn" }).success).toBe(true);
  });
});

describe("pack integrity", () => {
  it("reports dangling references and bad edge ids", () => {
    const broken = {
      ...DEMO_PACK,
      edges: [{ ...DEMO_PACK.edges[0], id: "wrong", to: "nowhere" }],
      overnightBaseIds: ["missing-base"],
    };
    const issues = findPackIntegrityIssues(broken);
    expect(issues).toContain("edge id does not match from__to: wrong");
    expect(issues).toContain("edge wrong references unknown to: nowhere");
    expect(issues).toContain("unknown overnight base: missing-base");
  });

  it("returns readable issues for shape errors", () => {
    const result = validatePack({ ...DEMO_PACK, version: "" });
    expect(result.ok).toBe(false);
  });
});

describe("HTTP boundary schemas", () => {
  it("validates report payload length and UUID", () => {
    const payload = {
      id: "6f1c2b1e-8a4d-4c1e-9b7a-2f0e5d3c1a90",
      poiId: "charyn",
      text: "Парковка переполнена",
      candidates: [],
      createdAt: "2026-12-05T03:00:00Z",
    };
    expect(ReportPayloadSchema.safeParse(payload).success).toBe(true);
    expect(ReportPayloadSchema.safeParse({ ...payload, text: "x".repeat(1001) }).success).toBe(false);
    expect(ReportPayloadSchema.safeParse({ ...payload, id: "not-a-uuid" }).success).toBe(false);
  });

  it("accepts the extraction example from AGENTS.md §9", () => {
    const example = {
      events: [
        { type: "parking", severity: "warning", description: "Парковка переполнена", waitMinutes: null, priceKzt: null },
        { type: "toilet", severity: "warning", description: "Туалет закрыт", waitMinutes: null, priceKzt: null },
      ],
    };
    expect(ExtractResponseSchema.safeParse(example).success).toBe(true);
  });
});
