/**
 * Local MapLibre style. Pure. Nothing is loaded from the network: no tiles, glyphs or sprites, so
 * the map opens in airplane mode. Place names are HTML markers, not symbol layers.
 *
 * Layers come in groups, bottom to top: ground, roads. Relief (E9) is one more group between them
 * plus a `raster-dem` entry in `sources` and the `terrain` key; the road layers stay as they are.
 */
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { DAY_STYLES, MAP_COLORS } from "./palette";
import type { RoadLayers } from "./roads";

export const NETWORK_SOURCE = "network";
export const PLAN_SOURCE = "plan";

/** Pixels to the right of travel, so the way out and the way back on one road stay apart. */
const LANE_OFFSET = 2;

function groundLayers(): LayerSpecification[] {
  return [{ id: "ground", type: "background", paint: { "background-color": MAP_COLORS.ground } }];
}

function roadLayers(): LayerSpecification[] {
  const days = DAY_STYLES.map(
    (style, slot): LayerSpecification => ({
      id: `plan-day-${slot}`,
      type: "line",
      source: PLAN_SOURCE,
      filter: ["all", ["get", "active"], ["==", ["get", "slot"], slot]],
      layout: { "line-join": "round", "line-cap": style.dash === null ? "round" : "butt" },
      paint: {
        "line-color": style.color,
        "line-width": 3.5,
        "line-offset": LANE_OFFSET,
        ...(style.dash === null ? {} : { "line-dasharray": [...style.dash] }),
      },
    }),
  );

  return [
    {
      id: "network",
      type: "line",
      source: NETWORK_SOURCE,
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": MAP_COLORS.network, "line-width": 1.5 },
    },
    {
      id: "plan-other-days",
      type: "line",
      source: PLAN_SOURCE,
      filter: ["!", ["get", "active"]],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": MAP_COLORS.muted, "line-width": 2, "line-offset": LANE_OFFSET },
    },
    {
      id: "plan-casing",
      type: "line",
      source: PLAN_SOURCE,
      filter: ["get", "active"],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": MAP_COLORS.ground, "line-width": 7, "line-offset": LANE_OFFSET },
    },
    ...days,
  ];
}

export function buildStyle({ network, plan }: RoadLayers): StyleSpecification {
  return {
    version: 8,
    sources: {
      [NETWORK_SOURCE]: { type: "geojson", data: network },
      [PLAN_SOURCE]: { type: "geojson", data: plan },
    },
    layers: [...groundLayers(), ...roadLayers()],
  };
}
