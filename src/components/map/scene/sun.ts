/**
 * The sun over the region: NOAA solar equations, Almaty time. Pure and offline. Same signatures as
 * `src/components/resilience/engine/daylight.ts` (E8), so one of the two can replace the other.
 * A ridge hides the sun earlier than computed here.
 */
import type { Coordinates } from "@/domain/types";

export type SunPosition = { azimuthDeg: number; altitudeDeg: number };
export type SunTimes = { sunriseMin: number; sunsetMin: number };

/** Upper edge of the sun on the horizon, with standard refraction. */
export const SUNSET_ALTITUDE_DEG = -0.833;

const DAY_MIN = 1440;
const DAY_MS = 86_400_000;
const RAD = Math.PI / 180;
const sin = (degrees: number) => Math.sin(degrees * RAD);
const cos = (degrees: number) => Math.cos(degrees * RAD);
const clamp1 = (value: number) => Math.min(1, Math.max(-1, value));
const mod = (value: number, base: number) => ((value % base) + base) % base;

/** UTC+5 since 2024-03-01, UTC+6 before; written down because an older WebView still has the old rule. */
export function almatyOffsetMin(date: string): number {
  return date >= "2024-03-01" ? 300 : 360;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Azimuth clockwise from north; geometric altitude of the sun's centre. `minute` = local, may pass 1440. */
export function sunPosition(date: string, minute: number, [lng, lat]: Coordinates): SunPosition {
  const utcMin = minute - almatyOffsetMin(date);
  const { declination, equationMin } = solarState(date, utcMin);
  const hourAngle = (utcMin + equationMin + 4 * lng) / 4 - 180;
  const altitude = Math.asin(clamp1(sin(lat) * sin(declination) + cos(lat) * cos(declination) * cos(hourAngle))) / RAD;
  const azimuth =
    Math.atan2(
      -cos(declination) * sin(hourAngle),
      sin(declination) * cos(lat) - cos(declination) * cos(hourAngle) * sin(lat),
    ) / RAD;
  return { azimuthDeg: mod(azimuth, 360), altitudeDeg: altitude };
}

/** Local minutes of the day, rounded. Outside polar latitudes only, which is all this region needs. */
export function sunTimes(date: string, at: Coordinates): SunTimes {
  const [lng, lat] = at;
  const offset = almatyOffsetMin(date);
  const event = (side: -1 | 1): number => {
    let utcMin = DAY_MIN / 2 - 4 * lng;
    for (let pass = 0; pass < 3; pass += 1) {
      const { declination, equationMin } = solarState(date, utcMin);
      const cosine = (sin(SUNSET_ALTITUDE_DEG) - sin(lat) * sin(declination)) / (cos(lat) * cos(declination));
      utcMin = DAY_MIN / 2 - 4 * lng - equationMin + (side * 4 * Math.acos(clamp1(cosine))) / RAD;
    }
    return Math.round(utcMin + offset);
  };
  return { sunriseMin: event(-1), sunsetMin: event(1) };
}

function solarState(date: string, utcMin: number): { declination: number; equationMin: number } {
  const julianDay = Date.parse(`${date}T00:00:00Z`) / DAY_MS + 2_440_587.5 + utcMin / DAY_MIN;
  const t = (julianDay - 2_451_545) / 36_525;
  const meanLongitude = mod(280.46646 + t * (36_000.76983 + t * 0.0003032), 360);
  const anomaly = 357.52911 + t * (35_999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const centre =
    sin(anomaly) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    sin(2 * anomaly) * (0.019993 - 0.000101 * t) +
    sin(3 * anomaly) * 0.000289;
  const node = 125.04 - 1934.136 * t;
  const longitude = meanLongitude + centre - 0.00569 - 0.00478 * sin(node);
  const obliquity =
    23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * cos(node);
  const declination = Math.asin(clamp1(sin(obliquity) * sin(longitude))) / RAD;
  const y = Math.tan((obliquity / 2) * RAD) ** 2;
  const equation =
    y * sin(2 * meanLongitude) -
    2 * eccentricity * sin(anomaly) +
    4 * eccentricity * y * sin(anomaly) * cos(2 * meanLongitude) -
    0.5 * y * y * sin(4 * meanLongitude) -
    1.25 * eccentricity * eccentricity * sin(2 * anomaly);
  return { declination, equationMin: (4 * equation) / RAD };
}
