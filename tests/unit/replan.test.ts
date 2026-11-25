import { describe, expect, it } from "vitest";
import type { Proposal, ReplanResult } from "@/domain/contracts";
import { fuelCostKzt } from "@/domain/costs";
import { acceptProposal, createTrip, planTrip, replan, tripFingerprint } from "@/domain/planner";
import { actualSpendByCategory, REASON } from "@/domain/replan";
import type { Plan, TravelEvent, Trip } from "@/domain/types";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";

const LATER = "2026-12-06T03:00:00Z";

function firstPlan(): Plan {
  const result = planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW);
  if (!result.ok) throw new Error(result.message);
  return result.plans[0];
}

function proposalOf(result: ReplanResult): Proposal {
  if (!result.ok) throw new Error(`expected proposal, got ${result.code}: ${result.message}`);
  return result.proposal;
}

function confirmedClosure(poiId: string): TravelEvent {
  return {
    id: `closure-${poiId}`,
    poiId,
    type: "closure",
    severity: "critical",
    status: "confirmed",
    confidence: 1,
    observedAt: "2026-12-05T00:00:00Z",
    expiresAt: "2026-12-08T00:00:00Z",
    source: "demo",
    description: "Демо: объект закрыт",
  };
}

/** Demo plan: day 1 Charyn → night in Saty; day 2 Kolsai → night in Almaty; day 3 at home. */
function freshTrip(): Trip {
  const plan = firstPlan();
  expect(plan.stops.map((s) => `${s.day}:${s.poiId}`)).toEqual(["1:charyn", "1:saty", "2:kolsai-1", "2:almaty"]);
  return createTrip("trip-1", DEMO_TRIP_INPUT, plan, DEMO_NOW);
}

/** Traveler visited Charyn, slept in Saty, is there on the morning of day 2 and paid 9 000 KZT for fuel. */
function midTrip(): Trip {
  return {
    ...freshTrip(),
    currentPoiId: "saty",
    currentDay: 2,
    currentMinute: 480,
    visitedPoiIds: ["charyn"],
    expenses: [{ id: "exp-1", tripId: "trip-1", category: "fuel", amountKzt: 9000, createdAt: LATER }],
  };
}

