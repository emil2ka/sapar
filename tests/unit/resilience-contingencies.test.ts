import { describe, expect, it } from "vitest";
import { assumedClosure, computeContingencies, contingencySteps, contingencyStepCount, contingencyTargets } from "@/components/resilience/engine/resilience";
import { draftFor, planBView } from "@/components/resilience/contingency-view";
import { nextTask, runSteps, type ContingencyReport } from "@/components/resilience/contingency-job";
import { acceptPreview } from "@/components/trip/trip-commands";
import { createTemporaryMemoryTripRepository } from "@/components/trip/temporary-memory-trip-repository";
import { attractionsAhead, changesFromDraft, EMPTY_DRAFT } from "@/components/trip/trip-replan";
import { fitsBudget } from "@/domain/costs";
import { acceptProposal, replan, tripFingerprint } from "@/domain/planner";
import { PlanSchema } from "@/domain/schemas";
import type { TravelEvent, Trip } from "@/domain/types";
import { advance, BUILT_PACK, juryTrip, manyTrips, NOW, plannedTrip, withExpense } from "./resilience-fixtures";

const TRIPS = manyTrips();

const reports = new Map<Trip, Promise<ContingencyReport>>();
function reportOf(trip: Trip): Promise<ContingencyReport> {
  const known = reports.get(trip);
  if (known) return known;
  const options = { signal: new AbortController().signal, onProgress: () => {} };
  const report = runSteps({ trip, pack: BUILT_PACK, events: [], now: NOW }, options, () => Promise.resolve());
  reports.set(trip, report);
  return report;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

describe("computeContingencies on the jury's plan", () => {
  it("answers every place and night ahead once", () => {
    const rows = computeContingencies(juryTrip(), BUILT_PACK, [], NOW);
    expect(rows.map((row) => [row.poiId, row.outcome])).toEqual([
      ["black-canyon", "ok"],
      ["kolsai-1", "drops_required"],
      ["moon-canyon", "ok"],
      ["charyn", "drops_required"],
      ["kok-tobe", "ok"],
      ["medeu", "ok"],
      ["saty", "none"],
      ["esik", "ok"],
    ]);
  });

  it("releases only the required place it is about", () => {
    const charyn = computeContingencies(juryTrip(), BUILT_PACK, [], NOW).find((row) => row.poiId === "charyn");
    expect(charyn?.proposal?.changes).toEqual({ releaseRequiredPoiIds: ["charyn"] });
    expect(charyn?.proposal?.plan.stops.map((stop) => stop.poiId)).toContain("kolsai-1");
  });

  it("tells a search that stopped at its limit from a proof", async () => {
    const saty = (await reportOf(juryTrip())).cases.find((row) => row.poiId === "saty");
    expect(saty).toMatchObject({ kind: "night", outcome: "none", failure: "search_exhausted" });
  });

  it("does not claim an answer for a town that is also the end of the trip", () => {
    const trip = plannedTrip();
    const targets = contingencyTargets(trip, BUILT_PACK);
    expect(targets.uncheckedNights).toEqual(["almaty"]);
    expect(computeContingencies(trip, BUILT_PACK, [], NOW).some((row) => row.poiId === "almaty")).toBe(false);
  });

  it("has nothing to do when nothing is ahead", () => {
    const done = advance(juryTrip(), 99);
    expect(contingencyStepCount(done, BUILT_PACK)).toBe(0);
    expect(computeContingencies(done, BUILT_PACK, [], NOW)).toEqual([]);
  });

  it("keeps real closures in force while it assumes another", () => {
    const closed: TravelEvent = { ...assumedClosure("medeu", NOW), id: "real", source: "official" };
    const row = computeContingencies(juryTrip(), BUILT_PACK, [closed], NOW).find((item) => item.poiId === "charyn");
    expect(row?.proposal?.plan.stops.some((stop) => stop.poiId === "medeu")).toBe(false);
  });

  it("gives up honestly when the money is gone", () => {
    const broke = withExpense(juryTrip(), "other", 60_000);
    const rows = computeContingencies(broke, BUILT_PACK, [], NOW);
    expect(rows.every((row) => row.outcome === "none" && row.proposal === null)).toBe(true);
  });
});

describe("computeContingencies: properties over many trips", () => {
  it.each(TRIPS)("$name", async ({ trip }) => {
    const events: TravelEvent[] = [];
    deepFreeze([trip, BUILT_PACK, events]);
    const before = JSON.stringify(trip);
    const rows = computeContingencies(trip, BUILT_PACK, events, NOW);

    // Deterministic, without side effects, and nothing assumed leaks into the inputs.
    const { cases } = await reportOf(trip);
    expect(cases.map(({ poiId, outcome, proposal }) => ({ poiId, outcome, proposal }))).toEqual(rows);
    expect(JSON.stringify(trip)).toBe(before);
    expect(events).toEqual([]);
    expect(JSON.stringify(rows)).not.toContain("assumed-closure");

    expect(rows.filter((row) => !BUILT_PACK.overnightBaseIds.includes(row.poiId)).map((row) => row.poiId)).toEqual([
      ...new Set(attractionsAhead(trip, BUILT_PACK).map((stop) => stop.poiId)),
    ]);
    for (const { poiId, outcome, proposal } of rows) {
      expect(proposal === null).toBe(outcome === "none");
      if (!proposal) continue;
      expect(PlanSchema.safeParse(proposal.plan).success).toBe(true);
      expect(fitsBudget(proposal.plan.cost, trip.input)).toBe(true);
      expect(proposal.fingerprint).toBe(tripFingerprint(trip));
      expect(proposal.plan.stops.some((stop) => stop.poiId === poiId && stop.status === "planned")).toBe(false);
      // What was already done stays done.
      for (const stop of trip.activePlan.stops.filter((s) => s.status === "visited")) expect(proposal.plan.stops).toContainEqual(stop);
      const stillRequired = trip.input.requiredPoiIds.filter((id) => !(outcome === "drops_required" && id === poiId));
      const reached = [...trip.visitedPoiIds, ...proposal.plan.stops.map((stop) => stop.poiId)];
      for (const id of stillRequired) expect(reached).toContain(id);
      expect(outcome === "drops_required").toBe(trip.input.requiredPoiIds.includes(poiId));
    }
  });

  it.each(TRIPS)("$name: the sheet's question gives the route that was promised", async ({ trip }) => {
    const { cases } = await reportOf(trip);
    for (const source of cases) {
      const draft = draftFor(source);
      const changes = changesFromDraft(trip, draft);
      if (!changes.ok) throw new Error(changes.code);
      const events = draft.noNightPoiIds.map((id) => assumedClosure(id, NOW));
      const result = replan(trip, BUILT_PACK, events, changes.changes, NOW);
      expect(result.ok).toBe(source.proposal !== null);
      if (result.ok) expect(result.proposal.plan.stops).toEqual(source.proposal?.plan.stops);
    }
  });
});

describe("accepting a plan B", () => {
  it("goes through the E5 preview, remembers the place as avoided and writes no event", async () => {
    const trip = juryTrip();
    const repository = createTemporaryMemoryTripRepository();
    await repository.saveTrip(trip);
    const changes = changesFromDraft(trip, draftFor({ kind: "place", poiId: "charyn", required: true }));
    if (!changes.ok) throw new Error(changes.code);
    const result = replan(trip, BUILT_PACK, BUILT_PACK.events, changes.changes, NOW);
    if (!result.ok) throw new Error(result.code);

    const accepted = await acceptPreview(repository, { trip, events: BUILT_PACK.events, now: NOW }, result.proposal, NOW);
    if (!accepted.ok) throw new Error(accepted.code);
    expect(accepted.trip.activePlan.revision).toBe(1);
    expect(accepted.trip.input.avoidPoiIds).toEqual(["charyn"]);
    expect(accepted.trip.input.requiredPoiIds).toEqual(["kolsai-1"]);
    const again = replan(accepted.trip, BUILT_PACK, [], {}, NOW);
    expect(again.ok && again.proposal.plan.stops.some((stop) => stop.poiId === "charyn")).toBe(false);
  });

  it("refuses a plan B computed before the trip changed", () => {
    const trip = juryTrip();
    const [first] = computeContingencies(trip, BUILT_PACK, [], NOW);
    if (!first.proposal) throw new Error("no plan B");
    const changed = withExpense(trip, "food", 500);
    expect(acceptProposal(changed, first.proposal, NOW)).toMatchObject({ ok: false, code: "stale_revision" });
  });

  it("assumes a missing night only inside the sheet", () => {
    expect(draftFor({ kind: "night", poiId: "esik", required: false })).toEqual({ ...EMPTY_DRAFT, noNightPoiIds: ["esik"] });
    const changes = changesFromDraft(juryTrip(), draftFor({ kind: "night", poiId: "esik", required: false }));
    expect(changes).toEqual({ ok: true, changes: {} });
  });
});

describe("planBView", () => {
  it("counts the jury's plan without percentages and keeps 'only by releasing' apart", async () => {
    const trip = juryTrip();
    const view = planBView(trip, BUILT_PACK, await reportOf(trip));
    expect(view.summary).toEqual({
      places: { total: 6, withPlanB: 6, onlyByRelease: 2, roadOnly: 0 },
      nights: { total: 2, withPlanB: 1 },
      uncheckedNights: [],
    });
    expect(view.baselineChanges).toBe(false);
    expect(view.baselineFailed).toBe(false);
    const charyn = view.places.find((row) => row.source.poiId === "charyn");
    expect(charyn).toMatchObject({ droppedPoiIds: [], addedPoiIds: ["bartogay"], delta: { costKzt: -285, driveMin: 139 } });
    const esik = view.nights.find((row) => row.source.poiId === "esik");
    expect(esik?.nightChanges.length).toBeGreaterThan(0);
  });

  it("does not call an empty road home a plan B", async () => {
    // Economy drops every place at any recompute: a known issue of the core, shown as it is.
    const trip = plannedTrip({ profile: "economy" });
    const view = planBView(trip, BUILT_PACK, await reportOf(trip));
    expect(view.summary.places).toEqual({ total: 3, withPlanB: 0, onlyByRelease: 0, roadOnly: 3 });
    expect(view.baselineChanges).toBe(true);
    expect(view.places.every((row) => row.delta === null)).toBe(true);
  });

  it("says when the route cannot be recomputed at all", async () => {
    const trip = withExpense(juryTrip(), "other", 60_000);
    const view = planBView(trip, BUILT_PACK, await reportOf(trip));
    expect(view.baselineFailed).toBe(true);
    expect(view.summary.places.withPlanB).toBe(0);
    expect(view.places.every((row) => row.draft === null && row.failure === "infeasible")).toBe(true);
  });

  it.each(TRIPS)("$name: the counts add up and no row offers what it does not have", async ({ trip }) => {
    const view = planBView(trip, BUILT_PACK, await reportOf(trip));
    const { places, nights } = view.summary;
    expect(places.withPlanB + places.roadOnly).toBeLessThanOrEqual(places.total);
    expect(places.onlyByRelease).toBeLessThanOrEqual(places.withPlanB);
    expect(nights.withPlanB).toBeLessThanOrEqual(nights.total);
    for (const row of [...view.places, ...view.nights]) {
      expect(row.draft === null).toBe(row.kind === "none");
      expect(row.droppedPoiIds).not.toContain(row.source.poiId);
      if (row.kind === "road_only") expect(row.placesAhead).toBe(0);
    }
  });
});

describe("runSteps", () => {
  it("reports progress up to the total and gives the same answer as the plain function", async () => {
    const trip = juryTrip();
    const seen: string[] = [];
    const report = await runSteps(
      { trip, pack: BUILT_PACK, events: [], now: NOW },
      { signal: new AbortController().signal, onProgress: ({ done, total }) => seen.push(`${done}/${total}`) },
      nextTask,
    );
    expect(seen).toEqual(Array.from({ length: 10 }, (_, i) => `${i}/9`));
    expect(report.cases.map(({ poiId, outcome, proposal }) => ({ poiId, outcome, proposal }))).toEqual(computeContingencies(trip, BUILT_PACK, [], NOW));
    expect([...contingencySteps(trip, BUILT_PACK, [], NOW)]).toHaveLength(contingencyStepCount(trip, BUILT_PACK));
  });

  it("stops between two steps when it is cancelled", async () => {
    const controller = new AbortController();
    let done = 0;
    const run = runSteps(
      { trip: juryTrip(), pack: BUILT_PACK, events: [], now: NOW },
      {
        signal: controller.signal,
        onProgress: (progress) => {
          done = progress.done;
          if (done === 2) controller.abort();
        },
      },
      nextTask,
    );
    await expect(run).rejects.toThrow();
    expect(done).toBe(2);
  });
});
