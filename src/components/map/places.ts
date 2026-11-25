/** What each place is on the map, why some cannot be in a route, and which names fit. Pure. */
import type { Coordinates, POI, RegionPack } from "@/domain/types";
import type { Size } from "./camera";
import { isOvernight, type Itinerary } from "./itinerary";

export type PlaceKind = "attraction" | "base" | "display";

/** A place the car does not reach, but a jeep or a gondola with a known price does. */
export function reachedByTransfer(poi: Pick<POI, "access" | "transfer">): boolean {
  return poi.access === "transfer" && poi.transfer !== undefined;
}

export function placeKind(poi: Pick<POI, "id" | "access" | "transfer">, baseIds: readonly string[]): PlaceKind {
  if (reachedByTransfer(poi)) return "attraction";
  if (poi.access !== "car") return "display";
  return baseIds.includes(poi.id) ? "base" : "attraction";
}

/** Names on the map drop the part in parentheses; lists and details keep the full name. */
export function shortName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "") || name;
}

export type RouteBlocker = "walk" | "transfer" | "access_unknown" | "fee_unknown" | "no_roads";

/** Why the planner will not route through a place. Mirrors the exclusions in `src/domain/optimizer.ts`. */
export function routeBlockers(poi: POI, pack: Pick<RegionPack, "edges">): RouteBlocker[] {
  const blockers: RouteBlocker[] = [];
  if (poi.access === "walk") blockers.push("walk");
  if (poi.access === "transfer" && poi.transfer === undefined) blockers.push("transfer");
  if (poi.access === "unknown") blockers.push("access_unknown");
  if (poi.feePerPersonKzt === null || poi.fixedFeeKzt === null) blockers.push("fee_unknown");
  if (poi.access === "car" || reachedByTransfer(poi)) {
    // The car waits where the transfer starts.
    const node = poi.transfer?.fromPoiId ?? poi.id;
    const usable = pack.edges.filter((edge) => edge.accessible);
    const canArrive = usable.some((edge) => edge.to === node);
    const canLeave = usable.some((edge) => edge.from === node);
    if (!canArrive || !canLeave) blockers.push("no_roads");
  }
  return blockers;
}

export type PlaceMarker = {
  id: string;
  name: string;
  label: string;
  coordinates: Coordinates;
  kind: PlaceKind;
  /** Place in the order of visits, 1-based; null when the plan does not visit it. */
  order: number | null;
  /** Days of the plan that stop here. */
  days: number[];
  overnight: boolean;
  isStart: boolean;
  isEnd: boolean;
  /** Not on the plan, or not on the day in focus. */
  dimmed: boolean;
};

/** Plan stops first in visiting order, then the rest by name: this is also the tab order. */
export function placeMarkers(
  pack: Pick<RegionPack, "pois" | "overnightBaseIds">,
  itinerary: Itinerary | null,
  day: number | null,
): PlaceMarker[] {
  const stops = itinerary?.days.flatMap((planDay) =>
    planDay.items.flatMap((item) => (item.kind === "stop" ? [item.stop] : [])),
  );
  const order = new Map<string, number>();
  const days = new Map<string, Set<number>>();
  const overnight = new Set<string>();
  for (const stop of stops ?? []) {
    if (isOvernight(stop)) overnight.add(stop.poiId);
    else if (!order.has(stop.poiId)) order.set(stop.poiId, order.size + 1);
    days.set(stop.poiId, (days.get(stop.poiId) ?? new Set<number>()).add(stop.day));
  }
  // The day in focus also includes where that day starts and ends.
  const focused = new Set(
    (itinerary?.legs ?? [])
      .filter((leg) => day === null || leg.day === day)
      .flatMap((leg) => [leg.edge.from, leg.edge.to]),
  );

  return pack.pois
    .map((poi): PlaceMarker => {
      const poiDays = [...(days.get(poi.id) ?? [])].sort((a, b) => a - b);
      const onDay = day === null ? poiDays.length > 0 : poiDays.includes(day);
      return {
        id: poi.id,
        name: poi.name,
        label: shortName(poi.name),
        coordinates: poi.coordinates,
        kind: placeKind(poi, pack.overnightBaseIds),
        order: order.get(poi.id) ?? null,
        days: poiDays,
        overnight: overnight.has(poi.id),
        isStart: itinerary !== null && itinerary.startId === poi.id,
        isEnd: itinerary !== null && itinerary.endId === poi.id,
        dimmed: itinerary !== null && !onDay && !focused.has(poi.id),
      };
    })
    .sort(
      (a, b) =>
        (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) ||
        a.name.localeCompare(b.name, "ru"),
    );
}

