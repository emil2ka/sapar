/** Read → pure change → write. Commands run one after another so a double tap cannot lose a change. */
import type { Proposal } from "@/domain/contracts";
import { planner } from "@/domain/planner";
import type { Trip } from "@/domain/types";
import type { TripAction, TripActionError } from "./trip-actions";
import { isPreviewStale, type PreviewBase } from "./trip-replan";
import { TripRepositoryError, type TripRepository, type TripRepositoryErrorCode } from "./trip-repository-port";

export type CommandError = TripActionError | TripRepositoryErrorCode | "missing" | "storage";
export type CommandResult = { ok: true; trip: Trip } | { ok: false; code: CommandError };

let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

export function runTripAction(
  repository: TripRepository,
  tripId: string,
  action: TripAction,
  write: (next: Trip) => Promise<void> = (next) => repository.saveTrip(next),
): Promise<CommandResult> {
  return enqueue(async () => {
    try {
      const stored = await repository.getTrip(tripId);
      if (!stored) return { ok: false, code: "missing" };
      const result = action(stored);
      if (!result.ok) return result;
      await write(result.trip);
      return result;
    } catch (error: unknown) {
      return { ok: false, code: error instanceof TripRepositoryError ? error.code : "storage" };
    }
  });
}

export type AcceptOutcome = { ok: true; trip: Trip } | { ok: false; code: "stale" | "missing" | "failed" };

/** Accepts a previewed proposal against what is stored now, or reports that it went stale. */
export function acceptPreview(repository: TripRepository, base: PreviewBase, proposal: Proposal, now: string): Promise<AcceptOutcome> {
  return enqueue(async () => {
    try {
      const stored = await repository.getTrip(base.trip.id);
      if (!stored) return { ok: false, code: "missing" };
      if (isPreviewStale(base, stored, now)) return { ok: false, code: "stale" };
      const accepted = planner.acceptProposal(stored, proposal, now);
      if (!accepted.ok) return { ok: false, code: accepted.code === "stale_revision" ? "stale" : "failed" };
      const written = await repository.acceptTripRevision(accepted.trip, proposal.baseRevision);
      if (!written.ok) return { ok: false, code: written.code === "stale_revision" ? "stale" : "missing" };
      return { ok: true, trip: accepted.trip };
    } catch {
      return { ok: false, code: "failed" };
    }
  });
}
