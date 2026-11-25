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

import { handleEngineMessage, type EngineRequest, type EngineResponse } from "@/lib/engine-core";
import { createWorkerEngine, type EngineWorkerLike } from "@/lib/engine";

/** In-process fake Worker: structured-clones messages like a real one and answers asynchronously. */
function fakeWorker(behavior: { crashOn?: string } = {}) {
  const listeners: Record<string, ((e: never) => void)[]> = {};
  const worker: EngineWorkerLike & { posted: number; terminated: boolean } = {
    posted: 0,
    terminated: false,
    postMessage(message: EngineRequest) {
      worker.posted += 1;
      const request = structuredClone(message);
      setTimeout(() => {
        if (worker.terminated) return;
        if (request.method === behavior.crashOn) {
          for (const l of listeners.error ?? []) l(new Event("error") as never);
          return;
        }
        const response: EngineResponse = structuredClone(handleEngineMessage(request));
        for (const l of listeners.message ?? []) l({ data: response } as never);
      }, 0);
    },
    terminate() {
      worker.terminated = true;
    },
    addEventListener(type: string, listener: (e: never) => void) {
      (listeners[type] ??= []).push(listener);
    },
  };
  return worker;
}

describe("worker engine", () => {
  it("falls back to direct when Worker is unavailable", () => {
    expect(typeof Worker).toBe("undefined");
    expect(createWorkerEngine().kind).toBe("direct");
    expect(
      createWorkerEngine({
        createWorker: () => {
          throw new Error("blocked");
        },
      }).kind,
    ).toBe("direct");
  });

  it("round-trips calls through the worker protocol with identical results", async () => {
    const worker = fakeWorker();
    const engine = createWorkerEngine({ createWorker: () => worker });
    expect(engine.kind).toBe("worker");
    const [a, b] = await Promise.all([
      engine.planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW),
      engine.planAllProfiles(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW),
    ]);
    expect(a).toEqual(planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW));
    expect(b).toEqual(planAllProfiles(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW));
    expect(worker.posted).toBe(2);
    engine.dispose();
    expect(worker.terminated).toBe(true);
    await expect(engine.planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW)).rejects.toThrow(/disposed/);
  });

  it("re-runs pending calls directly when the worker crashes", async () => {
    const worker = fakeWorker({ crashOn: "planTrip" });
    const engine = createWorkerEngine({ createWorker: () => worker });
    const result = await engine.planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW);
    expect(result).toEqual(planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW));
    expect(engine.kind).toBe("direct");
    expect(worker.terminated).toBe(true);
    await engine.planAllProfiles(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW);
    expect(worker.posted).toBe(1);
  });

  it("worker-side errors reject the call; unknown methods are refused", async () => {
    expect(handleEngineMessage({ id: 1, method: "nope" as never, args: [] })).toMatchObject({ ok: false });
    const crashing = handleEngineMessage({ id: 2, method: "computeSlack", args: [null, null, null] });
    expect(crashing).toMatchObject({ id: 2, ok: false });
    const engine = createWorkerEngine({ createWorker: () => fakeWorker() });
    await expect(engine.computeSlack(null as never, null as never, null as never)).rejects.toThrow();
  });
});
