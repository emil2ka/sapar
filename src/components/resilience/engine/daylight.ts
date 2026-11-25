/**
 * TEMPORARY: contract of PLAN §3, written by A until B moves it to `src/domain/daylight.ts` (N8).
 *
 * Sunrise, sunset and the position of the sun by the NOAA solar equations, in Almaty time. Pure and
 * offline. It knows nothing about clouds or mountains: a ridge hides the sun earlier than computed.
 */
import type { Coordinates } from "@/domain/types";

export type SunTimes = { sunriseMin: number; sunsetMin: number };
export type SunPosition = { azimuthDeg: number; altitudeDeg: number };

/** Sunrise and sunset: the upper edge of the sun on the horizon, with standard refraction (NOAA). */
export const SUNSET_ALTITUDE_DEG = -0.833;

const MINUTES_PER_DAY = 1440;
const DAY_MS = 86_400_000;
const UNIX_EPOCH_JULIAN_DAY = 2_440_587.5;
const J2000 = 2_451_545;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Asia/Almaty is UTC+5 since 2024-03-01 and was UTC+6 before. Written down instead of asking `Intl`:
 * a phone with an older WebView still carries the old rule and would be an hour off.
 */
export function almatyOffsetMin(date: string): number {
  return date >= "2024-03-01" ? 300 : 360;
}

/**
 * Minutes since local midnight of `date`, rounded to the nearest minute. Not wrapped: for a place far from
 * the Almaty time zone a value may lie outside 0..1440. Where the sun does not cross the horizon that day,
 * `sunsetMin − sunriseMin` is 1440 (midnight sun) or 0 (polar night), both centred on solar noon.
 */
export function sunTimes(date: string, at: Coordinates): SunTimes {
  const { midnightJulianDay, lon, lat } = place(date, at);
  const offset = almatyOffsetMin(date);
  const noon = refine((utcMin) => solarNoonUtcMin(midnightJulianDay, lon, utcMin), MINUTES_PER_DAY / 2);

  const crossing = (side: -1 | 1): number | null => {
    let utcMin: number | null = noon;
    // Two passes: the sun's declination is taken first at noon, then at the event itself.
    for (let pass = 0; pass < 2 && utcMin !== null; pass += 1) {
      const sun = solarState(midnightJulianDay + utcMin / MINUTES_PER_DAY);
      const hourAngle = hourAngleDeg(lat, sun.declinationDeg);
      utcMin = hourAngle === null ? null : MINUTES_PER_DAY / 2 - 4 * lon - sun.equationOfTimeMin + side * 4 * hourAngle;
    }
    return utcMin;
  };

  const sunrise = crossing(-1);
  const sunset = crossing(1);
  if (sunrise === null || sunset === null) {
    const half = isSunUpAt(midnightJulianDay, noon, lat, lon) ? MINUTES_PER_DAY / 2 : 0;
    const localNoon = Math.round(noon + offset);
    return { sunriseMin: localNoon - half, sunsetMin: localNoon + half };
  }
  return { sunriseMin: Math.round(sunrise + offset), sunsetMin: Math.round(sunset + offset) };
}

/** Azimuth clockwise from north, 0..360; geometric altitude of the sun's centre, without refraction. */
export function sunPosition(date: string, minute: number, at: Coordinates): SunPosition {
  if (!Number.isFinite(minute)) throw new RangeError("minute must be a finite number");
  const { midnightJulianDay, lon, lat } = place(date, at);
  const utcMin = minute - almatyOffsetMin(date);
  const sun = solarState(midnightJulianDay + utcMin / MINUTES_PER_DAY);
  const hourAngle = rad((utcMin + sun.equationOfTimeMin + 4 * lon) / 4 - 180);
  const phi = rad(lat);
  const declination = rad(sun.declinationDeg);

  const sinAltitude = Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle);
  // atan2 form: no division by the cosine of the latitude, so the poles are safe.
  const azimuth = Math.atan2(
    -Math.cos(declination) * Math.sin(hourAngle),
    Math.sin(declination) * Math.cos(phi) - Math.cos(declination) * Math.cos(hourAngle) * Math.sin(phi),
  );
  return { azimuthDeg: mod(deg(azimuth), 360), altitudeDeg: deg(Math.asin(clamp(sinAltitude))) };
}

