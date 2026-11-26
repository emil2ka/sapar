/**
 * Where a chosen trip goes: the trip repository the trip screen reads (E4). It still lives in memory
 * until the IndexedDB adapter (N4, `src/lib/db.ts`) replaces it there; `tripStorePersists` follows it.
 */
import { tripRepository } from "@/components/trip/trip-repository";
import { TripSchema } from "@/domain/schemas";
import type { Trip } from "@/domain/types";

export interface TripStore {
  save(trip: Trip): Promise<void>;
}

/** Keeps trips in memory only. Tests use it; the app saves through the trip repository. */
export class TemporaryInMemoryTripStore implements TripStore {
  readonly trips = new Map<string, Trip>();

  async save(trip: Trip): Promise<void> {
    this.trips.set(trip.id, TripSchema.parse(trip));
  }
}

export const tripStore: TripStore = { save: (trip) => tripRepository.saveTrip(TripSchema.parse(trip)) };

/** The results page tells the traveler when a saved trip does not survive a reload. */
export const tripStorePersists = tripRepository.persistent;

/** `crypto.randomUUID` needs HTTPS; this also works on a phone over plain http during development. */
export function newTripId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `trip-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
