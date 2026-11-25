import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DAY_STYLES, daySlot, dayStyle, MAP_COLORS } from "@/components/map/palette";
import { EMPTY_NETWORK, EMPTY_PLAN_ROADS } from "@/components/map/roads";
import { buildStyle } from "@/components/map/style";

const style = buildStyle({ network: EMPTY_NETWORK, plan: EMPTY_PLAN_ROADS });

describe("buildStyle", () => {
  it("needs nothing from the network", () => {
    expect(JSON.stringify(style)).not.toMatch(/https?:/);
    expect(style.glyphs).toBeUndefined();
    expect(style.sprite).toBeUndefined();
    expect(Object.values(style.sources).map((source) => source.type)).toEqual(["geojson", "geojson"]);
    // Symbol layers need glyphs or sprites; names are HTML.
    expect(style.layers.some((layer) => layer.type === "symbol")).toBe(false);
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

describe("palette", () => {
  it("repeats the design tokens", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../../src/app/globals.css"), "utf8");
    const token = (name: string) => css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, "i"))?.[1];
    expect(MAP_COLORS.ground).toBe(token("ground"));
    expect(MAP_COLORS.accent).toBe(token("accent"));
    expect(MAP_COLORS.onAccent).toBe(token("on-accent"));
  });

  it("tells days apart without colour", () => {
    expect(new Set(DAY_STYLES.map((day) => JSON.stringify(day.dash))).size).toBe(DAY_STYLES.length);
  });

  it("maps any day to a style", () => {
    expect([1, 2, 3, 4].map(daySlot)).toEqual([0, 1, 2, 0]);
    expect(dayStyle(0)).toBe(DAY_STYLES[0]);
  });
});
