/**
 * TEMPORARY: keeps trips in memory until the IndexedDB adapter (N4) lands. Everything is lost when the
 * app restarts or the page reloads; `persistent: false` makes the page say so.
 */
import { ExpenseSchema, TripSchema } from "@/domain/schemas";
import type { Expense, Trip } from "@/domain/types";
import { TripRepositoryError, type TripRepository } from "./trip-repository-port";

export function createTemporaryMemoryTripRepository(): TripRepository {
  /** Trips without expenses; the expense map is canonical. */
  const trips = new Map<string, Trip>();
  const expenses = new Map<string, Expense[]>();
  const listeners = new Set<() => void>();

  const hydrate = (trip: Trip): Trip => structuredClone({ ...trip, expenses: expenses.get(trip.id) ?? [] });
  const notify = () => listeners.forEach((listener) => listener());

  const parse = (trip: Trip): Trip => {
    const parsed = TripSchema.safeParse(trip);
    if (!parsed.success) throw new TripRepositoryError("invalid_trip");
    return parsed.data;
  };

  /** The stored trip, refusing a write that comes from another plan revision. */
  const storedFor = (trip: Trip): Trip => {
    const stored = trips.get(trip.id);
    if (!stored) throw new TripRepositoryError("not_found");
    if (stored.activePlan.revision !== trip.activePlan.revision) throw new TripRepositoryError("stale_revision");
    return stored;
  };

  return {
    persistent: false,

    async getTrip(id) {
      const trip = trips.get(id);
      return trip ? hydrate(trip) : null;
    },

    async listTrips() {
      return [...trips.values()]
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id))
        .map(hydrate);
    },

    async saveTrip(trip) {
      const next = parse(trip);
      if (trips.has(next.id)) storedFor(next);
      else expenses.set(next.id, next.expenses);
      trips.set(next.id, { ...next, expenses: [] });
      notify();
    },

    async addExpense(trip, expense) {
      const next = parse(trip);
      const parsed = ExpenseSchema.safeParse(expense);
      if (!parsed.success || parsed.data.tripId !== next.id) throw new TripRepositoryError("invalid_trip");
      storedFor(next);
      const rows = expenses.get(next.id) ?? [];
      if (rows.some((row) => row.id === parsed.data.id)) throw new TripRepositoryError("duplicate_expense");
      expenses.set(next.id, [...rows, parsed.data]);
      trips.set(next.id, { ...next, expenses: [] });
      notify();
    },

    async removeExpense(trip, expenseId) {
      const next = parse(trip);
      storedFor(next);
      expenses.set(
        next.id,
        (expenses.get(next.id) ?? []).filter((row) => row.id !== expenseId),
      );
      trips.set(next.id, { ...next, expenses: [] });
      notify();
    },

    async acceptTripRevision(trip, baseRevision) {
      const next = parse(trip);
      const stored = trips.get(next.id);
      if (!stored) return { ok: false, code: "not_found" };
      const current = hydrate(stored);
      const stale =
        current.activePlan.revision !== baseRevision ||
        next.activePlan.revision !== baseRevision + 1 ||
        historyKey(current) !== historyKey(next);
      if (stale) return { ok: false, code: "stale_revision" };
      trips.set(next.id, { ...next, expenses: [] });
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

/** What accepting a proposal never changes: where the traveler is, what they visited and paid. */
function historyKey(trip: Trip): string {
  const paid = trip.expenses
    .map((expense) => [expense.id, expense.category, expense.amountKzt] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));
  return JSON.stringify([trip.currentPoiId, trip.currentDay, trip.currentMinute, [...trip.visitedPoiIds].sort(), paid]);
}
