/**
 * Trips on the device: the trip repository over B's storage (N4, `getDb()` from `@/lib/idb`). IndexedDB
 * where the browser has it, B's in-memory store where it is blocked. The expense store is canonical; a
 * trip revision moves forward only through `acceptTripRevision`.
 */
import { ExpenseSchema, TripSchema } from "@/domain/schemas";
import type { Trip } from "@/domain/types";
import type { DbResult } from "@/lib/db";
import { getDb } from "@/lib/idb";
import { TripRepositoryError, type TripRepository } from "./trip-repository-port";

function parse(trip: Trip): Trip {
  const parsed = TripSchema.safeParse(trip);
  if (!parsed.success) throw new TripRepositoryError("invalid_trip");
  return parsed.data;
}

function settle<T>(result: DbResult<T>): T {
  if (result.ok) return result.value;
  throw new TripRepositoryError(result.code === "invalid_input" ? "invalid_trip" : result.code);
}

export function createDeviceTripRepository(): TripRepository {
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());

  return {
    // Every browser the app targets has IndexedDB; a blocked one falls back to memory inside getDb().
    // A constant, so the prerendered page and the browser agree.
    persistent: true,

    async getTrip(id) {
      return (await getDb()).getTrip(id);
    },

    async listTrips() {
      return (await getDb()).listTrips();
    },

    async saveTrip(trip) {
      settle(await (await getDb()).saveTrip(parse(trip)));
      notify();
    },

    async addExpense(trip, expense) {
      const next = parse(trip);
      const parsed = ExpenseSchema.safeParse(expense);
      if (!parsed.success || parsed.data.tripId !== next.id) throw new TripRepositoryError("invalid_trip");
      const db = await getDb();
      if ((await db.listExpenses(next.id)).some((row) => row.id === parsed.data.id)) throw new TripRepositoryError("duplicate_expense");
      settle(await db.addExpense(parsed.data, next.updatedAt));
      notify();
    },

    async removeExpense(trip, expenseId) {
      const next = parse(trip);
      settle(await (await getDb()).removeExpense(next.id, expenseId, next.updatedAt));
      notify();
    },

    async acceptTripRevision(trip, baseRevision) {
      const next = parse(trip);
      if (next.activePlan.revision !== baseRevision + 1) return { ok: false, code: "stale_revision" };
      const result = await (await getDb()).acceptTripRevision(next.id, baseRevision, next);
      if (!result.ok) return { ok: false, code: result.code === "not_found" ? "not_found" : "stale_revision" };
      notify();
      return { ok: true };
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
