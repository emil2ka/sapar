/** Catalogue filtering and the facts shown about a place. Pure. */
import { placeKind, type PlaceKind } from "@/components/map/places";
import type { OpeningWindow, POI, RegionPack } from "@/domain/types";

export type Access = POI["access"];

/** Empty list = no restriction. Within a list any match is enough, the two lists both apply. */
export type CatalogueFilter = { tags: readonly string[]; access: readonly Access[] };

export const NO_FILTER: CatalogueFilter = { tags: [], access: [] };

const ACCESS_ORDER: readonly Access[] = ["car", "transfer", "walk", "unknown"];

export function matchesFilter(poi: POI, filter: CatalogueFilter): boolean {
  const tagOk = filter.tags.length === 0 || filter.tags.some((tag) => poi.tags.includes(tag));
  const accessOk = filter.access.length === 0 || filter.access.includes(poi.access);
  return tagOk && accessOk;
}

/** Tags present in the pack, most frequent first. */
export function tagOptions(pois: readonly POI[]): string[] {
  const count = new Map<string, number>();
  for (const poi of pois) for (const tag of poi.tags) count.set(tag, (count.get(tag) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
}

export function accessOptions(pois: readonly POI[]): Access[] {
  return ACCESS_ORDER.filter((access) => pois.some((poi) => poi.access === access));
}

export function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export type PlaceGroup = { kind: PlaceKind; places: POI[] };

const KIND_ORDER: readonly PlaceKind[] = ["attraction", "base", "display"];

export function groupPlaces(pois: readonly POI[], pack: Pick<RegionPack, "overnightBaseIds">): PlaceGroup[] {
  return KIND_ORDER.map((kind) => ({
    kind,
    places: pois
      .filter((poi) => placeKind(poi, pack.overnightBaseIds) === kind)
      .sort((a, b) => a.name.localeCompare(b.name, "ru")),
  })).filter((group) => group.places.length > 0);
}

/**
 * What is known about the entrance fee. A missing part is unknown, and a known zero stays an amount:
 * the pack never says that a place is free.
 */
export type FeePart =
  | { kind: "per_person"; amountKzt: number }
  | { kind: "per_group"; amountKzt: number }
  | { kind: "per_person_unknown" }
  | { kind: "per_group_unknown" };

export type Fee = { kind: "unknown" } | { kind: "known"; parts: FeePart[] };

export function entranceFee(poi: Pick<POI, "feePerPersonKzt" | "fixedFeeKzt">): Fee {
  const { feePerPersonKzt: perPerson, fixedFeeKzt: perGroup } = poi;
  if (perPerson === null && perGroup === null) return { kind: "unknown" };
  const parts: FeePart[] = [];
  if (perPerson === null) parts.push({ kind: "per_person_unknown" });
  // A zero is shown only when there is nothing else to show.
  else if (perPerson > 0 || perGroup === 0) parts.push({ kind: "per_person", amountKzt: perPerson });
  if (perGroup === null) parts.push({ kind: "per_group_unknown" });
  else if (perGroup > 0) parts.push({ kind: "per_group", amountKzt: perGroup });
  return { kind: "known", parts };
}

/** Opening windows by weekday, Monday first. */
export function groupHours(windows: readonly OpeningWindow[]): { weekday: number; ranges: string[] }[] {
  const byDay = new Map<number, string[]>();
  for (const { weekday, start, end } of [...windows].sort((a, b) => a.start.localeCompare(b.start))) {
    byDay.set(weekday, [...(byDay.get(weekday) ?? []), `${start}–${end}`]);
  }
  const mondayFirst = (weekday: number) => (weekday + 6) % 7;
  return [...byDay.entries()]
    .sort(([a], [b]) => mondayFirst(a) - mondayFirst(b))
    .map(([weekday, ranges]) => ({ weekday, ranges }));
}

const sourceDate = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Almaty",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** ISO timestamp → "25.11.2026" in local time; the same in both languages. */
export function formatSourceDate(iso: string): string {
  return sourceDate.format(new Date(iso));
}
