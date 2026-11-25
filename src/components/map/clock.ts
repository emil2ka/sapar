/** The moment the map shows, and where the car is then. The store is outside React: during the fly-through it changes many times a second. */
import type { Coordinates, POI } from "@/domain/types";
import type { CarOnMap } from "./engine";
import type { GeometryIndex } from "./roads";
import { Path } from "./scene/path";
import { momentAt, pointAt, type DaySchedule } from "./scene/schedule";

export type Moment = { day: number; minute: number };

export type Clock = {
  get: () => Moment;
  set: (moment: Moment) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createClock(initial: Moment): Clock {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (moment) => {
      if (moment.day === value.day && moment.minute === value.minute) return;
      value = moment;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const paths = new WeakMap<readonly Coordinates[], Path>();

export function carOnRoad(line: readonly Coordinates[], share: number): CarOnMap {
  let path = paths.get(line);
  if (path === undefined) {
    path = new Path(line);
    paths.set(line, path);
  }
  return { coordinates: pointAt(line, share), bearing: path.bearing(share * path.length, 0.5) };
}

/** The car at a minute of a day, or null when the plan has no day or no line for it. */
export function carAt(schedule: DaySchedule | undefined, minute: number, lines: GeometryIndex, pois: readonly POI[]): CarOnMap | null {
  if (schedule === undefined) return null;
  const moment = momentAt(schedule, minute);
  if (moment === null) return null;
  if (moment.kind === "drive") {
    const line = lines.get(moment.drive.geometryId);
    return line === undefined ? null : carOnRoad(line, moment.share);
  }
  const here = pois.find((poi) => poi.id === moment.poiId);
  // On a transfer the car waits where the jeep or the gondola starts.
  const parkedId = here?.access === "transfer" ? (here.transfer?.fromPoiId ?? moment.poiId) : moment.poiId;
  // Parked at the end of the road it came by, otherwise at the start of the one it will take.
  const arrived = schedule.items.filter((item) => item.kind === "drive").findLast((drive) => drive.to === parkedId && drive.end <= minute + 1);
  const leaves = schedule.items.filter((item) => item.kind === "drive").find((drive) => drive.from === parkedId && drive.start >= minute - 1);
  const road = arrived ?? leaves;
  const line = road === undefined ? undefined : lines.get(road.geometryId);
  if (line !== undefined) return carOnRoad(line, road === arrived ? 1 : 0);
  const place = pois.find((poi) => poi.id === parkedId);
  return place === undefined ? null : { coordinates: place.coordinates, bearing: 0 };
}

/** Local date in Almaty, for a map without a plan. */
export function almatyToday(now: Date): string {
  return new Date(now.getTime() + 300 * 60_000).toISOString().slice(0, 10);
}
