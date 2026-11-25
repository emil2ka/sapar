/**
 * Worker-safe half of the engine: method table and synchronous dispatcher over the pure core.
 * Imported by the main thread (`./engine`) and by the Worker (`./engine.worker`). No DOM, no Worker refs.
 */
import type { AcceptResult, PlanResult } from "@/domain/contracts";
import { runLab, type LabOptions, type LabReport } from "@/domain/lab";
import { acceptProposal, planAllProfiles, planTrip, replan } from "@/domain/planner";
import { computeContingencies, type Contingency } from "@/domain/resilience";
import { computeSlack, type StopSlack } from "@/domain/slack";
import type { Profile, RegionPack } from "@/domain/types";

/** `/lab` options that cross the Worker boundary; the clock is the thread's own `performance.now`. */
export type LabRunOptions = Omit<LabOptions, "clock">;

export type ProfileResult = { profile: Profile; result: PlanResult };

/** Method name → [argument tuple, result]. */
export type EngineMethods = {
  planAllProfiles: [Parameters<typeof planAllProfiles>, ProfileResult[]];
  planTrip: [Parameters<typeof planTrip>, PlanResult];
  replan: [Parameters<typeof replan>, ReturnType<typeof replan>];
  acceptProposal: [Parameters<typeof acceptProposal>, AcceptResult];
  computeContingencies: [Parameters<typeof computeContingencies>, Contingency[]];
  computeSlack: [Parameters<typeof computeSlack>, StopSlack[]];
  runLab: [[pack: RegionPack, options: LabRunOptions], LabReport];
};
export type EngineMethod = keyof EngineMethods;
export const ENGINE_METHODS: readonly EngineMethod[] = [
  "planAllProfiles",
  "planTrip",
  "replan",
  "acceptProposal",
  "computeContingencies",
  "computeSlack",
  "runLab",
];

/** Runs one core function synchronously. */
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
    case "runLab": {
      const options = a[1] as LabRunOptions;
      return runLab(a[0], { ...options, clock: () => performance.now() }) as EngineMethods[M][1];
    }
    default:
      throw new Error(`Unknown engine method: ${String(method)}`);
  }
}

// ---- Worker message protocol ----

export type EngineRequest = { id: number; method: EngineMethod; args: unknown[] };
export type EngineResponse =
  | { id: number; ok: true; result: unknown; ms: number }
  | { id: number; ok: false; error: string };

/** Handles one request message; never throws. Used inside the Worker and in tests. */
export function handleEngineMessage(request: EngineRequest, clock: () => number = () => Date.now()): EngineResponse {
  const started = clock();
  try {
    if (!ENGINE_METHODS.includes(request.method)) throw new Error(`Unknown engine method: ${String(request.method)}`);
    const result = runEngineMethod(request.method, request.args as never);
    return { id: request.id, ok: true, result, ms: clock() - started };
  } catch (error) {
    return { id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
