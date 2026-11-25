/**
 * Engine port: a promise API over the pure, synchronous core (`@/domain/*`). The UI calls the engine
 * only through `EnginePort`, so planning can move into a Web Worker without changing any screen.
 *
 * - `createDirectEngine()` runs the core on the calling thread (tests, SSR, fallback).
 * - `createWorkerEngine()` runs it in a Web Worker (`./engine.worker.ts`) and falls back to direct.
 * Results are plain data (structured-clone safe). `now` is always passed explicitly (ISO UTC).
 */
import type { AcceptResult, PlanResult, Proposal, ReplanChanges, ReplanResult } from "@/domain/contracts";
import { acceptProposal, planAllProfiles, planTrip, replan } from "@/domain/planner";
import { computeContingencies, type Contingency } from "@/domain/resilience";
import { computeSlack, type StopSlack } from "@/domain/slack";
import type { Plan, Profile, RegionPack, TravelEvent, Trip, TripInput } from "@/domain/types";

export type ProfileResult = { profile: Profile; result: PlanResult };

export interface EnginePort {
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
  /** Frees the Worker, if any. Further calls reject. */
  dispose(): void;
}

/** Method name → argument tuple / result, shared by the direct engine and the Worker protocol. */
export type EngineMethods = {
  planAllProfiles: [Parameters<typeof planAllProfiles>, ProfileResult[]];
  planTrip: [Parameters<typeof planTrip>, PlanResult];
  replan: [Parameters<typeof replan>, ReplanResult];
  acceptProposal: [Parameters<typeof acceptProposal>, AcceptResult];
  computeContingencies: [Parameters<typeof computeContingencies>, Contingency[]];
  computeSlack: [Parameters<typeof computeSlack>, StopSlack[]];
};
export type EngineMethod = keyof EngineMethods;
export const ENGINE_METHODS: readonly EngineMethod[] = [
  "planAllProfiles",
  "planTrip",
  "replan",
  "acceptProposal",
  "computeContingencies",
  "computeSlack",
];

/** Runs one core function synchronously. Used by the direct engine and inside the Worker. */
export function runEngineMethod<M extends EngineMethod>(method: M, args: EngineMethods[M][0]): EngineMethods[M][1] {
  const a = args as unknown as never[];
  switch (method) {
    case "planAllProfiles":
      return planAllProfiles(a[0], a[1], a[2]) as EngineMethods[M][1];
    case "planTrip":
      return planTrip(a[0], a[1], a[2]) as EngineMethods[M][1];
    case "replan":
      return replan(a[0], a[1], a[2], a[3], a[4]) as EngineMethods[M][1];
    case "acceptProposal":
      return acceptProposal(a[0], a[1], a[2]) as EngineMethods[M][1];
    case "computeContingencies":
      return computeContingencies(a[0], a[1], a[2], a[3]) as EngineMethods[M][1];
    case "computeSlack":
      return computeSlack(a[0], a[1], a[2]) as EngineMethods[M][1];
    default:
      throw new Error(`Unknown engine method: ${String(method)}`);
  }
}

export type EngineCall = <M extends EngineMethod>(method: M, args: EngineMethods[M][0]) => Promise<EngineMethods[M][1]>;

/** Builds an EnginePort from a transport (direct call or Worker RPC). */
export function engineFromCall(kind: EnginePort["kind"], call: EngineCall, dispose: () => void = () => {}): EnginePort {
  return {
    kind,
    planAllProfiles: (input, pack, now) => call("planAllProfiles", [input, pack, now]),
    planTrip: (input, pack, now) => call("planTrip", [input, pack, now]),
    replan: (trip, pack, events, changes, now) => call("replan", [trip, pack, events, changes, now]),
    acceptProposal: (trip, proposal, now) => call("acceptProposal", [trip, proposal, now]),
    computeContingencies: (trip, pack, events, now) => call("computeContingencies", [trip, pack, events, now]),
    computeSlack: (plan, input, pack) => call("computeSlack", [plan, input, pack]),
    dispose,
  };
}

/** Main-thread engine. Still async so callers never depend on synchronous results. */
export function createDirectEngine(): EnginePort {
  let disposed = false;
  return engineFromCall(
    "direct",
    async (method, args) => {
      if (disposed) throw new Error("Engine disposed");
      return runEngineMethod(method, args);
    },
    () => {
      disposed = true;
    },
  );
}