describe("replan: closure flow (T05)", () => {
  it("drops a POI under a confirmed closure and explains why", () => {
    const trip = freshTrip();
    const proposal = proposalOf(replan(trip, DEMO_PACK, [confirmedClosure("kolsai-1")], {}, DEMO_NOW));
    expect(proposal.baseRevision).toBe(0);
    expect(proposal.plan.revision).toBe(1);
    expect(proposal.plan.stops.some((s) => s.poiId === "kolsai-1")).toBe(false);
    expect(proposal.diff.removedPoiIds).toEqual(["kolsai-1"]);
    expect(proposal.diff.reasonCodes).toContain(`${REASON.poiClosed}:kolsai-1`);
    expect(proposal.diff.costDeltaKzt).toBeLessThan(0);
  });

  it("preserves visited history, past overnights and actual expenses", () => {
    const trip = midTrip();
    const proposal = proposalOf(replan(trip, DEMO_PACK, [], {}, LATER));
    const plan = proposal.plan;

    expect(plan.stops.slice(0, 2)).toEqual([
      { ...trip.activePlan.stops[0], status: "visited" },
      { ...trip.activePlan.stops[1], status: "visited" },
    ]);
    expect(plan.edgeIds.slice(0, 2)).toEqual(["almaty__charyn", "charyn__saty"]);
    expect(plan.stops.filter((s) => s.poiId === "charyn")).toHaveLength(1);

    // Fuel = actual 9 000 (above the planned elapsed ≈ 8 257) + fuel for the rest; no double counting.
    const restDistance = 14_305 + 293_301; // saty → kolsai-1 → almaty
    expect(plan.cost.fuel).toBe(Math.round(9000 + fuelCostKzt(restDistance, DEMO_TRIP_INPUT)));
    expect(plan.cost.food).toBe(36_000);
    expect(plan.cost.lodging).toBe(30_000);
    expect(plan.cost.fees).toBe(6000);
    expect(proposal.diff.reasonCodes).toEqual([REASON.noRouteChange, REASON.spendingAbovePlan]);
  });

  it("uses planned elapsed cost when less was recorded, so unrecorded spending is not dropped", () => {
    const trip = { ...midTrip(), expenses: [] };
    const plan = proposalOf(replan(trip, DEMO_PACK, [], {}, LATER)).plan;
    expect(plan.cost.fuel).toBe(Math.round(fuelCostKzt(214_370 + 91_452 + 14_305 + 293_301, DEMO_TRIP_INPUT)));
  });

  it("returns the same route and zero delta when nothing changed", () => {
    const trip = freshTrip();
    const proposal = proposalOf(replan(trip, DEMO_PACK, [], {}, DEMO_NOW));
    expect(proposal.plan.stops).toEqual(trip.activePlan.stops);
    expect(proposal.plan.cost).toEqual(trip.activePlan.cost);
    expect(proposal.diff).toMatchObject({ addedPoiIds: [], removedPoiIds: [], costDeltaKzt: 0, driveDeltaMin: 0 });
    expect(proposal.diff.reasonCodes).toEqual([REASON.noRouteChange]);
  });

  it("accepting increments the revision, archives the old plan and applies the new budget", () => {
    const trip = midTrip();
    const proposal = proposalOf(replan(trip, DEMO_PACK, [], { budgetKzt: 120_000 }, LATER));
    const accepted = acceptProposal(trip, proposal, LATER);
    if (!accepted.ok) throw new Error(accepted.message);
    expect(accepted.trip.activePlan.revision).toBe(1);
    expect(accepted.trip.previousPlans).toEqual([trip.activePlan]);
    expect(accepted.trip.input.budgetKzt).toBe(120_000);
    expect(accepted.trip.updatedAt).toBe(LATER);
    expect(accepted.trip.expenses).toEqual(trip.expenses);
    expect(proposal.diff.reasonCodes).toContain(REASON.budgetChanged);
  });
});

describe("replan: proposals never mutate, stale ones are rejected (T06)", () => {
  it("replan leaves the trip untouched (reject = do nothing)", () => {
    const trip = midTrip();
    const before = structuredClone(trip);
    replan(trip, DEMO_PACK, [confirmedClosure("kolsai-1")], { budgetKzt: 90_000 }, LATER);
    expect(trip).toEqual(before);
  });

  it("rejects a proposal whose base revision is no longer active", () => {
    const trip = midTrip();
    const proposal = proposalOf(replan(trip, DEMO_PACK, [], {}, LATER));
    const accepted = acceptProposal(trip, proposal, LATER);
    if (!accepted.ok) throw new Error(accepted.message);
    expect(acceptProposal(accepted.trip, proposal, LATER)).toMatchObject({ ok: false, code: "stale_revision" });
  });

  it("rejects a proposal when expenses or position changed after it was computed", () => {
    const trip = midTrip();
    const proposal = proposalOf(replan(trip, DEMO_PACK, [], {}, LATER));
    const withExpense: Trip = {
      ...trip,
      expenses: [...trip.expenses, { id: "exp-2", tripId: "trip-1", category: "food", amountKzt: 4000, createdAt: LATER }],
    };
    expect(tripFingerprint(withExpense)).not.toBe(proposal.fingerprint);
    expect(acceptProposal(withExpense, proposal, LATER)).toMatchObject({ ok: false, code: "stale_revision" });
    expect(acceptProposal({ ...trip, currentMinute: 600 }, proposal, LATER)).toMatchObject({ ok: false, code: "stale_revision" });
  });
});

