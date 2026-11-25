import { describe, expect, it } from "vitest";
import { lightAt, lightDirection } from "@/components/map/scene/light";
import { addDays, almatyOffsetMin, SUNSET_ALTITUDE_DEG, sunPosition, sunTimes } from "@/components/map/scene/sun";
import type { Coordinates } from "@/domain/types";

const ALMATY: Coordinates = [76.94573, 43.23639];
const CHARYN: Coordinates = [79.07012, 43.35237];
const hm = (hours: number, minutes: number) => hours * 60 + minutes;

describe("sunTimes", () => {
  // Reference from brain/KNOWLEDGE.md: Almaty 16:18, Charyn 16:09; rounding may differ by a minute.
  it("gives the sunset of the demo day", () => {
    expect(Math.abs(sunTimes("2026-12-05", ALMATY).sunsetMin - hm(16, 18))).toBeLessThanOrEqual(1);
    expect(Math.abs(sunTimes("2026-12-05", CHARYN).sunsetMin - hm(16, 9))).toBeLessThanOrEqual(1);
  });

  it("puts the sun on the horizon at that minute", () => {
    for (const date of ["2026-03-20", "2026-06-21", "2026-12-05"]) {
      const { sunriseMin, sunsetMin } = sunTimes(date, ALMATY);
      for (const minute of [sunriseMin, sunsetMin]) {
        expect(Math.abs(sunPosition(date, minute, ALMATY).altitudeDeg - SUNSET_ALTITUDE_DEG)).toBeLessThan(0.2);
      }
      expect(sunsetMin).toBeGreaterThan(sunriseMin);
    }
  });

  it("is longer in June than in December", () => {
    const length = (date: string) => sunTimes(date, ALMATY).sunsetMin - sunTimes(date, ALMATY).sunriseMin;
    expect(length("2026-06-21")).toBeGreaterThan(hm(15, 0));
    expect(length("2026-12-21")).toBeLessThan(hm(9, 10));
  });
});

describe("sunPosition", () => {
  it("is in the south and highest around solar noon", () => {
    const noon = sunPosition("2026-12-05", hm(11, 43), ALMATY);
    expect(Math.abs(noon.azimuthDeg - 180)).toBeLessThan(2);
    expect(Math.abs(noon.altitudeDeg - 24.4)).toBeLessThan(0.6);
  });

  it("goes on past midnight", () => {
    const late = sunPosition("2026-12-05", 1500, ALMATY);
    const next = sunPosition("2026-12-06", 60, ALMATY);
    expect(late.altitudeDeg).toBeCloseTo(next.altitudeDeg, 6);
    expect(late.azimuthDeg).toBeCloseTo(next.azimuthDeg, 6);
  });
});

describe("dates", () => {
  it("knows the change of the time zone and counts days over a month end", () => {
    expect(almatyOffsetMin("2024-02-29")).toBe(360);
    expect(almatyOffsetMin("2024-03-01")).toBe(300);
    expect(addDays("2026-11-29", 3)).toBe("2026-12-02");
  });
});

describe("light", () => {
  it("gets darker without jumps as the sun goes down", () => {
    const strength = (altitude: number) => lightAt(altitude).skyLight.reduce((sum, value) => sum + value, 0);
    expect(strength(20)).toBeGreaterThan(strength(-10));
    for (let altitude = -20; altitude < 70; altitude += 0.25) {
      const a = lightAt(altitude);
      const b = lightAt(altitude + 0.25);
      for (const key of ["sun", "skyLight", "horizon", "zenith"] as const) {
        for (const channel of [0, 1, 2]) expect(Math.abs(a[key][channel] - b[key][channel])).toBeLessThan(0.35);
      }
      expect(a.night).toBeGreaterThanOrEqual(0);
      expect(a.night).toBeLessThanOrEqual(1);
    }
  });

  it("is day above the horizon and night deep under it", () => {
    expect(lightAt(10).night).toBe(0);
    expect(lightAt(-18).night).toBe(1);
  });

  it("always comes from above, from the side of the sun", () => {
    for (const altitude of [-18, -3, 0, 5, 40]) {
      const d = lightDirection(240, altitude);
      expect(d.y).toBeGreaterThan(0);
      expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 6);
      // 240° is west-south-west: light from negative x and positive z (south).
      expect(d.x).toBeLessThan(0);
      expect(d.z).toBeGreaterThan(0);
    }
  });
});
