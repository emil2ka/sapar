/**
 * The fly-through as plain numbers: the camera over one road, and the order of roads and stops. Pure.
 *
 * Bearing and pitch are worked out for the whole road before the flight and smoothed, so there is nothing to correct on
 * the way: a low camera that would look through a ridge is raised long before it.
 */
import { turn } from "./geo";
import type { Path } from "./path";
import { eyeOf, type Pose } from "./rig";
import type { DaySchedule, Drive, Stay } from "./schedule";

export type HeightAt = (x: number, z: number) => number;

const STEP_KM = 0.5;
/** Half width of the smoothing window along the road, kilometres. */
const SMOOTH_KM = 7;
const PITCHES = [75, 73, 70, 67, 64, 60, 56, 52, 47, 42, 36, 30, 24, 18];
const CLEARANCE_KM = 0.45;

export type Flight = {
  length: number;
  /** Seconds. */
  duration: number;
  poseAt: (share: number) => Pose;
  /** Height the camera looks at, smoothed, scene kilometres. */
  lookAt: (share: number) => number;
};

/** Long roads fly faster, so that a day takes a minute or two and not ten. */
export function flightSeconds(km: number): number {
  return 5 + 2.1 * Math.sqrt(Math.max(0, km));
}

/** Leaves slowly, arrives slowly, even in between. 0..1 → 0..1. */
export function eased(t: number): number {
  const ramp = 0.18;
  const x = Math.min(1, Math.max(0, t));
  const top = 1 / (1 - ramp);
  if (x < ramp) return (top * x * x) / (2 * ramp);
  if (x > 1 - ramp) return 1 - (top * (1 - x) * (1 - x)) / (2 * ramp);
  return top * (x - ramp / 2);
}

/** The camera looks over the car, so the road ahead and the mountains fill the upper half of the picture. */
const LOOK_OVER_KM = 0.7;

export function buildFlight(path: Path, heightAt: HeightAt, distance = 8): Flight {
  const count = Math.max(2, Math.ceil(path.length / STEP_KM) + 1);
  const step = path.length / (count - 1);
  const radius = Math.max(1, Math.min(count - 1, Math.round(SMOOTH_KM / Math.max(step, 1e-6))));

  const bearings: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = path.bearing(i * step, 3);
    bearings.push(i === 0 ? raw : bearings[i - 1] + turn(bearings[i - 1], raw));
  }
  const bearing = smooth(smooth(bearings, radius), radius);

  const ground: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const p = path.at(i * step);
    ground.push(heightAt(p.x, p.z));
  }
  const look = smooth(ground, Math.max(1, Math.round(radius / 2))).map((y) => y + LOOK_OVER_KM);

  const pitches: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const p = path.at(i * step);
    pitches.push(clearPitch({ ...p, distance, bearing: bearing[i], pitch: 0 }, look[i], ground[i], heightAt));
  }
  // The lowest pitch around a point, then an average over the same window: the average never exceeds what the point allows.
  const pitch = smooth(lowest(pitches, radius), radius);

  const at = (values: readonly number[], share: number): number => {
    const position = Math.min(1, Math.max(0, share)) * (count - 1);
    const i = Math.min(count - 2, Math.floor(position));
    return values[i] + (values[i + 1] - values[i]) * (position - i);
  };
  return {
    length: path.length,
    duration: flightSeconds(path.length),
    poseAt: (share) => ({
      ...path.at(share * path.length),
      distance,
      bearing: ((at(bearing, share) % 360) + 360) % 360,
      pitch: at(pitch, share),
    }),
    lookAt: (share) => at(look, share),
  };
}

