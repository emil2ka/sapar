import { describe, expect, it } from "vitest";
import { addDays, almatyClock, SUNSET_ALTITUDE_DEG, sunPosition, sunTimes, weekdayOf } from "@/components/resilience/engine/daylight";
import type { Coordinates } from "@/domain/types";

const ALMATY: Coordinates = [76.94573, 43.23639];
const CHARYN: Coordinates = [79.07012, 43.35237];
const TROMSO: Coordinates = [18.9553, 69.6496];
const clock = (text: string) => {
  const [h, m] = text.split(":").map(Number);
  return h * 60 + m;
};
const near = (actual: number, expected: number, tolerance = 1) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);

describe("sunTimes: reference values", () => {
  it("matches the project's earlier measurement to the minute it was rounded to", () => {
    const almaty = sunTimes("2026-12-05", ALMATY);
    near(almaty.sunriseMin, clock("07:09"));
    near(almaty.sunsetMin, clock("16:18"));
    near(sunTimes("2026-12-05", CHARYN).sunsetMin, clock("16:09"));
  });

  it("matches an independent calculation (sunrise-sunset.org, read 2026-11-25): 02:08:20 and 11:17:07 UTC", () => {
    expect(sunTimes("2026-12-05", ALMATY)).toEqual({ sunriseMin: clock("07:08"), sunsetMin: clock("16:17") });
  });

  it("is an hour later by the clock before Almaty moved to UTC+5", () => {
    const before = sunTimes("2024-02-29", ALMATY);
    const after = sunTimes("2024-03-01", ALMATY);
    near(before.sunsetMin - after.sunsetMin, 60, 3);
  });

  it("has long days in June and short ones in December", () => {
    const length = (date: string) => {
      const { sunriseMin, sunsetMin } = sunTimes(date, ALMATY);
      return sunsetMin - sunriseMin;
    };
    expect(length("2026-06-21")).toBeGreaterThan(15 * 60);
    expect(length("2026-12-21")).toBeLessThan(9.25 * 60);
    near(length("2026-03-20"), 12 * 60, 15);
  });

  it("changes by no more than three minutes from day to day, all year, leap day included", () => {
    let previous = sunTimes("2027-12-31", ALMATY);
    for (let day = 0; day < 366; day += 1) {
      const next = sunTimes(addDays("2028-01-01", day), ALMATY);
      near(next.sunriseMin, previous.sunriseMin, 3);
      near(next.sunsetMin, previous.sunsetMin, 3);
      previous = next;
    }
  });
});

describe("sunTimes: where the sun does not set or rise", () => {
  it("gives a full day for the midnight sun and an empty one for the polar night", () => {
    const summer = sunTimes("2026-06-21", TROMSO);
    expect(summer.sunsetMin - summer.sunriseMin).toBe(1440);
    const winter = sunTimes("2026-12-21", TROMSO);
    expect(winter.sunsetMin).toBe(winter.sunriseMin);
  });

  it.each([[90], [-90]])("stays finite at the pole %i", (lat) => {
    for (const date of ["2026-06-21", "2026-12-21", "2026-03-20"]) {
      const { sunriseMin, sunsetMin } = sunTimes(date, [0, lat]);
      expect(Number.isInteger(sunriseMin) && Number.isInteger(sunsetMin)).toBe(true);
      expect([0, 1440]).toContain(sunsetMin - sunriseMin);
      const { azimuthDeg, altitudeDeg } = sunPosition(date, 720, [0, lat]);
      expect(Number.isFinite(azimuthDeg) && Number.isFinite(altitudeDeg)).toBe(true);
    }
  });

  it("is ordered and finite everywhere on a grid of places and dates", () => {
    for (let lat = -90; lat <= 90; lat += 15) {
      for (let lon = -180; lon <= 180; lon += 45) {
        for (const date of ["2026-01-15", "2026-03-20", "2026-06-21", "2026-09-23", "2026-12-05"]) {
          const { sunriseMin, sunsetMin } = sunTimes(date, [lon, lat]);
          expect(sunsetMin - sunriseMin).toBeGreaterThanOrEqual(0);
          expect(sunsetMin - sunriseMin).toBeLessThanOrEqual(1440);
        }
      }
    }
  });

  it.each(["2026-02-30", "2026-13-01", "05.12.2026", "", "2026-1-5"])("refuses the date %j", (date) => {
    expect(() => sunTimes(date, ALMATY)).toThrow(RangeError);
  });

  it.each<[Coordinates]>([[[Number.NaN, 43]], [[77, 91]], [[181, 43]], [[77, Number.POSITIVE_INFINITY]]])("refuses the place %j", (at) => {
    expect(() => sunTimes("2026-12-05", at)).toThrow(RangeError);
    expect(() => sunPosition("2026-12-05", 720, at)).toThrow(RangeError);
  });
});

describe("sunPosition", () => {
  it("is on the horizon at sunrise and sunset, east in the morning and west in the evening", () => {
    for (const date of ["2026-03-20", "2026-06-21", "2026-12-05"]) {
      const { sunriseMin, sunsetMin } = sunTimes(date, CHARYN);
      const rise = sunPosition(date, sunriseMin, CHARYN);
      const set = sunPosition(date, sunsetMin, CHARYN);
      expect(Math.abs(rise.altitudeDeg - SUNSET_ALTITUDE_DEG)).toBeLessThan(0.15);
      expect(Math.abs(set.altitudeDeg - SUNSET_ALTITUDE_DEG)).toBeLessThan(0.15);
      expect(rise.azimuthDeg).toBeLessThan(180);
      expect(set.azimuthDeg).toBeGreaterThan(180);
    }
  });

  it("is due south and highest at solar noon", () => {
    const { sunriseMin, sunsetMin } = sunTimes("2026-12-05", ALMATY);
    const noon = (sunriseMin + sunsetMin) / 2;
    const top = sunPosition("2026-12-05", noon, ALMATY);
    near(top.azimuthDeg, 180, 1);
    near(top.altitudeDeg, 90 - 43.23639 - 22.4, 0.5);
    for (const shift of [-60, 60]) expect(sunPosition("2026-12-05", noon + shift, ALMATY).altitudeDeg).toBeLessThan(top.altitudeDeg);
  });

  it("keeps the azimuth in 0..360 for any minute, the next night included, and refuses a missing one", () => {
    for (let minute = -1440; minute <= 2880; minute += 37) {
      const { azimuthDeg, altitudeDeg } = sunPosition("2026-12-05", minute, ALMATY);
      expect(azimuthDeg).toBeGreaterThanOrEqual(0);
      expect(azimuthDeg).toBeLessThan(360);
      expect(Math.abs(altitudeDeg)).toBeLessThanOrEqual(90);
    }
    expect(() => sunPosition("2026-12-05", Number.NaN, ALMATY)).toThrow(RangeError);
  });
});

describe("dates", () => {
  it("adds days over month, year and leap day", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(weekdayOf("2026-12-06")).toBe(0);
  });

  it("reads a moment in Almaty time whatever the device's own zone is", () => {
    expect(almatyClock("2026-12-05T02:00:00Z")).toEqual({ date: "2026-12-05", minute: 420 });
    expect(almatyClock("2026-12-05T19:30:00Z")).toEqual({ date: "2026-12-06", minute: 30 });
    expect(() => almatyClock("soon")).toThrow(RangeError);
  });
});
