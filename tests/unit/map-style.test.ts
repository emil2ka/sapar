import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DAY_STYLES, daySlot, dayStyle, MAP_COLORS, ROUTE_LOOK } from "@/components/map/palette";
import { EMPTY_NETWORK, EMPTY_PLAN_ROADS } from "@/components/map/roads";
import { buildStyle, reliefLight, terrainBounds, TERRAIN_TILES } from "@/components/map/style";

const style = buildStyle({ network: EMPTY_NETWORK, plan: EMPTY_PLAN_ROADS }, "");
const terrain = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../public/packs/almaty/terrain/terrain.json"), "utf8"));

describe("buildStyle", () => {
  it("needs nothing from the network", () => {
    expect(JSON.stringify(style)).not.toMatch(/https?:/);
    expect(style.glyphs).toBeUndefined();
    expect(style.sprite).toBeUndefined();
    expect(Object.values(style.sources).map((source) => source.type)).toEqual(["raster-dem", "image", "image", "geojson", "geojson"]);
    // Symbol layers need glyphs or sprites; names are HTML.
    expect(style.layers.some((layer) => layer.type === "symbol")).toBe(false);
  });

  it("describes the elevation tiles that are in the pack", () => {
    expect(TERRAIN_TILES).toEqual({ minZoom: terrain.minZoom, maxZoom: terrain.maxZoom, grid: terrain.grid });
    const [west, south, east, north] = terrainBounds();
    const [w, s, e, n] = terrain.bounds;
    expect(west <= w && south <= s && east >= e && north >= n).toBe(true);
  });

  it("marks roads driven in the dark by pattern, above every day", () => {
    const ids = style.layers.map((layer) => layer.id);
    const dark = ids.filter((id) => id.startsWith("plan-dark-"));
    expect(dark).toEqual(["plan-dark-edge", "plan-dark-inside"]);
    expect(Math.min(...dark.map((id) => ids.indexOf(id)))).toBeGreaterThan(ids.indexOf("plan-day-2"));
    const width = (id: string) => {
      const layer = style.layers.find((item) => item.id === id);
      return layer?.type === "line" ? Number(layer.paint?.["line-width"]) : 0;
    };
    expect(width("plan-dark-inside")).toBeLessThan(width("plan-dark-edge"));
  });

  it("has unique layers over existing sources, ground first and the plan above the network", () => {
    const ids = style.layers.map((layer) => layer.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(style.layers[0].type).toBe("background");
    for (const layer of style.layers) {
      if (layer.type !== "background") expect(style.sources).toHaveProperty(layer.source);
    }
    const network = ids.indexOf("network");
    expect(ids.filter((id) => id.startsWith("plan-")).every((id) => ids.indexOf(id) > network)).toBe(true);
  });

  it("draws one line layer per day style with its own colour and dash", () => {
    const days = style.layers.filter((layer) => layer.id.startsWith("plan-day-"));
    expect(days).toHaveLength(DAY_STYLES.length);
    const looks = days.map((layer) =>
      layer.type === "line" ? JSON.stringify([layer.paint?.["line-color"], layer.paint?.["line-dasharray"]]) : "",
    );
    expect(new Set(looks).size).toBe(DAY_STYLES.length);
  });
});

describe("reliefLight", () => {
  it("follows the sun and gets weaker after sunset", () => {
    const noon = reliefLight(180, 24);
    const night = reliefLight(250, -12);
    expect(noon.direction).toBe(180);
    expect(night.exaggeration).toBeLessThan(noon.exaggeration);
    expect(night.highlight).not.toBe(noon.highlight);
  });
});

describe("palette", () => {
  it("repeats the design tokens", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../../src/app/globals.css"), "utf8");
    const token = (name: string) => css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, "i"))?.[1];
    expect(MAP_COLORS.ground).toBe(token("ground"));
  });

  // Relative luminance and contrast of WCAG 2.
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
  };

  it("tells days apart without colour", () => {
    expect(new Set(DAY_STYLES.map((day) => JSON.stringify(day.dash))).size).toBe(DAY_STYLES.length);
    const light = DAY_STYLES.map((day) => luminance(day.color));
    expect(light[0] / light[1]).toBeGreaterThan(1.4);
    expect(light[1] / light[2]).toBeGreaterThan(1.4);
  });

  it("is readable: lines on the map, numbers on marks, words about the night", () => {
    for (const { color } of DAY_STYLES) {
      expect(contrast(color, MAP_COLORS.ground)).toBeGreaterThan(4.5);
      expect(contrast(color, MAP_COLORS.onDay)).toBeGreaterThan(4.5);
      expect(contrast(color, ROUTE_LOOK.casing)).toBeGreaterThan(4.5);
    }
    expect(contrast(ROUTE_LOOK.night.color, "#192420")).toBeGreaterThan(4.5);
    expect(contrast(MAP_COLORS.network, MAP_COLORS.ground)).toBeGreaterThan(3);
  });

  it("maps any day to a style", () => {
    expect([1, 2, 3, 4].map(daySlot)).toEqual([0, 1, 2, 0]);
    expect(dayStyle(0)).toBe(DAY_STYLES[0]);
  });
});
