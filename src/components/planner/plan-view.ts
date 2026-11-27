/** Pure view helpers for a computed plan: the day timeline, grouped warnings and dates. No planning here. */
import { DAY_START_MINUTE, WARNING } from "@/domain/optimizer";
import type { Plan, RegionPack, TripInput } from "@/domain/types";
import type { Locale } from "@/i18n/messages";

/** The road driven to reach an item; null when the traveler is already there. */
export type TimelineLeg = { distanceM: number; durationMin: number };

export type TimelineItem =
  | { kind: "visit"; poiId: string; arrivalMinute: number; departureMinute: number; leg: TimelineLeg | null }
  | { kind: "overnight"; poiId: string; arrivalMinute: number; leg: TimelineLeg | null }
  | { kind: "finish"; poiId: string; arrivalMinute: number | null; leg: TimelineLeg | null };

export type TimelineDay = {
  day: number;
  startPoiId: string;
  startMinute: number;
  items: TimelineItem[];
  /** Nothing is driven or visited: the day is spent at the base. */
  idle: boolean;
};

/**
 * Plan.stops has visits and overnight stays but not the way home, so the last leg and the arrival at
 * the finish are read from the plan's own last edge.
 */
export function buildTimeline(plan: Plan, input: TripInput, pack: RegionPack): TimelineDay[] {
  const edgeById = new Map(pack.edges.map((edge) => [edge.id, edge]));
  const bases = new Set(pack.overnightBaseIds);
  const edges = plan.edgeIds.map((id) => edgeById.get(id));
  let node = input.startId;
  let nextEdge = 0;

  const takeLeg = (to: string): TimelineLeg | null => {
    if (to === node) return null;
    const edge = edges[nextEdge];
    nextEdge += 1;
    node = to;
    return edge && edge.to === to ? { distanceM: edge.distanceM, durationMin: edge.durationMin } : null;
  };

  return Array.from({ length: input.days }, (_, index): TimelineDay => {
    const day = index + 1;
    const startPoiId = node;
    let clock = DAY_START_MINUTE;

    const items = plan.stops
      .filter((stop) => stop.day === day)
      .map((stop): TimelineItem => {
        const leg = takeLeg(stop.poiId);
        // Attractions are never bases, so a base stop is always the night.
        if (bases.has(stop.poiId)) {
          return { kind: "overnight", poiId: stop.poiId, arrivalMinute: stop.arrivalMinute, leg };
        }
        clock = stop.departureMinute;
        return {
          kind: "visit",
          poiId: stop.poiId,
          arrivalMinute: stop.arrivalMinute,
          departureMinute: stop.departureMinute,
          leg,
        };
      });

    if (day === input.days) {
      const leg = takeLeg(input.endId);
      items.push({ kind: "finish", poiId: input.endId, arrivalMinute: leg ? clock + leg.durationMin : null, leg });
    }
    const idle = items.every((item) => item.kind !== "visit" && item.leg === null);
    return { day, startPoiId, startMinute: DAY_START_MINUTE, items, idle };
  });
}

/** Attractions only, without nights and the finish. */
export function visitCount(plan: Plan, pack: RegionPack): number {
  return plan.stops.filter((stop) => !pack.overnightBaseIds.includes(stop.poiId)).length;
}

// ---- warnings ------------------------------------------------------------------------------------

export type PlanWarning =
  | { code: "demo_data" }
  | { code: "opening_hours_unknown"; poiIds: string[] }
  | { code: "unverified_closure"; poiIds: string[]; edges: { from: string; to: string }[] }
  | { code: "night_driving"; days: number[] }
  | { code: "transfer_estimate"; poiIds: string[] }
  | { code: "wait_reported"; poiIds: string[] }
  | { code: "price_reported"; poiIds: string[] }
  | { code: "over_daily_limit" }
  | { code: "over_budget" }
  | { code: "other"; raw: string };

type PlaceCode = "opening_hours_unknown" | "transfer_estimate" | "wait_reported" | "price_reported";

/** `code:subjectId` strings → one entry per code, the most important first. An unknown code is kept, never hidden. */
export function groupWarnings(warnings: readonly string[]): PlanWarning[] {
  let demo = false;
  let overDay = false;
  let overBudget = false;
  const places: Record<PlaceCode, string[]> = {
    opening_hours_unknown: [],
    transfer_estimate: [],
    wait_reported: [],
    price_reported: [],
  };
  const nightDays: number[] = [];
  const closurePois: string[] = [];
  const closureEdges: { from: string; to: string }[] = [];
  const other: PlanWarning[] = [];

  for (const warning of new Set(warnings)) {
    const colon = warning.indexOf(":");
    const code = colon === -1 ? warning : warning.slice(0, colon);
    const subject = colon === -1 ? "" : warning.slice(colon + 1);
    const day = Number(subject);
    if (code === WARNING.demoData) demo = true;
    else if (code === WARNING.overDailyLimit) overDay = true;
    else if (code === WARNING.overBudget) overBudget = true;
    else if (code === WARNING.nightDriving && Number.isInteger(day) && day > 0) {
      if (!nightDays.includes(day)) nightDays.push(day);
    } else if (isPlaceCode(code) && subject !== "") {
      if (!places[code].includes(subject)) places[code].push(subject);
    } else if (code === WARNING.unverifiedClosure && subject !== "") {
      const [from, to] = subject.split("__");
      if (to === undefined) closurePois.push(subject);
      else closureEdges.push({ from, to });
    } else other.push({ code: "other", raw: warning });
  }

  const grouped: PlanWarning[] = [];
  if (closurePois.length > 0 || closureEdges.length > 0) {
    grouped.push({ code: "unverified_closure", poiIds: closurePois, edges: closureEdges });
  }
  if (overBudget) grouped.push({ code: "over_budget" });
  if (overDay) grouped.push({ code: "over_daily_limit" });
  if (nightDays.length > 0) grouped.push({ code: "night_driving", days: nightDays.toSorted((a, b) => a - b) });
  for (const code of ["wait_reported", "price_reported", "opening_hours_unknown", "transfer_estimate"] as const) {
    if (places[code].length > 0) grouped.push({ code, poiIds: places[code] });
  }
  grouped.push(...other);
  if (demo) grouped.push({ code: "demo_data" });
  return grouped;
}

function isPlaceCode(code: string): code is PlaceCode {
  return (
    code === WARNING.openingHoursUnknown ||
    code === WARNING.transferEstimate ||
    code === WARNING.waitReported ||
    code === WARNING.priceReported
  );
}

// ---- dates ---------------------------------------------------------------------------------------

const LOCALE_TAG: Record<Locale, string> = { ru: "ru-RU", kk: "kk-KZ" };

/** "сб, 5 декабря 2026 г.": a picked date in the app's language, whatever the phone's language is. */
export function formatPickedDate(isoDate: string, locale: Locale): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (match === null) return "";
  const [, year, month, day] = match.map(Number);
  return new Intl.DateTimeFormat(LOCALE_TAG[locale], {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** Calendar date of the given trip day. Dates are local to the trip, so no time zone shift is applied. */
export function formatTripDate(startDate: string, day: number, locale: Locale): string {
  const [year, month, date] = startDate.split("-").map(Number);
  return new Intl.DateTimeFormat(LOCALE_TAG[locale], {
    weekday: "short",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, date + day - 1)));
}
