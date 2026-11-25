import { describe, expect, it } from "vitest";
import { contingencyKey, runOnMainThread, type ContingencyInput, type ContingencyReport, type ContingencyRunner } from "@/components/resilience/contingency-job";
import { createRunner, type WorkerLike } from "@/components/resilience/contingency-runner";
import { createContingencySession, type FinishedReport } from "@/components/resilience/contingency-session";
import type { WorkerReply } from "@/components/resilience/contingency.worker";
import { assumedClosure } from "@/components/resilience/engine/resilience";
import type { TravelEvent } from "@/domain/types";
import { advance, BUILT_PACK, juryTrip, NOW, withExpense } from "./resilience-fixtures";

const TRIP = juryTrip();
const INPUT: ContingencyInput = { trip: TRIP, pack: BUILT_PACK, events: [], now: NOW };
const OTHER: ContingencyInput = { ...INPUT, trip: withExpense(TRIP, "food", 900) };
const report = (poiId: string): ContingencyReport => ({
  baseline: null,
  cases: [{ poiId, outcome: "none", proposal: null, kind: "place", days: [1], required: false, failure: "infeasible" }],
});
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A runner the test answers by hand. */
function manualRunner() {
  const runs: { input: ContingencyInput; signal: AbortSignal; progress: (done: number) => void; resolve: (r: ContingencyReport) => void; reject: (e: unknown) => void }[] = [];
  const run: ContingencyRunner = (input, { signal, onProgress }) =>
    new Promise((resolve, reject) => {
      runs.push({ input, signal, progress: (done) => onProgress({ done, total: 9 }), resolve, reject });
    });
  return { runs, run };
}