/** The flattest view whose eye is over the ground and from which the car is in sight. */
function clearPitch(pose: Pose, lookY: number, groundY: number, heightAt: HeightAt): number {
  for (const pitch of PITCHES) {
    const eye = eyeOf({ ...pose, pitch }, lookY);
    if (eye.y < heightAt(eye.x, eye.z) + CLEARANCE_KM) continue;
    let clear = true;
    for (let k = 1; k < 24 && clear; k += 1) {
      const t = k / 24;
      const x = eye.x + (pose.x - eye.x) * t;
      const z = eye.z + (pose.z - eye.z) * t;
      const y = eye.y + (Math.max(lookY, groundY) + 0.05 - eye.y) * t;
      clear = y > heightAt(x, z) + 0.12 * (1 - t);
    }
    if (clear) return pitch;
  }
  return PITCHES[PITCHES.length - 1];
}

function smooth(values: readonly number[], radius: number): number[] {
  const last = values.length - 1;
  return values.map((_, i) => {
    let sum = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k += 1) {
      const w = 1 + Math.cos((Math.PI * k) / (radius + 1));
      sum += values[Math.min(last, Math.max(0, i + k))] * w;
      weight += w;
    }
    return sum / weight;
  });
}

function lowest(values: readonly number[], radius: number): number[] {
  return values.map((_, i) => Math.min(...values.slice(Math.max(0, i - radius), i + radius + 1)));
}

// ---- Order of the tour ----

export type TourStep =
  | { kind: "drive"; day: number; drive: Drive }
  | { kind: "stop"; day: number; poiId: string; stay: Stay | null; minute: number };

/** Roads and the places between them. Every place of the plan is a stop; the start of each day as well. */
export function tourSteps(days: readonly DaySchedule[]): TourStep[] {
  const steps: TourStep[] = [];
  for (const schedule of days) {
    const first = schedule.items[0];
    if (first === undefined) continue;
    const previous = steps.at(-1);
    const alreadyThere = previous?.kind === "stop" && first.kind === "drive" && previous.poiId === first.from;
    if (first.kind === "drive" && !alreadyThere) steps.push({ kind: "stop", day: schedule.day, poiId: first.from, stay: null, minute: first.start });
    schedule.items.forEach((item, i) => {
      if (item.kind === "drive") {
        steps.push({ kind: "drive", day: schedule.day, drive: item });
        const next = schedule.items[i + 1];
        if (next === undefined || next.kind === "drive") steps.push({ kind: "stop", day: schedule.day, poiId: item.to, stay: null, minute: item.end });
      } else {
        steps.push({ kind: "stop", day: schedule.day, poiId: item.poiId, stay: item, minute: item.start });
      }
    });
  }
  return steps;
}

/** How long the tour stays at a place before it goes on by itself, seconds. */
export const STOP_SECONDS = 6;

export type TourState = { index: number; seconds: number; playing: boolean; done: boolean };

export const TOUR_START: TourState = { index: 0, seconds: 0, playing: true, done: false };

export function stepSeconds(step: TourStep, kmOf: (drive: Drive) => number): number {
  return step.kind === "stop" ? STOP_SECONDS : flightSeconds(kmOf(step.drive));
}

/** Moves the tour on by the time that has passed. */
export function advance(state: TourState, seconds: number, steps: readonly TourStep[], kmOf: (drive: Drive) => number): TourState {
  if (!state.playing || state.done || steps.length === 0) return state;
  let { index } = state;
  let time = state.seconds + seconds;
  for (;;) {
    const length = stepSeconds(steps[index], kmOf);
    if (time < length) return { index, seconds: time, playing: true, done: false };
    if (index === steps.length - 1) return { index, seconds: length, playing: false, done: true };
    time -= length;
    index += 1;
  }
}

/** The next or previous place; roads in between are skipped. */
export function skip(state: TourState, direction: 1 | -1, steps: readonly TourStep[]): TourState {
  for (let i = state.index + direction; i >= 0 && i < steps.length; i += direction) {
    if (steps[i].kind === "stop") return { index: i, seconds: 0, playing: state.playing && !state.done, done: false };
  }
  return state;
}
