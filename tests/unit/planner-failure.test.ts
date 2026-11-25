import { describe, expect, it } from "vitest";
import { failureReason, sharedFailure } from "@/components/planner/failure";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import type { Failure } from "@/domain/contracts";
import { planAllProfiles, planTrip } from "@/domain/planner";
import type { RegionPack, TripInput } from "@/domain/types";

function failureOf(input: Partial<TripInput>, pack: RegionPack = DEMO_PACK): Failure {
  const result = planTrip({ ...DEMO_TRIP_INPUT, ...input }, pack, DEMO_NOW);
  if (result.ok) throw new Error("expected a failure");
  return result;
}

describe("failureReason on real planner failures", () => {
  it("explains a budget that food, lodging and reserve already exceed", () => {
    expect(failureReason(failureOf({ budgetKzt: 50_000 }))).toEqual({
      kind: "budget_below_fixed_costs",
      foodKzt: 36_000,
      lodgingKzt: 30_000,
      reserveKzt: 10_000,
      budgetKzt: 50_000,
      shortfallKzt: 26_000,
    });
  });

  it("names the required place and why it is unavailable", () => {
    expect(failureReason(failureOf({ requiredPoiIds: ["kaindy"] }))).toEqual({
      kind: "required_unavailable",
      places: [{ poiId: "kaindy", block: "no_car_access" }],
    });
    expect(failureReason(failureOf({ requiredPoiIds: ["saty"] }))).toEqual({
      kind: "required_unavailable",
      places: [{ poiId: "saty", block: "base" }],
    });
  });

  it("reports places the pack does not have", () => {
    expect(failureReason(failureOf({ requiredPoiIds: ["gone"] }))).toEqual({ kind: "unknown_places", poiIds: ["gone"] });
  });

  it("names the fields of an invalid input", () => {
    expect(failureReason(failureOf({ days: 0 }))).toEqual({ kind: "invalid_fields", fields: ["days"] });
  });

  it("recognises a damaged pack", () => {
    const pack: RegionPack = { ...DEMO_PACK, overnightBaseIds: ["gone"] };
    expect(failureReason(failureOf({}, pack))).toEqual({ kind: "invalid_pack" });
  });

  it("says there is no road when the start is cut off", () => {
    const pack: RegionPack = { ...DEMO_PACK, edges: [] };
    expect(failureReason(failureOf({ startId: "saty" }, pack))).toEqual({ kind: "no_road", fromId: "saty", endId: "almaty" });
  });
});

describe("failureReason on failures built by hand", () => {
  const failure = (patch: Partial<Failure>): Failure => ({ ok: false, code: "infeasible", message: "Сообщение", ...patch });

  it("keeps a stopped search apart from a proven dead end", () => {
    const details = { expansions: 20_001 };
    expect(failureReason(failure({ code: "search_exhausted", details }))).toEqual({ kind: "search_limit" });
    expect(failureReason(failure({ code: "infeasible", details }))).toEqual({ kind: "no_combination" });
  });

  it("does not guess a reason it was not given", () => {
    expect(failureReason(failure({}))).toEqual({ kind: "other", message: "Сообщение" });
    expect(failureReason(failure({ details: { something: 1 } }))).toEqual({ kind: "other", message: "Сообщение" });
  });

  it("marks an unfamiliar block reason as unknown", () => {
    const details = { required: [{ id: "charyn", reason: "новая причина" }] };
    expect(failureReason(failure({ details }))).toEqual({
      kind: "required_unavailable",
      places: [{ poiId: "charyn", block: "unknown" }],
    });
  });
});

describe("sharedFailure", () => {
  const failures = (input: TripInput) =>
    planAllProfiles(input, DEMO_PACK, DEMO_NOW).flatMap(({ result }) => (result.ok ? [] : [result]));

  it("finds the one reason all profiles share", () => {
    const all = failures({ ...DEMO_TRIP_INPUT, budgetKzt: 50_000 });
    expect(all).toHaveLength(3);
    expect(sharedFailure(all)).toBe(all[0]);
  });

  it("keeps different failures apart", () => {
    const base: Failure = { ok: false, code: "infeasible", message: "", details: { expansions: 1 } };
    expect(sharedFailure([base, { ...base, code: "search_exhausted" }])).toBeNull();
    expect(sharedFailure([])).toBeNull();
  });
});
