import { describe, expect, it } from "vitest";
import { createTrip, planAllProfiles, planTrip, replan } from "@/domain/planner";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import { createDirectEngine, ENGINE_METHODS, runEngineMethod } from "@/lib/engine";

describe("direct engine", () => {
  it("returns the same results as the pure core, as promises", async () => {
    const engine = createDirectEngine();
    expect(engine.kind).toBe("direct");
    const plan = engine.planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW);
    expect(plan).toBeInstanceOf(Promise);
    expect(await plan).toEqual(planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW));
    expect(await engine.planAllProfiles(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW)).toEqual(
      planAllProfiles(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW),
    );
  });

  it("replans, accepts, computes slack and contingencies", async () => {
    const engine = createDirectEngine();
    const result = await engine.planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW);
    if (!result.ok) throw new Error(result.message);
    const trip = createTrip("t", DEMO_TRIP_INPUT, result.plans[0], DEMO_NOW);
    const proposal = await engine.replan(trip, DEMO_PACK, [], { budgetKzt: 95_000 }, DEMO_NOW);
    expect(proposal).toEqual(replan(trip, DEMO_PACK, [], { budgetKzt: 95_000 }, DEMO_NOW));
    if (!proposal.ok) throw new Error(proposal.message);
    const accepted = await engine.acceptProposal(trip, proposal.proposal, DEMO_NOW);
    expect(accepted.ok && accepted.trip.activePlan.revision).toBe(trip.activePlan.revision + 1);
    const slack = await engine.computeSlack(trip.activePlan, trip.input, DEMO_PACK);
    expect(Array.isArray(slack)).toBe(true);
    const plans = await engine.computeContingencies(trip, DEMO_PACK, [], DEMO_NOW);
    expect(plans.every((c) => ["ok", "drops_required", "none"].includes(c.outcome))).toBe(true);
  });

  it("rejects instead of throwing synchronously, and after dispose", async () => {
    const engine = createDirectEngine();
    await expect(engine.planTrip(DEMO_TRIP_INPUT, { broken: true } as never, DEMO_NOW)).resolves.toMatchObject({ ok: false });
    engine.dispose();
    await expect(engine.planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW)).rejects.toThrow(/disposed/);
  });

  it("runEngineMethod covers every method name", () => {
    expect(ENGINE_METHODS).toHaveLength(6);
    expect(() => runEngineMethod("nope" as never, [] as never)).toThrow(/Unknown engine method/);
  });
});
