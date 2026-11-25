import { describe, expect, it } from "vitest";
import { boundsOf, fitPadding, isInside, moveDuration } from "@/components/map/camera";

describe("boundsOf", () => {
  it("is null without points and a point for one point", () => {
    expect(boundsOf([])).toBeNull();
    expect(boundsOf([[77, 43]])).toEqual([77, 43, 77, 43]);
  });

  it("covers all points as [west, south, east, north]", () => {
    expect(
      boundsOf([
        [77, 43],
        [76.5, 44],
        [79, 42.9],
      ]),
    ).toEqual([76.5, 42.9, 79, 44]);
  });
});

describe("fitPadding", () => {
  it("never takes more than a quarter of a side", () => {
    const { top = 0, right = 0, bottom = 0, left = 0 } = fitPadding({ width: 120, height: 100 });
    expect(Math.max(left, right)).toBeLessThanOrEqual(30);
    expect(Math.max(top, bottom)).toBeLessThanOrEqual(25);
  });
});

describe("isInside", () => {
  const size = { width: 400, height: 300 };
  const padding = { top: 50, right: 50, bottom: 50, left: 50 };
  it("counts the padding as outside", () => {
    expect(isInside({ x: 200, y: 150 }, size, padding)).toBe(true);
    expect(isInside({ x: 20, y: 150 }, size, padding)).toBe(false);
    expect(isInside({ x: 200, y: 280 }, size, padding)).toBe(false);
  });
});

describe("moveDuration", () => {
  it("jumps when motion is reduced or not wanted", () => {
    expect(moveDuration(true, true)).toBe(0);
    expect(moveDuration(false, false)).toBe(0);
    expect(moveDuration(true, false)).toBeGreaterThan(0);
  });
});
