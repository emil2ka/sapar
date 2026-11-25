/**
 * Map colours. MapLibre cannot read CSS variables, so `ground`, `accent` and `onAccent` repeat the
 * tokens of globals.css (tests/unit/map-style.test.ts compares them).
 */
export const MAP_COLORS = {
  ground: "#101715",
  accent: "#10b981",
  onAccent: "#05231a",
  /** Quiet road network: 2:1 against the ground. */
  network: "#3d5048",
  /** Plan roads of a day that is not in focus. */
  muted: "#6b8278",
} as const;

export type DayStyle = {
  color: string;
  /** Dash pattern in line widths; null = solid. A second cue next to the colour. */
  dash: readonly [number, number] | null;
};

/** Distinct in lightness and hue for common colour vision deficiencies; the dash covers the rest. */
export const DAY_STYLES: readonly DayStyle[] = [
  { color: MAP_COLORS.accent, dash: null },
  { color: "#a9c1ea", dash: [4, 1.5] },
  { color: "#d6a45f", dash: [1.5, 1.5] },
];

/** Index into DAY_STYLES; days beyond the list reuse it from the start. */
export function daySlot(day: number): number {
  return Math.max(0, day - 1) % DAY_STYLES.length;
}

export function dayStyle(day: number): DayStyle {
  return DAY_STYLES[daySlot(day)];
}
