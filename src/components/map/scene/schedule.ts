/**
 * The plan on the clock: when the car is where, and which part of a road it drives in the dark. Pure. Times are the plan's own
 * minutes since local midnight; on a road the car is taken to move evenly.
 */
import { DAY_START_MINUTE } from "@/domain/optimizer";
import type { Coordinates, POI } from "@/domain/types";
import { isOvernight, type Itinerary } from "../itinerary";
import type { GeometryIndex } from "../roads";
import { addDays, sunTimes } from "./sun";

const MINUTES_PER_DAY = 1440;
/** Sunset is a whole minute, so a finer step would not change the picture. */
const DARK_STEP_MIN = 2;

export type Span = { from: number; to: number };

export type Stay = { kind: "stay"; poiId: string; start: number; end: number; overnight: boolean };
export type Drive = {
  kind: "drive";
  edgeId: string;
  geometryId: string;
  from: string;
  to: string;
  distanceM: number;
  start: number;
  end: number;
  /** Parts of the road driven with the sun down, as shares 0..1 of its length. */
  dark: Span[];
};
export type DaySchedule = { day: number; date: string; items: (Stay | Drive)[]; start: number; end: number; sunrise: number; sunset: number };

export type ScheduleInput = {
  itinerary: Itinerary;
  pois: readonly POI[];
  lines: GeometryIndex;
  startDate: string;
};

export function buildSchedule({ itinerary, pois, lines, startDate }: ScheduleInput): DaySchedule[] {
  const place = new Map(pois.map((poi) => [poi.id, poi.coordinates]));
  const firstDay = itinerary.days[0]?.day ?? 1;
  let morning = DAY_START_MINUTE;

  return itinerary.days.map((planDay): DaySchedule => {
    const date = addDays(startDate, planDay.day - 1);
    const items: (Stay | Drive)[] = [];
    let cursor = planDay.day === firstDay ? DAY_START_MINUTE : morning;
    let here: string | null = null;
    planDay.items.forEach((item, index) => {
      if (item.kind === "leg") {
        const { edge } = item.leg;
        const next = planDay.items[index + 1];
        const arrival = next?.kind === "stop" && next.stop.poiId === edge.to ? next.stop.arrivalMinute : null;
        const start = arrival === null ? cursor : Math.max(cursor, arrival - edge.durationMin);
        const end = arrival === null ? start + edge.durationMin : Math.max(start, arrival);
        const line = lines.get(edge.geometryId) ?? null;
        const at = (share: number): Coordinates | null => (line === null ? null : pointAt(line, share));
        items.push({
          kind: "drive",
          edgeId: edge.id,
          geometryId: edge.geometryId,
          from: edge.from,
          to: edge.to,
          distanceM: edge.distanceM,
          start,
          end,
          dark: darkSpans(start, end, date, (share) => at(share) ?? place.get(share < 0.5 ? edge.from : edge.to) ?? null),
        });
        cursor = end;
        here = edge.to;
        return;
      }
      const { stop } = item;
      const overnight = isOvernight(stop);
      const start = Math.max(cursor, stop.arrivalMinute);
      const end = overnight ? MINUTES_PER_DAY : Math.max(start, stop.departureMinute);
      items.push({ kind: "stay", poiId: stop.poiId, start, end, overnight });
      if (overnight) morning = stop.departureMinute - MINUTES_PER_DAY;
      cursor = end;
      here = stop.poiId;
    });
    const start = items[0]?.start ?? DAY_START_MINUTE;
    const last = items.at(-1);
    const end = last === undefined ? start : last.kind === "stay" && last.overnight ? last.start : last.end;
    const at = place.get(here ?? itinerary.endId ?? "") ?? pois[0]?.coordinates ?? ([78.05, 43.6] as Coordinates);
    const sun = sunTimes(date, at);
    return { day: planDay.day, date, items, start, end, sunrise: sun.sunriseMin, sunset: sun.sunsetMin };
  });
}

