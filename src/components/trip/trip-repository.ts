/**
 * The trip storage the app uses. Port and rules: `trip-repository-port.ts`.
 *
 * N4: replace the right-hand side of `tripRepository` with the IndexedDB adapter and delete
 * `temporary-memory-trip-repository.ts`. E2 saves a new trip with `tripRepository.saveTrip(trip)`.
 */
import { createTemporaryMemoryTripRepository } from "./temporary-memory-trip-repository";
import type { TripRepository } from "./trip-repository-port";

export * from "./trip-repository-port";

export const tripRepository: TripRepository = createTemporaryMemoryTripRepository();

/** False while trips are lost on restart; screens must tell the traveler. */
export const TRIP_STORAGE_PERSISTS: boolean = tripRepository.persistent;
