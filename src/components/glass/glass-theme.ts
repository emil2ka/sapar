/**
 * How each kind of glass looks in each light. The numbers were tuned by eye against the approved
 * mockups ("Свет дня: стекло"); colours of solid buttons come from CSS variables, see globals.css.
 */
import type { ScenePhase } from "@/components/scene/phase";
import type { GlassShape } from "./liquid-engine";

/**
 * `pane`, `sheet` and `bar` lie over the scene, the rest lie over a pane. `sheet` is the dense material
 * for content (forms, lists, long text): glass only at the rim, nearly solid inside, as Apple keeps
 * content readable. `pane` is clear glass for short things over the scene.
 */
export type GlassKind = "pane" | "sheet" | "bar" | "solid" | "accent" | "ghost" | "lens";
export const CONTROL_KINDS: ReadonlySet<GlassKind> = new Set(["solid", "accent", "ghost", "lens"]);

type Rgba = readonly [number, number, number, number];
type Theme = { mul: Rgba; pane: Rgba; paneLook: Rgba; bar: Rgba; ghost: Rgba; sheet: Rgba; shadow: number; light: boolean };

export function rgb(hex: string, alpha = 1): Rgba {
  const h = hex.trim().replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h.slice(0, 6);
  const n = Number.parseInt(full, 16);
  if (Number.isNaN(n)) return [1, 1, 1, alpha];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, alpha];
}

const EVENING: Theme = {
  mul: [0.84, 0.87, 1.17, 0.1],
  pane: rgb("#0b2a5c", 0.3),
  paneLook: [1.5, 0.74, 0.3, 1],
  bar: rgb("#0b2a5c", 0.24),
  ghost: rgb("#ffffff", 0.1),
  sheet: rgb("#0c1a2e", 0.88),
  shadow: 0.26,
  light: false,
};
const DAY: Theme = {
  mul: [0.9, 0.97, 1.16, 0.1],
  pane: rgb("#f4faff", 0.5),
  paneLook: [1.05, 1.03, 0.4, 0.45],
  bar: rgb("#f4faff", 0.44),
  ghost: rgb("#ffffff", 0.4),
  sheet: rgb("#f6f9fc", 0.9),
  shadow: 0.14,
  light: true,
};
const NIGHT: Theme = {
  mul: [0.96, 1, 1.06, 0.13],
  pane: rgb("#0b2060", 0.3),
  paneLook: [1.5, 0.82, 0.35, 1],
  bar: rgb("#0b2060", 0.28),
  ghost: rgb("#dce6ff", 0.1),
  sheet: rgb("#0b1a3e", 0.88),
  shadow: 0.32,
  light: false,
};
/** The region from the north: warmer ground, so less blue in the glass. */
const REGION_EVENING: Theme = { ...EVENING, mul: [0.92, 0.94, 1.06, 0.09], pane: rgb("#0b2a5c", 0.26), paneLook: [1.55, 0.72, 0.3, 1] };

export function themeFor(phase: ScenePhase, region: boolean): Theme {
  if (phase === "day" || phase === "dawn") return DAY;
  if (phase === "night") return NIGHT;
  return region ? REGION_EVENING : EVENING;
}

/** Shape of one element. `tint` is the CSS colour of solid kinds. */
export function shapeOf(kind: GlassKind, box: GlassShape["box"], radius: number, theme: Theme, tint: Rgba): GlassShape {
  const r = Math.min(radius, box[2] / 2, box[3] / 2);
  const plain: Rgba = [1, 1, 1, 0.1];
  switch (kind) {
    case "pane": {
      const bezel = Math.min(28, box[3] * 0.27);
      return { box, par: [r, bezel, bezel * 3.15, 1.45], tint: theme.pane, look: theme.paneLook, more: [theme.shadow, 10, 30, 0.62], mul: theme.mul };
    }
    case "sheet":
      return {
        box,
        par: [r, 16, 40, 2.6],
        tint: theme.sheet,
        look: [1.15, theme.light ? 1.02 : 0.9, 0.55, 0.35],
        more: [theme.shadow, 10, 30, 0.8],
        mul: [1, 1, 1, 0.05],
      };
    case "bar": {
      const [a, b, c, d] = theme.mul;
      return {
        box,
        par: [r, 24, 62, 1.1],
        tint: theme.bar,
        look: [1.65, theme.paneLook[1] + 0.04, 0.3, 0.9],
        more: [theme.shadow, 8, 24, 0.5],
        mul: [(a + 1) / 2, (b + 1) / 2, (c + 1) / 2, d],
      };
    }
    case "solid":
    case "accent":
      return {
        box,
        par: [r, 8, 9, 0.4],
        tint: [tint[0], tint[1], tint[2], kind === "accent" ? 0.9 : 0.95],
        look: [1.2, 1, 0.82, 0.12],
        more: [theme.shadow * (kind === "accent" ? 0.28 : 0.5), 4, 12, 0],
        mul: plain,
      };
    case "ghost":
      return { box, par: [r, 14, 26, 0.6], tint: theme.ghost, look: [1.25, theme.light ? 1.03 : 1.08, 0.5, 0.55], more: [theme.shadow * 0.3, 3, 10, 0], mul: plain };
    case "lens":
      return { box, par: [r, 9, 13, 0.4], tint: [tint[0], tint[1], tint[2], 0.95], look: [1.2, 1, 0.7, 0.2], more: [theme.shadow * 0.5, 4, 12, 0], mul: plain };
  }
}
