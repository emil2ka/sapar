/**
 * Road lines for the map. Pure. Only real geometry from the pack is drawn: an edge without a line is
 * left out and reported, never replaced by a straight segment.
 */
import { EdgeGeometrySchema } from "@/domain/pack";
import type { Coordinates, Edge, POI } from "@/domain/types";
import { boundsOf, type Bounds } from "./camera";
import type { Itinerary, PlanLeg } from "./itinerary";
import { daySlot } from "./palette";
import type { Span } from "./scene/schedule";

/** Line of an edge by `Edge.geometryId`. */
export type GeometryIndex = ReadonlyMap<string, Coordinates[]>;

export type RoadFeature<P> = {
  type: "Feature";
  properties: P;
  geometry: { type: "LineString"; coordinates: Coordinates[] };
};
export type RoadCollection<P> = { type: "FeatureCollection"; features: RoadFeature<P>[] };

export type NetworkRoads = RoadCollection<{ edgeId: string }>;
export type PlanRoads = RoadCollection<{ edgeId: string; day: number; slot: number; active: boolean; dark?: boolean }>;
export type RoadLayers = { network: NetworkRoads; plan: PlanRoads };

export const EMPTY_NETWORK: NetworkRoads = { type: "FeatureCollection", features: [] };
export const EMPTY_PLAN_ROADS: PlanRoads = { type: "FeatureCollection", features: [] };

export function parseGeometry(input: unknown): GeometryIndex {
  const geometry = EdgeGeometrySchema.parse(input);
  return new Map(geometry.features.map((feature) => [feature.id, feature.geometry.coordinates]));
}

function road<P>(coordinates: Coordinates[], properties: P): RoadFeature<P> {
  return { type: "Feature", properties, geometry: { type: "LineString", coordinates } };
}

export function networkRoads(edges: readonly Edge[], lines: GeometryIndex): { roads: NetworkRoads; missing: Edge[] } {
  const features: NetworkRoads["features"] = [];
  const missing: Edge[] = [];
  for (const edge of edges) {
    const line = lines.get(edge.geometryId);
    if (line) features.push(road(line, { edgeId: edge.id }));
    else missing.push(edge);
  }
  return { roads: { type: "FeatureCollection", features }, missing };
}

/** Every road of the region once: the detailed lines share their roads, so nothing is drawn over itself. */
export function arcRoads(arcs: readonly Coordinates[][]): NetworkRoads {
  return { type: "FeatureCollection", features: arcs.map((arc, i) => road(arc, { edgeId: `arc-${i}` })) };
}

/**
 * `day` = the day in focus; null = all of them. `darkOf(leg number)` = parts driven with the sun down, as shares of the line: the
 * line is cut there and the dark pieces are marked.
 */
export function planRoads(
  legs: readonly PlanLeg[],
  lines: GeometryIndex,
  day: number | null,
  darkOf: (leg: number) => readonly Span[] = () => [],
): { roads: PlanRoads; missing: PlanLeg[] } {
  const features: PlanRoads["features"] = [];
  const missing: PlanLeg[] = [];
  legs.forEach((leg, number) => {
    const line = lines.get(leg.edge.geometryId);
    if (line === undefined) {
      missing.push(leg);
      return;
    }
    for (const piece of cutLine(line, darkOf(number))) {
      features.push(
        road(piece.line, {
          edgeId: leg.edge.id,
          day: leg.day,
          slot: daySlot(leg.day),
          active: day === null || leg.day === day,
          dark: piece.dark,
        }),
      );
    }
  });
  return { roads: { type: "FeatureCollection", features }, missing };
}

/** Pieces of a line inside and outside the spans, in order; neighbours share their end point. */
export function cutLine(line: Coordinates[], spans: readonly Span[]): { line: Coordinates[]; dark: boolean }[] {
  if (spans.length === 0) return [{ line, dark: false }];
  const scale = Math.cos((line[0][1] * Math.PI) / 180);
  const along = [0];
  for (let i = 1; i < line.length; i += 1) along.push(along[i - 1] + Math.hypot((line[i][0] - line[i - 1][0]) * scale, line[i][1] - line[i - 1][1]));
  const total = along[along.length - 1];
  if (total === 0) return [{ line, dark: false }];
  const at = (length: number): Coordinates => {
    const i = Math.max(1, along.findIndex((value) => value >= length));
    const span = along[i] - along[i - 1];
    const t = span === 0 ? 0 : (length - along[i - 1]) / span;
    return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
  };

  const marks = [0, ...spans.flatMap((span) => [span.from, span.to]), 1];
  const pieces: { line: Coordinates[]; dark: boolean }[] = [];
  for (let k = 1; k < marks.length; k += 1) {
    const from = marks[k - 1] * total;
    const to = marks[k] * total;
    if (to - from < total * 1e-6) continue;
    const inner = line.filter((_, i) => along[i] > from && along[i] < to);
    pieces.push({ line: [from <= 0 ? line[0] : at(from), ...inner, to >= total ? line[line.length - 1] : at(to)], dark: k % 2 === 0 });
  }
  return pieces;
}

/** What the map should show: the plan (or one day of it), otherwise the whole region. */
export function focusBounds(
  pois: readonly POI[],
  itinerary: Itinerary | null,
  roads: PlanRoads,
  day: number | null,
): Bounds | null {
  if (itinerary === null) return boundsOf(pois.map((poi) => poi.coordinates));

  const inFocus = itinerary.days.filter((planDay) => day === null || planDay.day === day);
  const placeIds = new Set(
    inFocus.flatMap((planDay) =>
      planDay.items.flatMap((item) =>
        item.kind === "stop" ? [item.stop.poiId] : [item.leg.edge.from, item.leg.edge.to],
      ),
    ),
  );
  const points: Coordinates[] = pois.filter((poi) => placeIds.has(poi.id)).map((poi) => poi.coordinates);
  for (const feature of roads.features) if (feature.properties.active) points.push(...feature.geometry.coordinates);
  return boundsOf(points) ?? boundsOf(pois.map((poi) => poi.coordinates));
}