describe("replan: budget, avoidance and required stops", () => {
  it("returns a structured failure instead of inventing a route when the new budget is too low", () => {
    const result = replan(midTrip(), DEMO_PACK, [], { budgetKzt: 80_000 }, LATER);
    expect(result).toMatchObject({ ok: false, code: "infeasible" });
  });

  it("drops the remaining attraction when only a cheaper finish fits a lowered budget", () => {
    // Committed 78 000 + reserve 10 000 leaves room to drive home but not to add Kolsai.
    const proposal = proposalOf(replan(midTrip(), DEMO_PACK, [], { budgetKzt: 97_000 }, LATER));
    expect(proposal.diff.removedPoiIds).toEqual(["kolsai-1"]);
    expect(proposal.diff.reasonCodes).toContain(REASON.oldPlanOverBudget);
    expect(proposal.plan.cost.total + DEMO_TRIP_INPUT.reserveKzt).toBeLessThanOrEqual(97_000);
  });

  it("keeps avoided POIs out and persists the avoidance on accept", () => {
    const trip = freshTrip();
    const proposal = proposalOf(replan(trip, DEMO_PACK, [], { avoidPoiIds: ["kolsai-1"] }, DEMO_NOW));
    expect(proposal.diff.reasonCodes).toContain(`${REASON.avoided}:kolsai-1`);
    const accepted = acceptProposal(trip, proposal, DEMO_NOW);
    if (!accepted.ok) throw new Error(accepted.message);
    expect(accepted.trip.input.avoidPoiIds).toEqual(["kolsai-1"]);

    const next = proposalOf(replan(accepted.trip, DEMO_PACK, [], {}, DEMO_NOW));
    expect(next.plan.stops.some((s) => s.poiId === "kolsai-1")).toBe(false);
  });

  it("keeps a closed required stop blocking until the user releases it", () => {
    const trip = createTrip("trip-2", { ...DEMO_TRIP_INPUT, requiredPoiIds: ["kolsai-1"] }, firstPlan(), DEMO_NOW);
    const closures = [confirmedClosure("kolsai-1")];
    expect(replan(trip, DEMO_PACK, closures, {}, DEMO_NOW)).toMatchObject({ ok: false, code: "infeasible" });

    const proposal = proposalOf(replan(trip, DEMO_PACK, closures, { releaseRequiredPoiIds: ["kolsai-1"] }, DEMO_NOW));
    expect(proposal.diff.reasonCodes).toEqual(
      expect.arrayContaining([`${REASON.poiClosed}:kolsai-1`, `${REASON.requiredReleased}:kolsai-1`]),
    );
    const accepted = acceptProposal(trip, proposal, DEMO_NOW);
    if (!accepted.ok) throw new Error(accepted.message);
    expect(accepted.trip.input.requiredPoiIds).toEqual([]);
  });

  it("can leave a POI the traveler is standing at even if it was just closed", () => {
    const trip: Trip = { ...freshTrip(), currentPoiId: "charyn", currentMinute: 700, visitedPoiIds: ["charyn"] };
    const proposal = proposalOf(replan(trip, DEMO_PACK, [confirmedClosure("charyn")], {}, DEMO_NOW));
    expect(proposal.plan.stops[0]).toMatchObject({ poiId: "charyn", status: "visited" });
  });

  it("rejects a trip planned on another pack version", () => {
    const trip = freshTrip();
    const result = replan(trip, { ...DEMO_PACK, version: "demo-0.2.0" }, [], {}, DEMO_NOW);
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
  });
});

describe("expense accounting", () => {
  it("maps known categories and counts unknown ones as other", () => {
    const base = { tripId: "t", createdAt: LATER };
    expect(
      actualSpendByCategory([
        { ...base, id: "1", category: "fuel", amountKzt: 5000 },
        { ...base, id: "2", category: "fuel", amountKzt: 1000 },
        { ...base, id: "3", category: "souvenirs", amountKzt: 700 },
      ]),
    ).toEqual({ fuel: 6000, food: 0, lodging: 0, fees: 0, transfer: 0, other: 700 });
  });
});
