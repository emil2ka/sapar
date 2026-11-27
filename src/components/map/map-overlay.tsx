"use client";

import { cx } from "@/components/ui/cx";
import { mapMessages } from "@/i18n/map";
import { useMessages } from "@/i18n/use-locale";
import type { PlaceKind } from "./places";
import { DarkSample, PlaceGlyph, RoadSample } from "./place-glyph";

const CONTROL_ICONS = {
  zoomIn: "M12 6v12M6 12h12",
  zoomOut: "M6 12h12",
  // A road between two points in a frame: "show the whole route", not to be confused with full screen.
  fit: "M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3M8.5 15.5c2-1 1-5 3.5-6s2.5 1 3.5 0",
  expand: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  collapse: "M9 4v5H4M15 4v5h5M15 20v-5h5M9 20v-5H4",
  north: "M12 4l4 15-4-3-4 3 4-15Z",
  tiltMore: "M4 17l4-8h8l4 8H4ZM12 4v2",
  tiltLess: "M6 6h12v12H6V6Z",
} as const;

function ControlButton({
  icon,
  label,
  disabled,
  onClick,
}: {
  icon: keyof typeof CONTROL_ICONS;
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="press grid size-11 place-items-center bg-surface text-ink -outline-offset-2 active:bg-raised disabled:text-mute [@media(hover:hover)]:hover:bg-raised"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      >
        <path d={CONTROL_ICONS[icon]} />
      </svg>
    </button>
  );
}

type MapControlsProps = {
  disabled: boolean;
  fitLabel: string;
  expanded: boolean;
  onExpand: () => void;
  onZoom: (step: number) => void;
  onFit: () => void;
  /** Only in 3D. */
  onNorth?: () => void;
  onTilt?: (degrees: number) => void;
};

export function MapControls({ disabled, fitLabel, expanded, onExpand, onZoom, onFit, onNorth, onTilt }: MapControlsProps) {
  const t = useMessages(mapMessages);
  return (
    <div className="absolute top-2 right-2 flex flex-col divide-y divide-line overflow-hidden rounded-control border border-line">
      <ControlButton icon={expanded ? "collapse" : "expand"} label={expanded ? t.collapse : t.expand} disabled={false} onClick={onExpand} />
      <ControlButton icon="zoomIn" label={t.zoomIn} disabled={disabled} onClick={() => onZoom(1)} />
      <ControlButton icon="zoomOut" label={t.zoomOut} disabled={disabled} onClick={() => onZoom(-1)} />
      <ControlButton icon="fit" label={fitLabel} disabled={disabled} onClick={onFit} />
      {onNorth === undefined ? null : <ControlButton icon="north" label={t.north} disabled={disabled} onClick={onNorth} />}
      {onTilt === undefined ? null : (
        <>
          <ControlButton icon="tiltMore" label={t.tiltMore} disabled={disabled} onClick={() => onTilt(14)} />
          <ControlButton icon="tiltLess" label={t.tiltLess} disabled={disabled} onClick={() => onTilt(-14)} />
        </>
      )}
    </div>
  );
}

export type MapMode = "flat" | "relief";

export function ModeSwitch({ mode, onChange }: { mode: MapMode; onChange: (mode: MapMode) => void }) {
  const t = useMessages(mapMessages);
  const options: readonly { value: MapMode; label: string }[] = [
    { value: "flat", label: t.viewFlat },
    { value: "relief", label: t.viewRelief },
  ];
  return (
    <div role="group" aria-label={t.view} className="flex overflow-hidden rounded-control border border-line bg-surface">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={mode === option.value}
          onClick={() => onChange(option.value)}
          className={cx(
            "min-h-11 px-3 text-sm -outline-offset-2",
            mode === option.value ? "bg-raised font-medium text-ink" : "text-mute hover:text-ink",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function DemoBadge({ className }: { className: string }) {
  const t = useMessages(mapMessages);
  return (
    <p className={`rounded-full border border-warn bg-ground px-2.5 py-0.5 text-sm text-warn ${className}`}>{t.demoData}</p>
  );
}

export function MapAttribution({ className }: { className?: string }) {
  const t = useMessages(mapMessages);
  return (
    <p className={className}>
      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-2"
      >
        © OpenStreetMap contributors
      </a>
      . {t.routing}{" "}
      <a href="https://project-osrm.org/" target="_blank" rel="noreferrer" className="underline underline-offset-2">
        OSRM
      </a>
      . {t.elevation}{" "}
      <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer" className="underline underline-offset-2">
        Terrain Tiles
      </a>
      , SRTM, GMTED2010 (USGS)
    </p>
  );
}

type MapLegendProps = { kinds: readonly PlaceKind[]; days: readonly number[]; dark: boolean };

export function MapLegend({ kinds, days, dark }: MapLegendProps) {
  const t = useMessages(mapMessages);
  return (
    <ul aria-label={t.legend} className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-mute">
      {days.map((day) => (
        <li key={`day-${day}`} className="flex items-center gap-2">
          <RoadSample day={day} />
          {t.day(day)}
        </li>
      ))}
      {dark ? (
        <li className="flex items-center gap-2">
          <DarkSample />
          {t.darkPart}
        </li>
      ) : null}
      <li className="flex items-center gap-2">
        <RoadSample day={null} />
        {t.regionRoads}
      </li>
      {kinds.map((kind) => (
        <li key={kind} className="flex items-center gap-1">
          <PlaceGlyph kind={kind} className="size-6" />
          {t[kind]}
        </li>
      ))}
    </ul>
  );
}
