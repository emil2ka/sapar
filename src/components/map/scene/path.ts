/** A line on the ground measured by its length. Pure. */
import type { Coordinates } from "@/domain/types";
import { bearingOf, toGround, type Ground } from "./geo";

export type PathPoint = Ground & { along: number };

export class Path {
  readonly points: PathPoint[];
  readonly length: number;

  constructor(line: readonly Coordinates[]) {
    let along = 0;
    let last: Ground | null = null;
    this.points = [];
    for (const coordinates of line) {
      const { x, z } = toGround(coordinates);
      if (last !== null) {
        const step = Math.hypot(x - last.x, z - last.z);
        if (step < 1e-6) continue;
        along += step;
      }
      this.points.push({ x, z, along });
      last = { x, z };
    }
    this.length = along;
  }

  /** Point at a distance from the start, kilometres. */
  at(along: number): Ground {
    const { points } = this;
    if (points.length === 0) return { x: 0, z: 0 };
    const target = Math.min(this.length, Math.max(0, along));
    let low = 0;
    let high = points.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (points[middle].along <= target) low = middle;
      else high = middle;
    }
    const a = points[low];
    const b = points[high];
    const span = b.along - a.along;
    const t = span === 0 ? 0 : (target - a.along) / span;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  }

  /** Direction of travel averaged over `window` kilometres around the point, so corners are driven smoothly. */
  bearing(along: number, window: number): number {
    const half = Math.max(window / 2, 1e-4);
    const a = this.at(along - half);
    const b = this.at(along + half);
    if (Math.hypot(b.x - a.x, b.z - a.z) < 1e-6) return 0;
    return bearingOf(b.x - a.x, b.z - a.z);
  }

  /** Evenly spaced points, ends included, corners kept. */
  resampled(from: number, to: number, step: number): PathPoint[] {
    const result: PathPoint[] = [];
    const add = (along: number) => {
      const last = result[result.length - 1];
      if (last !== undefined && along - last.along < step * 0.08) return;
      result.push({ ...this.at(along), along });
    };
    let next = from;
    add(from);
    for (const point of this.points) {
      if (point.along <= from) continue;
      if (point.along >= to) break;
      for (next += step; next < point.along - step * 0.3; next += step) add(next);
      add(point.along);
      next = point.along;
    }
    for (next += step; next < to - step * 0.3; next += step) add(next);
    result.push({ ...this.at(to), along: to });
    return result;
  }
}

/**
 * The same line with its corners rounded. The stored lines are simplified to 8 m, so a bend is a corner; cutting it by at most
 * `cut` kilometres keeps the road where it is and lets a wide line turn without teeth.
 */
export function rounded(line: readonly Coordinates[], cut: number): Coordinates[] {
  let points = line.map((point) => [...point] as Coordinates);
  for (let pass = 0; pass < 2; pass += 1) {
    const next: Coordinates[] = [points[0]];
    for (let i = 1; i < points.length - 1; i += 1) {
      const here = points[i];
      const g = toGround(here);
      const towards = (other: Coordinates): Coordinates => {
        const o = toGround(other);
        const length = Math.hypot(o.x - g.x, o.z - g.z);
        const t = length === 0 ? 0 : Math.min(0.28, cut / length);
        return [here[0] + (other[0] - here[0]) * t, here[1] + (other[1] - here[1]) * t];
      };
      next.push(towards(points[i - 1]), towards(points[i + 1]));
    }
    next.push(points[points.length - 1]);
    points = next;
  }
  return points;
}
