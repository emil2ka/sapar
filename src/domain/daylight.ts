/**
 * Sun times and position (NOAA "General Solar Position" approximation, about ±1–2 min / ±0.5°).
 * Pure. Times are minutes since local midnight in Asia/Almaty, which has been UTC+5 with no DST
 * since 2024-03-01. Coordinates are GeoJSON [longitude, latitude].
 */
import type { NightDriving } from "./types";

export const ALMATY_UTC_OFFSET_MIN = 5 * 60;
/** Used wherever TripInput.nightDriving is undefined. */
export const DEFAULT_NIGHT_DRIVING: NightDriving = "avoid";

const RAD = Math.PI / 180;

function dayOfYear(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000) + 1;
}

function isLeap(date: string): boolean {
  const y = Number(date.slice(0, 4));
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Equation of time (minutes) and declination (radians) at a local clock minute of `date`. */
function solarTerms(date: string, localMinute: number): { eqTimeMin: number; declRad: number } {
  const utcHour = (localMinute - ALMATY_UTC_OFFSET_MIN) / 60;
  const g = ((2 * Math.PI) / (isLeap(date) ? 366 : 365)) * (dayOfYear(date) - 1 + (utcHour - 12) / 24);
  const eqTimeMin =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const declRad =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  return { eqTimeMin, declRad };
}

/**
 * Sunrise and sunset (minutes since local midnight, rounded). Polar day/night are clamped to 0/1440,
 * which never happens at the pilot's latitudes.
 */
export function sunTimes(date: string, at: readonly [number, number]): { sunriseMin: number; sunsetMin: number } {
  const [lng, lat] = at;
  const event = (sign: 1 | -1, guessMin: number): number => {
    // Two passes: solar terms are re-evaluated at the first estimate of the event time.
    let minute = guessMin;
    for (let pass = 0; pass < 2; pass += 1) {
      const { eqTimeMin, declRad } = solarTerms(date, minute);
      const cosHa =
        Math.cos(90.833 * RAD) / (Math.cos(lat * RAD) * Math.cos(declRad)) - Math.tan(lat * RAD) * Math.tan(declRad);
      if (cosHa > 1) return 720; // polar night: no sunrise/sunset
      if (cosHa < -1) return sign === -1 ? 0 : 1440; // polar day
      const haDeg = Math.acos(cosHa) / RAD;
      const utcMin = 720 - 4 * (lng - sign * haDeg) - eqTimeMin;
      minute = utcMin + ALMATY_UTC_OFFSET_MIN;
    }
    return minute;
  };
  return { sunriseMin: Math.round(event(-1, 360)), sunsetMin: Math.round(event(1, 1080)) };
}

/** Sun azimuth (degrees clockwise from north) and altitude (degrees, no refraction) at a local minute. */
export function sunPosition(
  date: string,
  minute: number,
  at: readonly [number, number],
): { azimuthDeg: number; altitudeDeg: number } {
  const [lng, lat] = at;
  const { eqTimeMin, declRad } = solarTerms(date, minute);
  const trueSolarMin = minute + eqTimeMin + 4 * lng - ALMATY_UTC_OFFSET_MIN;
  const haRad = (trueSolarMin / 4 - 180) * RAD;
  const latRad = lat * RAD;
  const cosZenith = Math.sin(latRad) * Math.sin(declRad) + Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad);
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZenith)));
  const azimuthFromSouth = Math.atan2(
    Math.sin(haRad),
    Math.cos(haRad) * Math.sin(latRad) - Math.tan(declRad) * Math.cos(latRad),
  );
  const azimuthDeg = (azimuthFromSouth / RAD + 180 + 360) % 360;
  return { azimuthDeg: Math.round(azimuthDeg * 10) / 10, altitudeDeg: Math.round((90 - zenith / RAD) * 10) / 10 };
}

/** Local calendar date of trip day `day` (1-based). */
export function tripDate(startDate: string, day: number): string {
  const [y, m, d] = startDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + day - 1)).toISOString().slice(0, 10);
}
