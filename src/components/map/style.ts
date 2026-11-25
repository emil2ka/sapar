/**
 * Local MapLibre style. Pure. Nothing is loaded from the network: elevation tiles, masks and roads come from the pack, there are no
 * glyphs or sprites, so the map opens in airplane mode. Place names are HTML markers, not symbol layers.
 *
 * Layers come in groups, bottom to top: ground, relief, roads.
 */
import type { LayerSpecification, SourceSpecification, StyleSpecification } from "maplibre-gl";
import { DAY_STYLES, MAP_COLORS, RELIEF_TINTS, ROUTE_LOOK } from "./palette";
import type { RoadLayers } from "./roads";

export const NETWORK_SOURCE = "network";
export const PLAN_SOURCE = "plan";
export const ELEVATION_SOURCE = "elevation";
export const WATER_SOURCE = "water";
export const EDGE_SOURCE = "edge";
export const HILLSHADE_LAYER = "hillshade";

const TERRAIN_PATH = "/packs/almaty/terrain";
/** Same numbers as in terrain.json; tests/unit/map-style.test.ts compares them. */
export const TERRAIN_TILES = { minZoom: 6, maxZoom: 10, grid: { minX: 728, maxX: 739, minY: 370, maxY: 377 } } as const;
/** Frame that hides what the coarse tiles show outside the region, zoom 10 tile numbers; see build-terrain.ts. */
const EDGE_GRID = { minX: 696, maxX: 776, minY: 342, maxY: 406 } as const;

/** Pixels to the right of travel, so the way out and the way back on one road stay apart. */
const LANE_OFFSET = 2;

type Corner = [number, number];

/** West, south, east, north of a rectangle of zoom 10 tile edges. */
function tileBounds(minX: number, minY: number, maxX: number, maxY: number): [number, number, number, number] {
  const n = 2 ** TERRAIN_TILES.maxZoom;
  const lng = (x: number) => (x / n) * 360 - 180;
  const lat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [lng(minX), lat(maxY), lng(maxX), lat(minY)];
}

/** West, south, east, north of the tiles of the closest zoom. */
export function terrainBounds(): [number, number, number, number] {
  const { grid } = TERRAIN_TILES;
  return tileBounds(grid.minX, grid.minY, grid.maxX + 1, grid.maxY + 1);
}

type Corners = [Corner, Corner, Corner, Corner];

function corners([west, south, east, north]: readonly [number, number, number, number]): Corners {
  return [
    [west, north],
    [east, north],
    [east, south],
    [west, south],
  ];
}

function terrainSources(origin: string): Record<string, SourceSpecification> {
  const bounds = terrainBounds();
  return {
    [ELEVATION_SOURCE]: {
      type: "raster-dem",
      tiles: [`${origin}${TERRAIN_PATH}/{z}/{x}/{y}.webp`],
      tileSize: 256,
      encoding: "terrarium",
      minzoom: TERRAIN_TILES.minZoom,
      maxzoom: TERRAIN_TILES.maxZoom,
      bounds,
    },
    [WATER_SOURCE]: { type: "image", url: `${origin}${TERRAIN_PATH}/water-flat.webp`, coordinates: corners(bounds) },
    [EDGE_SOURCE]: {
      type: "image",
      url: `${origin}${TERRAIN_PATH}/edge.webp`,
      coordinates: corners(tileBounds(EDGE_GRID.minX, EDGE_GRID.minY, EDGE_GRID.maxX, EDGE_GRID.maxY)),
    },
  };
}

function groundLayers(): LayerSpecification[] {
  return [
    { id: "ground", type: "background", paint: { "background-color": MAP_COLORS.ground } },
    {
      id: "tint",
      type: "color-relief",
      source: ELEVATION_SOURCE,
      paint: {
        "color-relief-color": ["interpolate", ["linear"], ["elevation"], ...RELIEF_TINTS.flatMap(([metres, color]) => [metres, color])] as never,
      },
    },
    { id: "water", type: "raster", source: WATER_SOURCE, paint: { "raster-fade-duration": 0 } },
    {
      id: HILLSHADE_LAYER,
      type: "hillshade",
      source: ELEVATION_SOURCE,
      paint: {
        "hillshade-method": "standard",
        "hillshade-illumination-anchor": "map",
        "hillshade-illumination-direction": 170,
        "hillshade-exaggeration": 0.62,
        "hillshade-shadow-color": "#050807",
        "hillshade-highlight-color": "#e6dcc8",
        "hillshade-accent-color": "#0a0f0d",
      },
    },
    // The land fades into the page instead of ending in a straight cut.
    { id: "edge", type: "raster", source: EDGE_SOURCE, paint: { "raster-fade-duration": 0 } },
  ];
}