// ---- Names on the map ----

export type LabelSide = "right" | "left";
export type Projector = (coordinates: Coordinates) => { x: number; y: number };
type Box = { left: number; top: number; right: number; bottom: number };

/** Half of the marker and the gap before its name, in CSS pixels. */
const MARKER_RADIUS = 14;
const LABEL_HEIGHT = 18;
/** Rough width of a 12px character; an estimate keeps this free of layout reads. */
const CHAR_WIDTH = 6.8;
const LABEL_PADDING = 8;

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function labelPriority(marker: PlaceMarker, selectedId: string | null): number {
  if (marker.id === selectedId) return 0;
  if (marker.order !== null && !marker.dimmed) return 1;
  if (marker.isStart || marker.isEnd || marker.overnight) return 2;
  if (marker.dimmed) return 6;
  if (marker.kind === "base") return 3;
  return marker.kind === "attraction" ? 4 : 5;
}

/**
 * Names that fit without covering each other or another marker, most important first. The selected
 * place always keeps its name.
 */
export function placeLabels(
  markers: readonly PlaceMarker[],
  selectedId: string | null,
  size: Size,
  project: Projector,
): Map<string, LabelSide> {
  const spots = markers
    .map((marker) => ({ marker, point: project(marker.coordinates) }))
    .filter(({ point }) => point.x >= 0 && point.y >= 0 && point.x <= size.width && point.y <= size.height)
    .sort(
      (a, b) =>
        labelPriority(a.marker, selectedId) - labelPriority(b.marker, selectedId) ||
        a.marker.id.localeCompare(b.marker.id),
    );
  const glyphs = spots.map(({ marker, point }) => ({
    id: marker.id,
    box: {
      left: point.x - MARKER_RADIUS,
      top: point.y - MARKER_RADIUS,
      right: point.x + MARKER_RADIUS,
      bottom: point.y + MARKER_RADIUS,
    },
  }));

  const taken: Box[] = [];
  const result = new Map<string, LabelSide>();
  for (const { marker, point } of spots) {
    const width = marker.label.length * CHAR_WIDTH + LABEL_PADDING;
    const boxFor = (side: LabelSide): Box => {
      const left = side === "right" ? point.x + MARKER_RADIUS : point.x - MARKER_RADIUS - width;
      return { left, right: left + width, top: point.y - LABEL_HEIGHT / 2, bottom: point.y + LABEL_HEIGHT / 2 };
    };
    const inside = (box: Box) => box.left >= 0 && box.right <= size.width;
    const free = (box: Box) =>
      !taken.some((other) => overlaps(box, other)) &&
      !glyphs.some((glyph) => glyph.id !== marker.id && overlaps(box, glyph.box));

    const sides: LabelSide[] = ["right", "left"];
    const side =
      sides.find((candidate) => inside(boxFor(candidate)) && free(boxFor(candidate))) ??
      (marker.id === selectedId ? (sides.find((candidate) => inside(boxFor(candidate))) ?? "right") : undefined);
    if (side === undefined) continue;
    result.set(marker.id, side);
    taken.push(boxFor(side));
  }
  return result;
}
