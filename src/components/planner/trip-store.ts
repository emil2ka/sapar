/**
 * Where a chosen trip goes. `TripStore` is the port; the IndexedDB adapter (N4, `src/lib/db.ts`)
 * replaces the temporary implementation below. Swap `tripStore` and set `tripStorePersists` to true.
 */
import { TripSchema } from "@/domain/schemas";
import type { Trip } from "@/domain/types";

export interface TripStore {
  save(trip: Trip): Promise<void>;
}

/** TEMPORARY: keeps trips in memory only, so they are gone after a reload. */
export class TemporaryInMemoryTripStore implements TripStore {
  readonly trips = new Map<string, Trip>();

  async save(trip: Trip): Promise<void> {
    this.trips.set(trip.id, TripSchema.parse(trip));
  }
}

export const tripStore: TripStore = new TemporaryInMemoryTripStore();

/** The results page tells the traveler when a saved trip does not survive a reload. */
export const tripStorePersists = false;

/** `crypto.randomUUID` needs HTTPS; this also works on a phone over plain http during development. */
export function newTripId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `trip-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
