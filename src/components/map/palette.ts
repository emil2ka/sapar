/**
 * Map colours. MapLibre cannot read CSS variables, so `ground` repeats the token of globals.css (tests/unit/map-style.test.ts
 * compares them).
 */
export const MAP_COLORS = {
  ground: "#101715",
  /** Quiet road network: 3:1 against the plain of the relief. */
  network: "#857f80",
  /** The same on the lit ground of the 3D view. */
  networkRelief: "#a69f99",
  /** Plan roads of a day that is not in focus. */
  muted: "#8a7d80",
  /** Numbers on a mark in the colour of a day. */
  onDay: "#191019",
} as const;

export type DayStyle = {
  color: string;
  /** Dash pattern in line widths; null = solid. A second cue next to the colour. */
  dash: readonly [number, number] | null;
};

/** Elevation → colour of the flat map, metres: graphite plain, dark forest belt, grey rock, snow. */
export const RELIEF_TINTS: readonly (readonly [number, string])[] = [
  [300, "#1d211d"],
  [700, "#232722"],
  [1200, "#272d27"],
  [1800, "#222f28"],
  [2500, "#2c3a32"],
  [3000, "#48524c"],
  [3500, "#6f7873"],
  [4000, "#aab3b1"],
  [4900, "#d8dedf"],
];

/**
 * "Свет дня": cream, peach, ember. They differ in lightness (L* 95, 80, 67), so they stay apart without colour vision; the
 * dash covers the rest. Lavender is kept for the night.
 */
export const DAY_STYLES: readonly DayStyle[] = [
  { color: "#fff0d9", dash: null },
  { color: "#ffb873", dash: [4, 1.5] },
  { color: "#f5834e", dash: [1.5, 1.5] },
];

/**
 * How the route is drawn, for the flat map, the 3D view, the legend and the time bar. The colours of the days are above; this is
 * everything else about the line, in CSS pixels.
 */
export const ROUTE_LOOK = {
  width: 4.5,
  /** A soft edge that keeps the line readable on snow and sand. */
  casing: "#191019",
  casingWidth: 7.5,
  casingOpacity: 0.6,
  /** Share of the colour left between the dashes of a day, so that a dashed line stays one line. */
  gap: 0.4,
  /** Driven with the sun down, whatever the day: a hollow line, two lavender edges around a plum middle. Also the colour of the words about it. */
  night: { color: "#c3bcf2", width: 6, edge: 1.4, inside: "#191019", insideOpacity: 0.9 },
} as const;

/** Index into DAY_STYLES; days beyond the list reuse it from the start. */
export function daySlot(day: number): number {
  return Math.max(0, day - 1) % DAY_STYLES.length;
}

export function dayStyle(day: number): DayStyle {
  return DAY_STYLES[daySlot(day)];
}
