import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { markSkipped, markVisited } from "@/components/trip/trip-actions";
import { acceptPreview, runTripAction } from "@/components/trip/trip-commands";
import {
  activeEvents,
  attractionsAhead,
  changesFromDraft,
  demoClosures,
  EMPTY_DRAFT,
  failureCause,
  isPastDailyLimit,
  isPreviewStale,
  releasableRequired,
  remainingFieldText,
  reviewProposal,
  unmarkedAttractions,
} from "@/components/trip/trip-replan";
import { createTemporaryMemoryTripRepository } from "@/components/trip/temporary-memory-trip-repository";
import { TripRepositoryError } from "@/components/trip/trip-repository-port";
import type { Proposal, ReplanChanges } from "@/domain/contracts";
import { DEMO_PACK as PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW as NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import { createTrip, planTrip, replan } from "@/domain/planner";
import { RegionPackSchema } from "@/domain/schemas";
import type { RegionPack, TravelEvent, Trip, TripInput } from "@/domain/types";

const BUILT_PACK: RegionPack = RegionPackSchema.parse(JSON.parse(readFileSync("public/packs/almaty/pack.json", "utf8")));
const LATER = "2026-12-06T03:00:00Z";

/** Demo plan: day 1 Charyn → night in Saty; day 2 Kolsai → night in Almaty; day 3 at home. */
function demoTrip(input: Partial<TripInput> = {}, pack: RegionPack = PACK): Trip {
  const full = { ...DEMO_TRIP_INPUT, ...input };
  const result = planTrip(full, pack, NOW);
  if (!result.ok) throw new Error(result.message);
  return createTrip("trip-1", full, result.plans[0], NOW);
}

function propose(trip: Trip, changes: ReplanChanges = {}, events: TravelEvent[] = [], pack: RegionPack = PACK, now = NOW): Proposal {
  const result = replan(trip, pack, events, changes, now);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.proposal;
}

function withExpense(trip: Trip, category: string, amountKzt: number): Trip {
  return { ...trip, expenses: [...trip.expenses, { id: `x${trip.expenses.length}`, tripId: trip.id, category, amountKzt, createdAt: LATER }] };
}

describe("form to changes", () => {
  it("sends nothing when nothing was edited, even after overspending", () => {
    expect(changesFromDraft(demoTrip(), EMPTY_DRAFT)).toEqual({ ok: true, changes: {} });
    const broke = withExpense(demoTrip(), "food", 130_000);
    expect(remainingFieldText(broke)).toBe("0");
    expect(changesFromDraft(broke, EMPTY_DRAFT)).toEqual({ ok: true, changes: {} });
  });

  it("converts the remaining amount to a new total", () => {
    const trip = withExpense(demoTrip(), "fuel", 9000);
    expect(changesFromDraft(trip, { ...EMPTY_DRAFT, remainingText: "70 000" })).toEqual({ ok: true, changes: { budgetKzt: 79_000 } });
    expect(changesFromDraft(trip, { ...EMPTY_DRAFT, remainingText: "91000" })).toEqual({ ok: true, changes: {} });
    expect(changesFromDraft(trip, { ...EMPTY_DRAFT, remainingText: "много" })).toEqual({ ok: false, code: "not_a_number" });
    expect(changesFromDraft(trip, { ...EMPTY_DRAFT, remainingText: "900" })).toEqual({ ok: false, code: "below_reserve" });
  });

  it("passes avoided and released places", () => {
    const draft = { ...EMPTY_DRAFT, avoidPoiIds: ["charyn"], releasePoiIds: ["kolsai-1"] };
    expect(changesFromDraft(demoTrip(), draft)).toEqual({
      ok: true,
      changes: { avoidPoiIds: ["charyn"], releaseRequiredPoiIds: ["kolsai-1"] },
    });
  });

  it("offers only what is still ahead", () => {
    const trip = demoTrip({ requiredPoiIds: ["charyn", "kolsai-1"] });
    expect(attractionsAhead(trip, PACK).map((s) => s.poiId)).toEqual(["charyn", "kolsai-1"]);
    const here: Trip = { ...trip, currentPoiId: "charyn", currentMinute: 700 };
    expect(attractionsAhead(here, PACK).map((s) => s.poiId)).toEqual(["kolsai-1"]);
    expect(unmarkedAttractions(here, PACK).map((s) => s.poiId)).toEqual(["charyn"]);
    const visited = markVisited(here, 0, PACK, LATER);
    if (!visited.ok) throw new Error(visited.code);
    expect(unmarkedAttractions(visited.trip, PACK)).toEqual([]);
    expect(releasableRequired(visited.trip)).toEqual(["kolsai-1"]);
  });
});

describe("review", () => {
  it("an unchanged route is 'same' and has no marks", () => {
    const trip = demoTrip();
    const review = reviewProposal(trip, propose(trip), PACK);
    expect(review).toMatchObject({ kind: "same", addedPoiIds: [], removedPoiIds: [], movedPoiIds: [], coreDiffReliable: true });
    expect(review.days.flatMap((d) => [...d.before, ...d.after]).every((item) => item.mark === null)).toBe(true);
  });

  it("a new budget alone keeps the route 'same'", () => {
    const trip = demoTrip();
    expect(reviewProposal(trip, propose(trip, { budgetKzt: 120_000 }), PACK).kind).toBe("same");
  });

  it("a closure is 'changed', marked on both sides and agrees with the core", () => {
    const trip = demoTrip();
    const review = reviewProposal(trip, propose(trip, {}, demoClosures(["kolsai-1"], NOW)), PACK);
    expect(review).toMatchObject({ kind: "changed", removedPoiIds: ["kolsai-1"], coreDiffReliable: true });
    const before = review.days.flatMap((d) => d.before);
    expect(before.find((item) => item.stop.poiId === "kolsai-1")?.mark).toBe("removed");
    expect(review.days.flatMap((d) => d.after).some((item) => item.stop.poiId === "kolsai-1")).toBe(false);
  });

  it("the same places at later times are 'timing', not a new route and not 'same'", () => {
    const trip: Trip = { ...demoTrip(), currentMinute: 500 };
    const review = reviewProposal(trip, propose(trip), PACK);
    expect(review.kind).toBe("timing");
    expect(review.days[0].after[0]).toMatchObject({ mark: "time" });
  });

  it("history is the same on both sides", () => {
    const visited = markVisited(demoTrip(), 0, PACK, LATER);
    if (!visited.ok) throw new Error(visited.code);
    const review = reviewProposal(visited.trip, propose(visited.trip, { avoidPoiIds: ["kolsai-1"] }), PACK);
    expect(review.removedPoiIds).toEqual(["kolsai-1"]);
    expect(review.days[0].before[0]).toEqual(review.days[0].after[0]);
  });

  it("KNOWN CORE ISSUE: starting the day at tonight's base makes the core's diff wrong; the review says so", () => {
    // Day 1 of this plan ends in Almaty, where it starts. The core takes that night for reached: the route
    // it returns is the same, yet its diff calls Big Almaty Lake added. Once B fixes it, expect `true` here.
    const trip = demoTrip({ profile: "economy", requiredPoiIds: ["charyn"], days: 3, dailyMinutes: 720, startDate: "2026-06-20" }, BUILT_PACK);
    expect(trip.activePlan.stops.some((stop) => stop.day === 1 && stop.poiId === "almaty")).toBe(true);
    const proposal = propose(trip, {}, [], BUILT_PACK);
    const review = reviewProposal(trip, proposal, BUILT_PACK);
    expect(review.coreDiffReliable).toBe(false);
    expect(review).toMatchObject({ kind: "same", addedPoiIds: [], removedPoiIds: [] });
  });
});

describe("failures", () => {
  const fail = (trip: Trip, changes: ReplanChanges = {}, events: TravelEvent[] = [], pack: RegionPack = PACK) => {
    const result = replan(trip, pack, events, changes, NOW);
    if (result.ok) throw new Error("expected a failure");
    return failureCause(result, trip, pack);
  };

  it("names the budget, a blocked required place and a pack mismatch", () => {
    expect(fail(demoTrip(), { budgetKzt: 60_000 })).toMatchObject({ kind: "budget_committed", reserveKzt: 10_000, budgetKzt: 60_000 });
    expect(fail(demoTrip({ requiredPoiIds: ["kolsai-1"] }), {}, demoClosures(["kolsai-1"], NOW))).toEqual({
      kind: "required_blocked",
      poiIds: ["kolsai-1"],
    });
    expect(fail(demoTrip(), {}, [], { ...PACK, version: "demo-9" })).toEqual({ kind: "pack_version" });
  });

  it("past the daily limit on the last day: the core gives the road home instead of a failure", () => {
    const trip: Trip = { ...demoTrip({ budgetKzt: 200_000 }), currentPoiId: "charyn", currentDay: 3, currentMinute: 19 * 60, visitedPoiIds: ["charyn"] };
    expect(isPastDailyLimit(trip, PACK)).toBe(true);
    const result = replan(trip, PACK, [], {}, NOW);
    expect(result.ok && result.proposal.diff.reasonCodes).toContain("emergency_route_home");
  });

  it("does not blame the clock when there is time left", () => {
    expect(isPastDailyLimit(demoTrip(), PACK)).toBe(false);
  });
});

describe("events", () => {
  it("demo closures are labelled, confirmed only as demo, and expire", () => {
    const [event] = demoClosures(["charyn"], NOW);
    expect(event).toMatchObject({ source: "demo", status: "confirmed", poiId: "charyn" });
    expect(event.description).toContain("Демо");
    expect(activeEvents([event], NOW)).toHaveLength(1);
    expect(activeEvents([event], LATER)).toHaveLength(0);
  });

  it("a preview is stale when an event expired or a stop mark changed meanwhile", () => {
    const trip = demoTrip();
    const base = { trip, events: demoClosures(["charyn"], NOW), now: NOW };
    expect(isPreviewStale(base, trip, NOW)).toBe(false);
    expect(isPreviewStale(base, trip, LATER)).toBe(true);
    const skipped = markSkipped(trip, 0, PACK, NOW);
    if (!skipped.ok) throw new Error(skipped.code);
    expect(isPreviewStale(base, skipped.trip, NOW)).toBe(true);
  });
});

describe("accepting a preview", () => {
  async function stored(trip: Trip = demoTrip()) {
    const repository = createTemporaryMemoryTripRepository();
    await repository.saveTrip(trip);
    return { repository, trip, base: { trip, events: [], now: NOW } };
  }

  it("creates one revision and keeps history and expenses", async () => {
    const visited = markVisited(demoTrip(), 0, PACK, NOW);
    if (!visited.ok) throw new Error(visited.code);
    const { repository, trip, base } = await stored(withExpense(visited.trip, "fuel", 5000));
    const outcome = await acceptPreview(repository, base, propose(trip, { budgetKzt: 120_000 }), LATER);
    expect(outcome.ok).toBe(true);
    const next = await repository.getTrip(trip.id);
    expect(next?.activePlan.revision).toBe(1);
    expect(next?.previousPlans).toEqual([trip.activePlan]);
    expect(next?.input.budgetKzt).toBe(120_000);
    expect(next?.expenses).toEqual(trip.expenses);
    expect(next?.visitedPoiIds).toEqual(["charyn"]);
    expect(next?.activePlan.stops[0]).toEqual(trip.activePlan.stops[0]);
  });

  it("refuses a second accept, a new expense and a new mark", async () => {
    const twice = await stored();
    const proposal = propose(twice.trip);
    expect((await acceptPreview(twice.repository, twice.base, proposal, LATER)).ok).toBe(true);
    expect(await acceptPreview(twice.repository, twice.base, proposal, LATER)).toEqual({ ok: false, code: "stale" });

    const paid = await stored();
    const withRow = withExpense(paid.trip, "food", 100);
    await paid.repository.addExpense(withRow, withRow.expenses[0]);
    expect(await acceptPreview(paid.repository, paid.base, propose(paid.trip), LATER)).toEqual({ ok: false, code: "stale" });

    const marked = await stored();
    await runTripAction(marked.repository, marked.trip.id, (trip) => markSkipped(trip, 0, PACK, NOW));
    expect(await acceptPreview(marked.repository, marked.base, propose(marked.trip), LATER)).toEqual({ ok: false, code: "stale" });
    expect((await marked.repository.getTrip(marked.trip.id))?.activePlan.revision).toBe(0);
  });

  it("computing a preview changes nothing in storage", async () => {
    const { repository, trip } = await stored();
    propose(trip, { avoidPoiIds: ["charyn"] });
    expect(await repository.getTrip(trip.id)).toEqual(trip);
  });

  it("reports a trip that is gone", async () => {
    const trip = demoTrip();
    const outcome = await acceptPreview(createTemporaryMemoryTripRepository(), { trip, events: [], now: NOW }, propose(trip), LATER);
    expect(outcome).toEqual({ ok: false, code: "missing" });
  });
});

describe("temporary repository", () => {
  it("says it does not persist, lists the latest first and notifies", async () => {
    const repository = createTemporaryMemoryTripRepository();
    expect(repository.persistent).toBe(false);
    let calls = 0;
    const off = repository.subscribe(() => (calls += 1));
    await repository.saveTrip(demoTrip());
    await repository.saveTrip({ ...demoTrip(), id: "trip-2", updatedAt: LATER });
    expect((await repository.listTrips()).map((t) => t.id)).toEqual(["trip-2", "trip-1"]);
    off();
    await repository.saveTrip({ ...demoTrip(), id: "trip-3" });
    expect(calls).toBe(2);
    expect(await repository.getTrip("nope")).toBeNull();
  });

  it("saveTrip never changes stored expenses and refuses another revision or an invalid trip", async () => {
    const repository = createTemporaryMemoryTripRepository();
    const trip = demoTrip();
    await repository.saveTrip(trip);
    const paid = withExpense(trip, "fuel", 5000);
    await repository.addExpense(paid, paid.expenses[0]);
    await repository.saveTrip(trip);
    expect((await repository.getTrip(trip.id))?.expenses).toHaveLength(1);

    const other = { ...trip, activePlan: { ...trip.activePlan, revision: 3 } };
    await expect(repository.saveTrip(other)).rejects.toMatchObject({ code: "stale_revision" });
    await expect(repository.saveTrip({ ...trip, currentMinute: -1 })).rejects.toBeInstanceOf(TripRepositoryError);
    await expect(repository.addExpense(paid, paid.expenses[0])).rejects.toMatchObject({ code: "duplicate_expense" });
    await repository.removeExpense(trip, paid.expenses[0].id);
    expect((await repository.getTrip(trip.id))?.expenses).toEqual([]);
  });

  it("gives out copies, so a screen cannot change what is stored", async () => {
    const repository = createTemporaryMemoryTripRepository();
    await repository.saveTrip(demoTrip());
    const copy = await repository.getTrip("trip-1");
    copy?.visitedPoiIds.push("charyn");
    expect((await repository.getTrip("trip-1"))?.visitedPoiIds).toEqual([]);
  });

  it("acceptTripRevision is compare-and-set", async () => {
    const repository = createTemporaryMemoryTripRepository();
    const trip = demoTrip();
    await repository.saveTrip(trip);
    const next = { ...trip, activePlan: { ...trip.activePlan, revision: 1 }, previousPlans: [trip.activePlan] };
    expect(await repository.acceptTripRevision(next, 7)).toEqual({ ok: false, code: "stale_revision" });
    expect(await repository.acceptTripRevision({ ...next, currentMinute: 900 }, 0)).toEqual({ ok: false, code: "stale_revision" });
    expect(await repository.acceptTripRevision({ ...next, id: "other" }, 0)).toEqual({ ok: false, code: "not_found" });
    expect(await repository.acceptTripRevision(next, 0)).toEqual({ ok: true });
  });

  it("commands run one after another", async () => {
    const repository = createTemporaryMemoryTripRepository();
    await repository.saveTrip(demoTrip());
    const [first, second] = await Promise.all([
      runTripAction(repository, "trip-1", (trip) => markVisited(trip, 0, PACK, NOW)),
      runTripAction(repository, "trip-1", (trip) => markVisited(trip, 1, PACK, NOW)),
    ]);
    expect([first.ok, second.ok]).toEqual([true, true]);
    expect((await repository.getTrip("trip-1"))?.currentDay).toBe(2);
  });
});
