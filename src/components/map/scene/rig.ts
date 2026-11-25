/** Camera of the scene as plain numbers. Pure: the gestures, the fly-through and the tests use the same maths. */
import type { Coordinates } from "@/domain/types";
import type { CameraView, Size } from "../camera";
import { bearingVector, PLANE_KM, toGround, toLngLat, type Ground } from "./geo";

export type Pose = Ground & {
  /** Kilometres from the eye to the point it looks at. */
  distance: number;
  /** Degrees clockwise from north. */
  bearing: number;
  /** 0 = straight down, 90 = at the horizon. */
  pitch: number;
};

/** Vertical angle of view of a wide picture, degrees. */
const FOV = 36;
/** A tall narrow picture gets a wider angle, so that it is not a keyhole: at least this much from side to side. */
const MIN_SIDE_FOV = 30;
const MAX_FOV = 56;

export const MIN_DISTANCE = 0.8;
export const MAX_DISTANCE = 420;
export const MIN_PITCH = 0;
export const MAX_PITCH = 80;

const RAD = Math.PI / 180;

/** High above the map a flat view of the horizon would only show mist. */
export function maxPitchAt(distance: number): number {
  const t = Math.min(1, Math.max(0, (Math.log(distance) - Math.log(60)) / (Math.log(MAX_DISTANCE) - Math.log(60))));
  return MAX_PITCH - 25 * t;
}

export function limited(pose: Pose, bounds: { minX: number; maxX: number; minZ: number; maxZ: number }): Pose {
  const distance = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, pose.distance));
  return {
    x: Math.min(bounds.maxX, Math.max(bounds.minX, pose.x)),
    z: Math.min(bounds.maxZ, Math.max(bounds.minZ, pose.z)),
    distance,
    bearing: ((pose.bearing % 360) + 360) % 360,
    pitch: Math.min(maxPitchAt(distance), Math.max(MIN_PITCH, pose.pitch)),
  };
}

export type Eye = { x: number; y: number; z: number };

/** `lookY` = height of the point the camera looks at. */
export function eyeOf(pose: Pose, lookY: number): Eye {
  const forward = bearingVector(pose.bearing);
  const back = Math.sin(pose.pitch * RAD) * pose.distance;
  return {
    x: pose.x - forward.x * back,
    y: lookY + Math.cos(pose.pitch * RAD) * pose.distance,
    z: pose.z - forward.z * back,
  };
}

export function fovFor(size: Size): number {
  const aspect = size.width / Math.max(1, size.height);
  const needed = (2 * Math.atan(Math.tan((MIN_SIDE_FOV * RAD) / 2) / Math.max(aspect, 0.1))) / RAD;
  return Math.min(MAX_FOV, Math.max(FOV, needed));
}

/** Tangent of half the vertical angle of view. */
function halfTan(size: Size): number {
  return Math.tan((fovFor(size) * RAD) / 2);
}

/** Kilometres on the ground per CSS pixel at the point in the middle of the picture. */
export function kmPerPixel(distance: number, size: Size): number {
  return (2 * distance * halfTan(size)) / Math.max(1, size.height);
}

/** MapLibre zoom ↔ distance, so that the flat map and the scene show the same area. */
export function distanceForZoom(zoom: number, size: Size): number {
  const kmPerPx = PLANE_KM / (512 * 2 ** zoom);
  return (kmPerPx * size.height) / (2 * halfTan(size));
}

export function zoomForDistance(distance: number, size: Size): number {
  return Math.log2(PLANE_KM / (512 * kmPerPixel(distance, size)));
}

export function poseFromView(view: CameraView, size: Size): Pose {
  return { ...toGround(view.center), distance: distanceForZoom(view.zoom, size), bearing: view.bearing, pitch: view.pitch };
}

export function viewFromPose(pose: Pose, size: Size): CameraView {
  return {
    center: toLngLat(pose),
    zoom: zoomForDistance(pose.distance, size),
    bearing: pose.bearing,
    pitch: pose.pitch,
  };
}

/** Pose that shows all points with the given free margins, keeping bearing and pitch. */
export function poseFor(points: readonly Coordinates[], size: Size, margin: number, bearing: number, pitch: number): Pose | null {
  if (points.length === 0) return null;
  const forward = bearingVector(bearing);
  const right = { x: -forward.z, z: forward.x };
  let minA = Number.POSITIVE_INFINITY;
  let maxA = Number.NEGATIVE_INFINITY;
  let minB = Number.POSITIVE_INFINITY;
  let maxB = Number.NEGATIVE_INFINITY;
  for (const point of points) {
    const { x, z } = toGround(point);
    const a = x * right.x + z * right.z;
    const b = x * forward.x + z * forward.z;
    minA = Math.min(minA, a);
    maxA = Math.max(maxA, a);
    minB = Math.min(minB, b);
    maxB = Math.max(maxB, b);
  }
  const a = (minA + maxA) / 2;
  const b = (minB + maxB) / 2;
  const tan = halfTan(size);
  const usable = Math.max(0.2, 1 - margin);
  const acrossNeeded = (maxA - minA) / 2 / (tan * (size.width / Math.max(1, size.height)) * usable);
  // Depth shrinks with the pitch, but the far edge is further from the eye.
  const alongNeeded = ((maxB - minB) / 2) * (Math.cos(pitch * RAD) / (tan * usable) + Math.sin(pitch * RAD));
  return {
    x: right.x * a + forward.x * b,
    z: right.z * a + forward.z * b,
    distance: Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, Math.max(acrossNeeded + ((maxB - minB) / 2) * Math.sin(pitch * RAD), alongNeeded))),
    bearing,
    pitch,
  };
}

/** Same look, some pixels away: the ground follows the finger. */
export function panned(pose: Pose, dx: number, dy: number, size: Size): Pose {
  const km = kmPerPixel(pose.distance, size);
  const forward = bearingVector(pose.bearing);
  const right = { x: -forward.z, z: forward.x };
  // A low camera sees a longer stretch of ground per pixel.
  const along = (dy * km) / Math.max(0.35, Math.cos(pose.pitch * RAD));
  const across = -dx * km;
  return { ...pose, x: pose.x + right.x * across + forward.x * along, z: pose.z + right.z * across + forward.z * along };
}

/** Zooms so that the ground point under the pointer stays there. */
export function zoomedTo(pose: Pose, factor: number, under: Ground | null): Pose {
  const distance = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, pose.distance * factor));
  if (under === null) return { ...pose, distance };
  const t = 1 - distance / pose.distance;
  return { ...pose, distance, x: pose.x + (under.x - pose.x) * t, z: pose.z + (under.z - pose.z) * t };
}

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  const turn = ((((b.bearing - a.bearing) % 360) + 540) % 360) - 180;
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    distance: Math.exp(Math.log(a.distance) + (Math.log(b.distance) - Math.log(a.distance)) * t),
    bearing: a.bearing + turn * t,
    pitch: a.pitch + (b.pitch - a.pitch) * t,
  };
}
