import { cx } from "@/components/ui/cx";
import { dayStyle, MAP_COLORS, ROUTE_LOOK } from "./palette";
import type { PlaceKind } from "./places";

type PlaceGlyphProps = {
  kind: PlaceKind;
  /** Visiting order on the plan, drawn inside the mark. */
  order?: number | null;
  /** Day on the plan; colours the mark. */
  day?: number | null;
  selected?: boolean;
  className?: string;
};

/**
 * One mark for the map, the legend and the lists. Kind is told by shape: circle = place, house =
 * overnight base, crossed dashed circle = display only. Selection adds an outer ring. Decorative:
 * always paired with a name.
 */
export function PlaceGlyph({ kind, order = null, day = null, selected = false, className }: PlaceGlyphProps) {
  const fill = day === null ? undefined : { fill: dayStyle(day).color };
  return (
    <svg viewBox="0 0 28 28" aria-hidden="true" className={cx("shrink-0", className ?? "size-7")}>
      {selected ? <circle cx="14" cy="14" r="13" className="fill-ground stroke-ink" strokeWidth="1.75" /> : null}
      {kind === "attraction" ? (
        <circle
          cx="14"
          cy="14"
          r={order === null ? 6.5 : 9.5}
          className="fill-ink stroke-ground"
          strokeWidth="2"
          style={fill}
        />
      ) : null}
      {kind === "base" ? (
        <>
          <path
            d="M14 5.5 22 12v10H6V12l8-6.5Z"
            className="fill-mute stroke-ground"
            strokeWidth="2"
            strokeLinejoin="round"
            style={fill}
          />
          <path d="M14 21.5v-5" className="stroke-ground" strokeWidth="4" />
        </>
      ) : null}
      {kind === "display" ? (
        <>
          <circle
            cx="14"
            cy="14"
            r="6.5"
            className="fill-ground stroke-mute"
            strokeWidth="1.75"
            strokeDasharray="2.6 2"
          />
          <path d="m9.5 18.5 9-9" className="stroke-mute" strokeWidth="1.75" />
        </>
      ) : null}
      {order !== null && kind === "attraction" ? (
        <text
          x="14"
          y="14"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="11"
          fontWeight="600"
          className="font-sans"
          style={{ fill: day === null ? MAP_COLORS.ground : MAP_COLORS.onAccent }}
        >
          {order}
        </text>
      ) : null}
    </svg>
  );
}

/** Line sample for the legend, same colour and dash as on the map. */
export function RoadSample({ day }: { day: number | null }) {
  const style = day === null ? null : dayStyle(day);
  return (
    <svg viewBox="0 0 28 6" aria-hidden="true" className="h-1.5 w-7 shrink-0">
      <line
        x1="1"
        y1="3"
        x2="27"
        y2="3"
        strokeWidth={style === null ? 1.5 : 3.5}
        stroke={style === null ? MAP_COLORS.network : style.color}
        strokeDasharray={style?.dash?.map((part) => part * 3.5).join(" ")}
      />
    </svg>
  );
}

/** Legend sample of a road driven in the dark: a hollow line. */
export function DarkSample() {
  const { width, edge } = ROUTE_LOOK.night;
  return (
    <svg viewBox="0 0 28 8" aria-hidden="true" className="h-2 w-7 shrink-0 text-ink">
      <rect x={edge / 2} y={4 - width / 2 + edge / 2} width={28 - edge} height={width - edge} rx={width / 2} fill={ROUTE_LOOK.night.inside} stroke="currentColor" strokeWidth={edge} />
    </svg>
  );
}
