/**
 * The trip storage the app uses: trips on the device (N4). Port and rules: `trip-repository-port.ts`.
 * The planner saves a new trip with `tripRepository.saveTrip(trip)`. Tests use the in-memory one.
 */
import { createDeviceTripRepository } from "./device-trip-repository";
import type { TripRepository } from "./trip-repository-port";

export * from "./trip-repository-port";

export const tripRepository: TripRepository = createDeviceTripRepository();

/** False while trips are lost on restart; screens must tell the traveler. */
export const TRIP_STORAGE_PERSISTS: boolean = tripRepository.persistent;