/** Local calendar date `days` after `date`. */
export function addDays(date: string, days: number): string {
  return new Date(utcMidnight(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday, as in `OpeningWindow.weekday`. */
export function weekdayOf(date: string): number {
  return new Date(utcMidnight(date)).getUTCDay();
}

/** Almaty calendar date and minute of a moment given in ISO UTC. */
export function almatyClock(iso: string): { date: string; minute: number } {
  const utc = Date.parse(iso);
  if (Number.isNaN(utc)) throw new RangeError(`not a moment: ${iso}`);
  const local = new Date(utc + almatyOffsetMin(iso.slice(0, 10)) * 60_000);
  return { date: local.toISOString().slice(0, 10), minute: local.getUTCHours() * 60 + local.getUTCMinutes() };
}

// ---- NOAA solar equations ------------------------------------------------------------------------

function solarState(julianDay: number): { declinationDeg: number; equationOfTimeMin: number } {
  const t = (julianDay - J2000) / 36_525;
  const meanLongitude = mod(280.46646 + t * (36_000.76983 + t * 0.0003032), 360);
  const meanAnomaly = 357.52911 + t * (35_999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const m = rad(meanAnomaly);
  const centre =
    Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m) * 0.000289;
  const node = rad(125.04 - 1934.136 * t);
  const apparentLongitude = rad(meanLongitude + centre - 0.00569 - 0.00478 * Math.sin(node));
  const meanObliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliquity = rad(meanObliquity + 0.00256 * Math.cos(node));

  const y = Math.tan(obliquity / 2) ** 2;
  const l = rad(meanLongitude);
  const equationOfTime =
    y * Math.sin(2 * l) -
    2 * eccentricity * Math.sin(m) +
    4 * eccentricity * y * Math.sin(m) * Math.cos(2 * l) -
    0.5 * y * y * Math.sin(4 * l) -
    1.25 * eccentricity * eccentricity * Math.sin(2 * m);
  return {
    declinationDeg: deg(Math.asin(clamp(Math.sin(obliquity) * Math.sin(apparentLongitude)))),
    equationOfTimeMin: 4 * deg(equationOfTime),
  };
}

function solarNoonUtcMin(midnightJulianDay: number, lon: number, utcMin: number): number {
  return MINUTES_PER_DAY / 2 - 4 * lon - solarState(midnightJulianDay + utcMin / MINUTES_PER_DAY).equationOfTimeMin;
}

/** Null when the sun stays above or below the horizon the whole day. */
function hourAngleDeg(lat: number, declinationDeg: number): number | null {
  const phi = rad(lat);
  const d = rad(declinationDeg);
  const denominator = Math.cos(phi) * Math.cos(d);
  const cosine = (Math.sin(rad(SUNSET_ALTITUDE_DEG)) - Math.sin(phi) * Math.sin(d)) / denominator;
  return Number.isFinite(cosine) && Math.abs(cosine) <= 1 ? deg(Math.acos(cosine)) : null;
}

/** Only asked when the sun does not cross the horizon, so its highest point that day decides. */
function isSunUpAt(midnightJulianDay: number, utcMin: number, lat: number, lon: number): boolean {
  const sun = solarState(midnightJulianDay + utcMin / MINUTES_PER_DAY);
  const hourAngle = rad((utcMin + sun.equationOfTimeMin + 4 * lon) / 4 - 180);
  const d = rad(sun.declinationDeg);
  const sinAltitude = Math.sin(rad(lat)) * Math.sin(d) + Math.cos(rad(lat)) * Math.cos(d) * Math.cos(hourAngle);
  return deg(Math.asin(clamp(sinAltitude))) > SUNSET_ALTITUDE_DEG;
}

// ---- helpers ---------------------------------------------------------------------------------------

function place(date: string, [lon, lat]: Coordinates): { midnightJulianDay: number; lon: number; lat: number } {
  const valid = Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
  if (!valid) throw new RangeError(`not coordinates: [${lon}, ${lat}]`);
  return { midnightJulianDay: utcMidnight(date) / DAY_MS + UNIX_EPOCH_JULIAN_DAY, lon, lat };
}

function utcMidnight(date: string): number {
  const match = DATE.exec(date);
  const ms = match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : Number.NaN;
  // Date.UTC would quietly turn 2026-02-30 into March 2.
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date) throw new RangeError(`not a date: ${date}`);
  return ms;
}

function refine(next: (value: number) => number, start: number): number {
  return next(next(start));
}

function rad(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function deg(radians: number): number {
  return (radians * 180) / Math.PI;
}

function mod(value: number, base: number): number {
  return ((value % base) + base) % base;
}

function clamp(value: number): number {
  return Math.min(1, Math.max(-1, value));
}