/** Where the sun is under the horizon for the place where the car is at that minute. */
function darkSpans(start: number, end: number, date: string, at: (share: number) => Coordinates | null): Span[] {
  const length = end - start;
  if (length <= 0) return [];
  const isDark = (share: number): boolean => {
    const coordinates = at(share);
    if (coordinates === null) return false;
    const { sunriseMin, sunsetMin } = sunTimes(date, coordinates);
    const minute = start + share * length;
    return minute < sunriseMin || minute >= sunsetMin;
  };
  const steps = Math.max(1, Math.ceil(length / DARK_STEP_MIN));
  const spans: Span[] = [];
  let open: number | null = isDark(0) ? 0 : null;
  for (let i = 1; i <= steps; i += 1) {
    const share = i / steps;
    const dark = isDark(share);
    if (dark === (open !== null)) continue;
    // The sun sets within this step: halve it a few times.
    let a = (i - 1) / steps;
    let b = share;
    for (let k = 0; k < 6; k += 1) {
      const middle = (a + b) / 2;
      if (isDark(middle) === dark) b = middle;
      else a = middle;
    }
    if (dark) open = b;
    else {
      spans.push({ from: open as number, to: b });
      open = null;
    }
  }
  if (open !== null) spans.push({ from: open, to: 1 });
  return spans;
}

/** Point at a share of the length of a line. Lengths on the Mercator plane, like everything in the scene. */
export function pointAt(line: readonly Coordinates[], share: number): Coordinates {
  const scale = Math.cos((line[0][1] * Math.PI) / 180);
  const lengths = line.map((point, i) => (i === 0 ? 0 : Math.hypot((point[0] - line[i - 1][0]) * scale, point[1] - line[i - 1][1])));
  let left = lengths.reduce((sum, value) => sum + value, 0) * Math.min(1, Math.max(0, share));
  for (let i = 1; i < line.length; i += 1) {
    if (left <= lengths[i] && lengths[i] > 0) {
      const t = left / lengths[i];
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
    }
    left -= lengths[i];
  }
  return line[line.length - 1];
}

export type Moment = { kind: "drive"; drive: Drive; share: number } | { kind: "stay"; poiId: string; stay: Stay | null };

/** Where the car is at a minute of a day. Before the first and after the last item it stands where the day starts or ends. */
export function momentAt(schedule: DaySchedule, minute: number): Moment | null {
  const { items } = schedule;
  if (items.length === 0) return null;
  let place: Moment | null = null;
  for (const item of items) {
    if (minute < item.start) {
      return place ?? { kind: "stay", poiId: item.kind === "drive" ? item.from : item.poiId, stay: null };
    }
    if (item.kind === "stay") place = { kind: "stay", poiId: item.poiId, stay: item };
    else if (minute < item.end) return { kind: "drive", drive: item, share: (minute - item.start) / (item.end - item.start) };
    else place = { kind: "stay", poiId: item.to, stay: null };
    if (minute <= item.end && item.kind === "stay") return place;
  }
  return place;
}

/** Minutes of the day's driving with the sun down. */
export function darkMinutes(schedule: DaySchedule): number {
  return Math.round(
    schedule.items.reduce(
      (sum, item) =>
        item.kind === "drive" ? sum + item.dark.reduce((s, span) => s + (span.to - span.from) * (item.end - item.start), 0) : sum,
      0,
    ),
  );
}

/** First minute of a drive with the sun down, null when it is driven by day. */
export function darkSince(drive: Drive): number | null {
  const first = drive.dark[0];
  return first === undefined ? null : Math.round(drive.start + first.from * (drive.end - drive.start));
}

/** What the slider covers: from before dawn or the departure to after dusk or the arrival. */
export function sliderRange(schedule: Pick<DaySchedule, "start" | "end" | "sunrise" | "sunset">): { min: number; max: number } {
  const floor = (value: number) => Math.floor(value / 15) * 15;
  const ceil = (value: number) => Math.ceil(value / 15) * 15;
  return {
    min: Math.max(0, floor(Math.min(schedule.sunrise - 45, schedule.start))),
    max: Math.min(MINUTES_PER_DAY, ceil(Math.max(schedule.sunset + 75, schedule.end))),
  };
}
