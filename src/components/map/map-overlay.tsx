"use client";

import { mapMessages } from "@/i18n/map";
import { useMessages } from "@/i18n/use-locale";
import type { PlaceKind } from "./places";
import { PlaceGlyph, RoadSample } from "./place-glyph";

const CONTROL_ICONS = {
  zoomIn: "M12 6v12M6 12h12",
  zoomOut: "M6 12h12",
  fit: "M5 9V5h4m6 0h4v4m0 6v4h-4m-6 0H5v-4",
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
      className="grid size-11 place-items-center bg-surface text-ink -outline-offset-2 hover:bg-raised disabled:text-mute"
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

type MapControlsProps = { disabled: boolean; fitLabel: string; onZoom: (step: number) => void; onFit: () => void };

export function MapControls({ disabled, fitLabel, onZoom, onFit }: MapControlsProps) {
  const t = useMessages(mapMessages);
  return (
    <div className="absolute top-2 right-2 flex flex-col divide-y divide-line overflow-hidden rounded-control border border-line">
      <ControlButton icon="zoomIn" label={t.zoomIn} disabled={disabled} onClick={() => onZoom(1)} />
      <ControlButton icon="zoomOut" label={t.zoomOut} disabled={disabled} onClick={() => onZoom(-1)} />
      <ControlButton icon="fit" label={fitLabel} disabled={disabled} onClick={onFit} />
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
    </p>
  );
}

type MapLegendProps = { kinds: readonly PlaceKind[]; days: readonly number[] };

export function MapLegend({ kinds, days }: MapLegendProps) {
  const t = useMessages(mapMessages);
  return (
    <ul aria-label={t.legend} className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-mute">
      {days.map((day) => (
        <li key={`day-${day}`} className="flex items-center gap-2">
          <RoadSample day={day} />
          {t.day(day)}
        </li>
      ))}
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
