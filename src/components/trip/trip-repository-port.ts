/**
 * Storage port of the trip workspace (INTEGRATION.md "IndexedDB boundary").
 *
 * The UI talks only to `tripRepository`. N4 replaces the temporary adapter with the IndexedDB
 * one; nothing else in `src/components/trip` changes. Rules every adapter follows:
 * - values cross the boundary validated by TripSchema / ExpenseSchema;
 * - the expense store is canonical: `getTrip`/`listTrips` hydrate `Trip.expenses` from it, and
 *   `saveTrip` of a trip that is already stored never changes its expenses;
 * - writes that touch the trip and its expenses are one transaction;
 * - `saveTrip`, `addExpense` and `removeExpense` refuse a trip whose plan revision is not the stored
 *   one, so a write from a stale screen cannot bring an old plan back;
 * - `subscribe` fires after a successful write.
 */
import type { Expense, Trip } from "@/domain/types";

export type TripRepositoryErrorCode = "invalid_trip" | "stale_revision" | "not_found" | "duplicate_expense";

export class TripRepositoryError extends Error {
  constructor(readonly code: TripRepositoryErrorCode) {
    super(code);
    this.name = "TripRepositoryError";
  }
}

export type AcceptRevisionResult = { ok: true } | { ok: false; code: "stale_revision" | "not_found" };

export interface TripRepository {
  /** False when trips are lost on restart. The page must say so. */
  readonly persistent: boolean;
  getTrip(id: string): Promise<Trip | null>;
  /** Most recently changed first. */
  listTrips(): Promise<Trip[]>;
  /** Inserts a plain Trip (as returned by `createTrip`) or updates a stored one. */
  saveTrip(trip: Trip): Promise<void>;
  /** Atomically writes the expense row and the trip it belongs to. `trip` already contains the expense. */
  addExpense(trip: Trip, expense: Expense): Promise<void>;
  /** Atomically deletes the expense row and writes the trip. `trip` no longer contains the expense. */
  removeExpense(trip: Trip, expenseId: string): Promise<void>;
  /**
   * Compare-and-set for an accepted proposal: succeeds only when the stored revision still equals
   * `baseRevision` and position, visits and expenses did not change since `trip` was computed.
   */
  acceptTripRevision(trip: Trip, baseRevision: number): Promise<AcceptRevisionResult>;
  subscribe(listener: () => void): () => void;
}