describe("contingencyKey", () => {
  const event: TravelEvent = { ...assumedClosure("medeu", NOW), id: "e1" };

  it("does not change with the clock alone", () => {
    expect(contingencyKey({ ...INPUT, now: "2026-12-05T02:30:00Z" })).toBe(contingencyKey(INPUT));
    expect(contingencyKey({ ...INPUT, trip: { ...TRIP, updatedAt: "2026-12-05T02:30:00Z" } })).toBe(contingencyKey(INPUT));
  });

  it("changes with the position, marks, spending, budget, pack and active events", () => {
    const stops = TRIP.activePlan.stops.map((stop, i) => (i === 0 ? { ...stop, status: "skipped" as const } : stop));
    const variants: ContingencyInput[] = [
      { ...INPUT, trip: advance(TRIP, 1) },
      { ...INPUT, trip: { ...TRIP, currentMinute: 500 } },
      { ...INPUT, trip: { ...TRIP, activePlan: { ...TRIP.activePlan, stops } } },
      OTHER,
      { ...INPUT, trip: { ...TRIP, input: { ...TRIP.input, budgetKzt: 99_000 } } },
      { ...INPUT, pack: { ...BUILT_PACK, version: "next" } },
      { ...INPUT, events: [event] },
      { ...INPUT, events: [{ ...event, status: "unverified" }] },
    ];
    const keys = [INPUT, ...variants].map(contingencyKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("changes when an event expires, and not because of one that already has", () => {
    const withEvent = { ...INPUT, events: [event] };
    expect(contingencyKey({ ...withEvent, now: "2026-12-06T02:00:00Z" })).toBe(contingencyKey(INPUT));
  });
});

describe("session", () => {
  it("calculates once per state", async () => {
    const { runs, run } = manualRunner();
    const session = createContingencySession(run);
    expect(session.getSnapshot().status).toBe("idle");
    session.request(INPUT);
    session.request({ ...INPUT, now: "2026-12-05T02:01:00Z" });
    expect(runs).toHaveLength(1);
    runs[0].progress(3);
    expect(session.getSnapshot()).toMatchObject({ status: "running", progress: { done: 3, total: 9 }, finished: null });
    runs[0].resolve(report("a"));
    await settled();
    expect(session.getSnapshot()).toMatchObject({ status: "ready", progress: null, finished: { report: report("a") } });
    session.request({ ...INPUT, now: "2026-12-05T02:02:00Z" });
    expect(runs).toHaveLength(1);
  });

  it("stops the old calculation and ignores whatever it still says", async () => {
    const { runs, run } = manualRunner();
    const session = createContingencySession(run);
    session.request(INPUT);
    session.request(OTHER);
    expect(runs[0].signal.aborted).toBe(true);
    runs[0].progress(5);
    runs[0].resolve(report("old"));
    await settled();
    expect(session.getSnapshot()).toMatchObject({ key: contingencyKey(OTHER), status: "running", progress: null, finished: null });
    runs[1].resolve(report("new"));
    await settled();
    expect(session.getSnapshot().finished?.report).toEqual(report("new"));
  });

  it("keeps the previous answer on screen as an answer to other conditions", async () => {
    const { runs, run } = manualRunner();
    const session = createContingencySession(run);
    session.request(INPUT);
    runs[0].resolve(report("a"));
    await settled();
    session.request(OTHER);
    const { key, finished, status } = session.getSnapshot();
    expect(status).toBe("running");
    expect(finished?.key).toBe(contingencyKey(INPUT));
    expect(finished?.key).not.toBe(key);
  });

  it("remembers finished answers, also for the next screen", async () => {
    const { runs, run } = manualRunner();
    const remembered: FinishedReport[] = [];
    const session = createContingencySession(run, remembered);
    session.request(INPUT);
    runs[0].resolve(report("a"));
    await settled();
    session.request(OTHER);
    session.request(INPUT);
    expect(session.getSnapshot()).toMatchObject({ status: "ready", finished: { report: report("a") } });
    const next = createContingencySession(run, remembered);
    next.request(INPUT);
    expect(next.getSnapshot().status).toBe("ready");
    expect(runs).toHaveLength(2);
  });

  it("can be cancelled and started again", async () => {
    const { runs, run } = manualRunner();
    const session = createContingencySession(run);
    session.request(INPUT);
    session.cancel();
    expect(runs[0].signal.aborted).toBe(true);
    expect(session.getSnapshot().status).toBe("cancelled");
    session.request(INPUT);
    expect(runs).toHaveLength(1); // a minute tick must not undo the traveler's decision
    session.restart();
    expect(session.getSnapshot().status).toBe("running");
    runs[1].resolve(report("a"));
    await settled();
    expect(session.getSnapshot().status).toBe("ready");
    session.cancel();
    expect(session.getSnapshot().status).toBe("ready");
  });

  it("reports a failure and can retry it", async () => {
    const { runs, run } = manualRunner();
    const session = createContingencySession(run);
    session.request(INPUT);
    runs[0].reject(new Error("boom"));
    await settled();
    expect(session.getSnapshot().status).toBe("failed");
    session.request(INPUT);
    expect(runs).toHaveLength(1);
    session.restart();
    expect(runs).toHaveLength(2);
  });

  it("stops with the screen and starts again when it returns", () => {
    const { runs, run } = manualRunner();
    const session = createContingencySession(run);
    let calls = 0;
    const unsubscribe = session.subscribe(() => (calls += 1));
    session.request(INPUT);
    session.stop();
    expect(runs[0].signal.aborted).toBe(true);
    session.request(INPUT);
    expect(runs).toHaveLength(2);
    const before = calls;
    unsubscribe();
    session.cancel();
    expect(calls).toBe(before);
  });
});

/** A worker the test drives by hand. */
class FakeWorker implements WorkerLike {
  onmessage: WorkerLike["onmessage"] = null;
  onerror: WorkerLike["onerror"] = null;
  onmessageerror: WorkerLike["onmessageerror"] = null;
  terminated = 0;
  posted: ContingencyInput[] = [];
  postMessage(message: ContingencyInput) {
    this.posted.push(structuredClone(message)); // what a real worker does to it
  }
  terminate() {
    this.terminated += 1;
  }
  say(data: WorkerReply) {
    this.onmessage?.({ data } as MessageEvent<WorkerReply>);
  }
  fail() {
    this.onerror?.({ preventDefault: () => {} } as ErrorEvent);
  }
}

describe("runner", () => {
  const setup = (startTimeoutMs = 1000) => {
    const workers: FakeWorker[] = [];
    let fallbacks = 0;
    const run = createRunner({
      createWorker: () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      fallback: async () => {
        fallbacks += 1;
        return report("fallback");
      },
      startTimeoutMs,
    });
    const progress: number[] = [];
    const start = (signal = new AbortController().signal) => run(INPUT, { signal, onProgress: ({ done }) => progress.push(done) });
    return { workers, start, progress, fallbacks: () => fallbacks };
  };

  it("passes progress and the answer on and lets the worker go", async () => {
    const { workers, start, progress, fallbacks } = setup();
    const answer = start();
    workers[0].say({ type: "progress", progress: { done: 1, total: 9 } });
    workers[0].say({ type: "done", report: report("a") });
    await expect(answer).resolves.toEqual(report("a"));
    expect(progress).toEqual([1]);
    expect(workers[0].posted[0]).toEqual(INPUT);
    expect(workers[0].terminated).toBe(1);
    expect(fallbacks()).toBe(0);
  });

  it("terminates the worker on cancel, without a fallback", async () => {
    const { workers, start, fallbacks } = setup();
    const controller = new AbortController();
    const answer = start(controller.signal);
    controller.abort();
    await expect(answer).rejects.toThrow();
    expect(workers[0].terminated).toBe(1);
    expect(fallbacks()).toBe(0);
    workers[0].say({ type: "done", report: report("late") }); // nobody listens any more
  });

  it("falls back when the worker cannot load, and does not try it again", async () => {
    const { workers, start, fallbacks } = setup();
    const answer = start();
    workers[0].fail();
    await expect(answer).resolves.toEqual(report("fallback"));
    await start();
    expect(workers).toHaveLength(1);
    expect(fallbacks()).toBe(2);
  });

  it("falls back when the worker stays silent", async () => {
    const { workers, start } = setup(5);
    await expect(start()).resolves.toEqual(report("fallback"));
    expect(workers[0].terminated).toBe(1);
  });

  it("falls back where workers do not exist", async () => {
    const run = createRunner({
      createWorker: () => {
        throw new ReferenceError("Worker is not defined");
      },
      fallback: async () => report("fallback"),
    });
    await expect(run(INPUT, { signal: new AbortController().signal, onProgress: () => {} })).resolves.toEqual(report("fallback"));
  });

  it("does not repeat a calculation that itself failed", async () => {
    const { workers, start, fallbacks } = setup();
    const answer = start();
    workers[0].say({ type: "failed", message: "boom" });
    await expect(answer).rejects.toThrow("boom");
    expect(fallbacks()).toBe(0);
  });

  it("gives the same answer on the main thread, and it survives the trip through a worker", async () => {
    const answer = await runOnMainThread(INPUT, { signal: new AbortController().signal, onProgress: () => {} });
    expect(structuredClone(answer)).toEqual(answer);
    expect(answer.cases).toHaveLength(8);
  });
});
