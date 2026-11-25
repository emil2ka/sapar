"use client";

import { cx } from "@/components/ui/cx";
import { mapMessages } from "@/i18n/map";
import { useMessages } from "@/i18n/use-locale";
import { PlaceGlyph } from "./place-glyph";
import type { LabelSide, PlaceMarker as Marker } from "./places";

type PlaceMarkerProps = {
  marker: Marker;
  /** Day to colour the mark with; null = not on the plan. */
  day: number | null;
  selected: boolean;
  /** Side of the visible name; undefined = it does not fit. */
  labelSide: LabelSide | undefined;
  onSelect: ((id: string) => void) | undefined;
  onFocus: () => void;
};

/** Content of one marker on the map. The name is always announced, even when it does not fit. */
export function PlaceMarker({ marker, day, selected, labelSide, onSelect, onFocus }: PlaceMarkerProps) {
  const t = useMessages(mapMessages);
  const facts = [
    marker.name,
    t[marker.kind],
    marker.order === null ? null : t.stopOrder(marker.order),
    ...marker.days.map((planDay) => t.day(planDay)),
    marker.overnight && marker.kind !== "base" ? t.overnight : null,
    marker.isStart && marker.isEnd ? t.startAndEnd : null,
    marker.isStart && !marker.isEnd ? t.start : null,
    marker.isEnd && !marker.isStart ? t.end : null,
  ].filter((fact) => fact !== null);
  const description = facts.join(", ");

  const content = (
    <>
      <PlaceGlyph
        kind={marker.kind}
        order={marker.order}
        day={day}
        selected={selected}
        className={cx("size-7", marker.dimmed && !selected && "opacity-60")}
      />
      {labelSide === undefined ? null : (
        <span
          aria-hidden="true"
          lang="ru"
          className={cx(
            "pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-sm bg-ground/85 px-1 text-xs leading-[18px] whitespace-nowrap",
            labelSide === "right" ? "left-full" : "right-full",
            selected ? "font-medium text-ink" : marker.dimmed ? "text-mute" : "text-ink",
          )}
        >
          {marker.label}
        </span>
      )}
    </>
  );

  const frame = "relative block size-7 font-sans";
  if (onSelect === undefined) {
    return (
      <div role="img" aria-label={description} className={frame}>
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      aria-label={description}
      aria-pressed={selected}
      title={marker.name}
      onClick={() => onSelect(marker.id)}
      onFocus={onFocus}
      className={cx(frame, "cursor-pointer rounded-full")}
    >
      {content}
    </button>
  );
}
