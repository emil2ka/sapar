"use client";

import { memo, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { MapHandle } from "./engine";
import { PlaceMarker } from "./place-marker";
import { placeLabels, type LabelSide, type PlaceMarker as Marker } from "./places";

type PlaceMarkersProps = {
  handle: MapHandle;
  markers: readonly Marker[];
  selectedId: string | null;
  /** Day in focus; null = all days. */
  day: number | null;
  onSelect: ((id: string) => void) | undefined;
};

const NO_LABELS: ReadonlyMap<string, LabelSide> = new Map();

/**
 * Marks of the places. A component of its own, because the names that fit change several times a second while the camera moves, and
 * nothing else on the page depends on them.
 */
export const PlaceMarkers = memo(function PlaceMarkers({ handle, markers, selectedId, day, onSelect }: PlaceMarkersProps) {
  const [labels, setLabels] = useState(NO_LABELS);
  useEffect(
    () =>
      handle.watchView(({ size, project }) => {
        // Not under the buttons on the right and the attribution at the bottom.
        const free = { width: size.width - 56, height: size.height - 30 };
        const next = placeLabels(markers, selectedId, free, project);
        setLabels((before) => (sameLabels(before, next) ? before : next));
      }),
    [handle, markers, selectedId],
  );

  return markers.map((marker) => {
    const host = handle.hosts.get(marker.id);
    if (host === undefined) return null;
    return createPortal(
      <PlaceMarker
        marker={marker}
        day={markerDay(marker.days, day)}
        selected={marker.id === selectedId}
        labelSide={labels.get(marker.id)}
        onSelect={onSelect}
        onFocus={() => handle.reveal(marker.coordinates)}
      />,
      host,
      marker.id,
    );
  });
});

function sameLabels(a: ReadonlyMap<string, LabelSide>, b: ReadonlyMap<string, LabelSide>): boolean {
  if (a.size !== b.size) return false;
  for (const [id, side] of a) if (b.get(id) !== side) return false;
  return true;
}

/** A place can be on several days: the one in focus wins, otherwise the first. */
function markerDay(days: readonly number[], focus: number | null): number | null {
  if (focus !== null) return days.includes(focus) ? focus : null;
  return days[0] ?? null;
}
