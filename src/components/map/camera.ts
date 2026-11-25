/**
 * Camera: bounds, padding and the few moves the map makes. Every move goes through this file, so
 * terrain and the fly-through (E9) add pitch and bearing here and nowhere else.
 */
import type { Map as MapLibreMap, PaddingOptions } from "maplibre-gl";

type Point = readonly [number, number];

/** [west, south, east, north]. */
export type Bounds = [number, number, number, number];
export type CameraView = { center: [number, number]; zoom: number; bearing: number; pitch: number };
export type Size = { width: number; height: number };

export const MIN_ZOOM = 5;
/** Road lines in the pack are simplified, so closer zooms would show a road that is not there. */
export const MAX_ZOOM = 12;
/** Fitting a single place or a very short day must not jump to the closest zoom. */
export const FIT_MAX_ZOOM = 10.5;

const MOVE_MS = 450;

export function boundsOf(points: Iterable<Point>): Bounds | null {
  let bounds: Bounds | null = null;
  for (const [lng, lat] of points) {
    if (bounds === null) bounds = [lng, lat, lng, lat];
    else {
      bounds[0] = Math.min(bounds[0], lng);
      bounds[1] = Math.min(bounds[1], lat);
      bounds[2] = Math.max(bounds[2], lng);
      bounds[3] = Math.max(bounds[3], lat);
    }
  }
  return bounds;
}

/** Room for the badge, the zoom buttons and the attribution, never more than a quarter of a side. */
export function fitPadding({ width, height }: Size): PaddingOptions {
  const cap = (value: number, side: number) => Math.min(value, Math.round(side / 4));
  return { top: cap(56, height), right: cap(72, width), bottom: cap(48, height), left: cap(40, width) };
}

export function isInside({ x, y }: { x: number; y: number }, size: Size, padding: PaddingOptions): boolean {
  return (
    x >= (padding.left ?? 0) &&
    y >= (padding.top ?? 0) &&
    x <= size.width - (padding.right ?? 0) &&
    y <= size.height - (padding.bottom ?? 0)
  );
}

/** 0 = jump. */
export function moveDuration(animate: boolean, reducedMotion: boolean): number {
  return animate && !reducedMotion ? MOVE_MS : 0;
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function sizeOf(map: MapLibreMap): Size {
  const { clientWidth, clientHeight } = map.getContainer();
  return { width: clientWidth, height: clientHeight };
}

export function readView(map: MapLibreMap): CameraView {
  const { lng, lat } = map.getCenter();
  return { center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
}

export function fitOptions(size: Size) {
  return { padding: fitPadding(size), maxZoom: FIT_MAX_ZOOM };
}

export function fitTo(map: MapLibreMap, bounds: Bounds, animate: boolean): void {
  map.fitBounds(bounds, {
    ...fitOptions(sizeOf(map)),
    linear: true,
    duration: moveDuration(animate, prefersReducedMotion()),
  });
}

export function zoomBy(map: MapLibreMap, step: number): void {
  map.zoomTo(map.getZoom() + step, { duration: moveDuration(true, prefersReducedMotion()) });
}

/** Brings a place into view; does nothing when it is already visible. */
export function reveal(map: MapLibreMap, point: Point): void {
  const size = sizeOf(map);
  if (isInside(map.project([point[0], point[1]]), size, fitPadding(size))) return;
  map.easeTo({ center: [point[0], point[1]], duration: moveDuration(true, prefersReducedMotion()) });
}
