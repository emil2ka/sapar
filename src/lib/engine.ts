/**
 * Engine port: a promise API over the pure, synchronous core (`@/domain/*`). The UI calls the engine
 * only through `EnginePort`, so planning runs in a Web Worker without changing any screen.
 *
 * - `createDirectEngine()` runs the core on the calling thread (tests, SSR, fallback).
 * - `createWorkerEngine()` runs it in a Web Worker (`./engine.worker.ts`) and falls back to direct when
 *   `Worker` is unavailable, cannot be created, or crashes (pending calls are re-run directly).
 * Results are plain data (structured-clone safe). `now` is always passed explicitly (ISO UTC).
 */
import type { AcceptResult, PlanResult, Proposal, ReplanChanges, ReplanResult } from "@/domain/contracts";
import type { LabReport } from "@/domain/lab";
import type { Contingency } from "@/domain/resilience";
import type { StopSlack } from "@/domain/slack";
import type { Plan, RegionPack, TravelEvent, Trip, TripInput } from "@/domain/types";
import {
  runEngineMethod,
  type LabRunOptions,
  type EngineMethod,
  type EngineMethods,
  type EngineRequest,
  type EngineResponse,
  type ProfileResult,
} from "./engine-core";

export { ENGINE_METHODS, runEngineMethod, type LabRunOptions, type EngineMethod, type EngineMethods, type ProfileResult } from "./engine-core";

export interface EnginePort {
  /** "worker" while the Worker is healthy; "direct" otherwise (also after a crash fallback). */
  readonly kind: "direct" | "worker";
  /** One non-equivalent plan per profile (economy, balanced, adventure); fewer plans is valid. */
  planAllProfiles(input: TripInput, pack: RegionPack, now: string): Promise<ProfileResult[]>;
  planTrip(input: TripInput, pack: RegionPack, now: string): Promise<PlanResult>;
  /** Pass ALL known events (pack snapshot + synced + relay). Never mutates the trip. */
  replan(trip: Trip, pack: RegionPack, events: TravelEvent[], changes: ReplanChanges, now: string): Promise<ReplanResult>;
  /** Pure check + new trip; persist it with `db.acceptTripRevision`. */
  acceptProposal(trip: Trip, proposal: Proposal, now: string): Promise<AcceptResult>;
  /** Plan B for every future attraction. Cache per trip revision with `db.saveContingencies`. */
  computeContingencies(trip: Trip, pack: RegionPack, events: TravelEvent[], now: string): Promise<Contingency[]>;
  computeSlack(plan: Plan, input: TripInput, pack: RegionPack): Promise<StopSlack[]>;
  /** `/lab`: random trips, invariant checks, latency, gap to exhaustive search. Takes seconds; use the Worker. */
  runLab(pack: RegionPack, options: LabRunOptions): Promise<LabReport>;
  /** Frees the Worker, if any. Further calls reject. */
  dispose(): void;
}

export type EngineCall = <M extends EngineMethod>(method: M, args: EngineMethods[M][0]) => Promise<EngineMethods[M][1]>;

function engineFromCall(kind: () => EnginePort["kind"], call: EngineCall, dispose: () => void): EnginePort {
  return {
    get kind() {
      return kind();
    },
    planAllProfiles: (input, pack, now) => call("planAllProfiles", [input, pack, now]),
    planTrip: (input, pack, now) => call("planTrip", [input, pack, now]),
    replan: (trip, pack, events, changes, now) => call("replan", [trip, pack, events, changes, now]),
    acceptProposal: (trip, proposal, now) => call("acceptProposal", [trip, proposal, now]),
    computeContingencies: (trip, pack, events, now) => call("computeContingencies", [trip, pack, events, now]),
    computeSlack: (plan, input, pack) => call("computeSlack", [plan, input, pack]),
    runLab: (pack, options) => call("runLab", [pack, options]),
    dispose,
  };
}

const disposedError = () => new Error("Engine disposed");

/** Main-thread engine. Still async so callers never depend on synchronous results. */
export function createDirectEngine(): EnginePort {
  let disposed = false;
  return engineFromCall(
    () => "direct",
    async (method, args) => {
      if (disposed) throw disposedError();
      return runEngineMethod(method, args);
    },
    () => {
      disposed = true;
    },
  );
}

/** Minimal Worker surface we use (lets tests pass a fake). */
export type EngineWorkerLike = {
  postMessage(message: EngineRequest): void;
  terminate(): void;
  addEventListener(type: "message", listener: (event: MessageEvent<EngineResponse>) => void): void;
  addEventListener(type: "error" | "messageerror", listener: (event: Event) => void): void;
};

export type WorkerEngineOptions = {
  /** Override Worker creation (tests). Default: the bundled `engine.worker.ts` module worker. */
  createWorker?: () => EngineWorkerLike;
};

function defaultWorker(): EngineWorkerLike {
  return new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module", name: "sapar-engine" });
}

/**
 * Worker-backed engine. Each call is one message; responses are matched by id. If the Worker cannot be
 * created or fails (script load error, crash), it is terminated and every pending and later call runs on
 * the direct engine, so planning never depends on Worker support.
 */
export function createWorkerEngine(options: WorkerEngineOptions = {}): EnginePort {
  const create = options.createWorker ?? (typeof Worker === "undefined" ? null : defaultWorker);
  let worker: EngineWorkerLike | null = null;
  try {
    worker = create ? create() : null;
  } catch {
    worker = null;
  }
  if (!worker) return createDirectEngine();

  const direct = createDirectEngine();
  type Pending = { method: EngineMethod; args: unknown[]; resolve: (v: unknown) => void; reject: (e: Error) => void };
  const pending = new Map<number, Pending>();
  let nextId = 1;
  let healthy = true;
  let disposed = false;

  const fallBack = () => {
    if (!healthy) return;
    healthy = false;
    worker?.terminate();
    for (const [id, p] of pending) {
      pending.delete(id);
      runDirect(direct, p.method, p.args as never).then(p.resolve, p.reject);
    }
  };

  worker.addEventListener("message", (event: MessageEvent<EngineResponse>) => {
    const response = event.data;
    const p = pending.get(response.id);
    if (!p) return;
    pending.delete(response.id);
    if (response.ok) p.resolve(response.result);
    else p.reject(new Error(response.error));
  });
  worker.addEventListener("error", fallBack);
  worker.addEventListener("messageerror", fallBack);

  const call: EngineCall = (method, args) => {
    if (disposed) return Promise.reject(disposedError());
    if (!healthy) return runDirect(direct, method, args);
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { method, args: args as unknown[], resolve: resolve as (v: unknown) => void, reject });
      try {
        worker!.postMessage({ id, method, args: args as unknown[] });
      } catch {
        // DataCloneError or a dead worker: run this and all later calls on the main thread.
        fallBack();
      }
    });
  };

  return engineFromCall(
    () => (healthy ? "worker" : "direct"),
    call,
    () => {
      disposed = true;
      worker?.terminate();
      for (const p of pending.values()) p.reject(disposedError());
      pending.clear();
    },
  );
}

function runDirect<M extends EngineMethod>(engine: EnginePort, method: M, args: EngineMethods[M][0]) {
  return (engine[method] as (...a: unknown[]) => Promise<EngineMethods[M][1]>)(...(args as unknown[]));
}