function roadLayers(): LayerSpecification[] {
  const active = ["get", "active"] as never;
  const byDay = ["match", ["get", "slot"], ...DAY_STYLES.flatMap((style, slot) => [slot, style.color]), DAY_STYLES[0].color] as never;
  const days = DAY_STYLES.map(
    (style, slot): LayerSpecification => ({
      id: `plan-day-${slot}`,
      type: "line",
      source: PLAN_SOURCE,
      filter: ["all", active, ["==", ["get", "slot"], slot]],
      layout: { "line-join": "round", "line-cap": style.dash === null ? "round" : "butt" },
      paint: {
        "line-color": style.color,
        "line-width": ROUTE_LOOK.width,
        "line-offset": LANE_OFFSET,
        ...(style.dash === null ? {} : { "line-dasharray": [...style.dash] }),
      },
    }),
  );
  // Driven in the dark: a hollow line, so it is told apart without colour.
  const { night } = ROUTE_LOOK;
  const dark: LayerSpecification[] = [
    {
      id: "plan-dark-edge",
      type: "line",
      source: PLAN_SOURCE,
      filter: ["all", active, ["get", "dark"]],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": night.color, "line-width": night.width, "line-offset": LANE_OFFSET },
    },
    {
      id: "plan-dark-inside",
      type: "line",
      source: PLAN_SOURCE,
      filter: ["all", active, ["get", "dark"]],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": night.inside, "line-width": night.width - 2 * night.edge, "line-offset": LANE_OFFSET },
    },
  ];

  return [
    {
      id: "network",
      type: "line",
      source: NETWORK_SOURCE,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": MAP_COLORS.network, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.9, 11, 1.8], "line-opacity": 0.75 },
    },
    {
      id: "plan-other-days",
      type: "line",
      source: PLAN_SOURCE,
      filter: ["!", active],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": MAP_COLORS.muted, "line-width": 2, "line-offset": LANE_OFFSET },
    },
    {
      id: "plan-casing",
      type: "line",
      source: PLAN_SOURCE,
      filter: active,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": ROUTE_LOOK.casing, "line-width": ROUTE_LOOK.casingWidth, "line-offset": LANE_OFFSET, "line-opacity": ROUTE_LOOK.casingOpacity },
    },
    {
      id: "plan-gap",
      type: "line",
      source: PLAN_SOURCE,
      filter: active,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": byDay, "line-width": ROUTE_LOOK.width, "line-offset": LANE_OFFSET, "line-opacity": ROUTE_LOOK.gap },
    },
    ...days,
    ...dark,
  ];
}

/** `origin` = address of the page: MapLibre reads tiles in a worker, which has no page to be relative to. */
export function buildStyle({ network, plan }: RoadLayers, origin: string): StyleSpecification {
  return {
    version: 8,
    sources: {
      ...terrainSources(origin),
      [NETWORK_SOURCE]: { type: "geojson", data: network },
      [PLAN_SOURCE]: { type: "geojson", data: plan },
    },
    layers: [...groundLayers(), ...roadLayers()],
  };
}

export type ReliefLight = { direction: number; exaggeration: number; highlight: string; shadow: string };

/** Light of the flat relief for a sun position. After sunset the relief stays readable in a cold, weaker light. */
export function reliefLight(azimuthDeg: number, altitudeDeg: number): ReliefLight {
  const day = Math.min(1, Math.max(0, (altitudeDeg + 4) / 10));
  const warm = Math.min(1, Math.max(0, 1 - Math.abs(altitudeDeg - 2) / 12));
  const mix = (a: number, b: number, t: number) => Math.round(a + (b - a) * t);
  const rgb = (a: readonly number[], b: readonly number[], t: number) => `rgb(${a.map((value, i) => mix(value, b[i], t)).join(",")})`;
  const light: readonly number[] = [mix(225, 246, warm), mix(224, 190, warm), mix(212, 140, warm)];
  return {
    direction: Math.round(azimuthDeg * 10) / 10,
    exaggeration: 0.34 + 0.34 * day,
    highlight: rgb([96, 116, 150], light, day),
    shadow: rgb([4, 7, 14], [5, 8, 7], day),
  };
}
