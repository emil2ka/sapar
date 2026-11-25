/** What a calculation of the plans B depends on, and one cooperative run of it. Pure apart from waiting. */
import type { RegionPack, TravelEvent, Trip } from "@/domain/types";
import { activeEvents } from "@/components/trip/trip-replan";
import { contingencyStepCount, contingencySteps, type ContingencyBaseline, type ContingencyCase } from "./engine/resilience";

export type ContingencyInput = { trip: Trip; pack: RegionPack; events: TravelEvent[]; now: string };
export type ContingencyReport = { baseline: ContingencyBaseline | null; cases: ContingencyCase[] };
export type ContingencyProgress = { done: number; total: number };

export type RunOptions = { signal: AbortSignal; onProgress: (progress: ContingencyProgress) => void };
export type ContingencyRunner = (input: ContingencyInput, options: RunOptions) => Promise<ContingencyReport>;

/**
 * Everything the answer depends on, in full: two different states never share a key. The clock enters only
 * through the events that are active, so a passing minute alone does not start a new calculation.
 */
export function contingencyKey({ trip, pack, events, now }: ContingencyInput): string {
  const { activePlan: plan } = trip;
  return JSON.stringify([
    trip.id,
    trip.input,
    [plan.id, plan.revision, plan.packVersion, plan.cost, plan.distanceM, plan.driveMinutes, plan.edgeIds],
    plan.stops.map((stop) => [stop.poiId, stop.day, stop.arrivalMinute, stop.departureMinute, stop.status]),
    [trip.currentPoiId, trip.currentDay, trip.currentMinute],
    [...trip.visitedPoiIds].sort(),
    trip.expenses.map((expense) => [expense.id, expense.category, expense.amountKzt]).sort(),
    [pack.regionId, pack.version, pack.generatedAt],
    activeEvents(events, now)
      .map((event) => [event.id, event.poiId, event.edgeId, event.type, event.status, event.confidence, event.expiresAt])
      .sort(),
  ]);
}

/** Runs the steps one by one, reporting progress and letting `pause` run between them. */
export async function runSteps(
  { trip, pack, events, now }: ContingencyInput,
  { signal, onProgress }: RunOptions,
  pause: () => Promise<void>,
): Promise<ContingencyReport> {
  const total = contingencyStepCount(trip, pack);
  const report: ContingencyReport = { baseline: null, cases: [] };
  let done = 0;
  onProgress({ done, total });
  const steps = contingencySteps(trip, pack, events, now);
  for (;;) {
    await pause();
    signal.throwIfAborted();
    const step = steps.next();
    if (step.done) return report;
    if (step.value.type === "baseline") report.baseline = step.value.baseline;
    else report.cases.push(step.value.case);
    done += 1;
    onProgress({ done, total });
  }
}

/** Lets the page paint and handle input between two steps. */
export function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Fallback without a worker: the same steps on the main thread, one per task. */
export const runOnMainThread: ContingencyRunner = (input, options) => runSteps(input, options, nextTask);
