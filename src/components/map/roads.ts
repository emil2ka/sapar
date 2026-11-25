/**
 * Road lines for the map. Pure. Only real geometry from the pack is drawn: an edge without a line is
 * left out and reported, never replaced by a straight segment.
 */
import { EdgeGeometrySchema } from "@/domain/pack";
import type { Coordinates, Edge, POI } from "@/domain/types";
import { boundsOf, type Bounds } from "./camera";
import type { Itinerary, PlanLeg } from "./itinerary";
import { daySlot } from "./palette";

/** Line of an edge by `Edge.geometryId`. */
export type GeometryIndex = ReadonlyMap<string, Coordinates[]>;

export type RoadFeature<P> = {
  type: "Feature";
  properties: P;
  geometry: { type: "LineString"; coordinates: Coordinates[] };
};
export type RoadCollection<P> = { type: "FeatureCollection"; features: RoadFeature<P>[] };

export type NetworkRoads = RoadCollection<{ edgeId: string }>;
export type PlanRoads = RoadCollection<{ edgeId: string; day: number; slot: number; active: boolean }>;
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

/** `day` = the day in focus; null = all of them. */
export function planRoads(
  legs: readonly PlanLeg[],
  lines: GeometryIndex,
  day: number | null,
): { roads: PlanRoads; missing: PlanLeg[] } {
  const features: PlanRoads["features"] = [];
  const missing: PlanLeg[] = [];
  for (const leg of legs) {
    const line = lines.get(leg.edge.geometryId);
    if (line) {
      features.push(
        road(line, {
          edgeId: leg.edge.id,
          day: leg.day,
          slot: daySlot(leg.day),
          active: day === null || leg.day === day,
        }),
      );
    } else missing.push(leg);
  }
  return { roads: { type: "FeatureCollection", features }, missing };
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
