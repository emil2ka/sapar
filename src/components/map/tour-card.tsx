"use client";

import { useSyncExternalStore } from "react";
import type { POI } from "@/domain/types";
import { formatClock, formatDistance, formatDuration } from "@/i18n/format";
import { mapMessages } from "@/i18n/map";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { cx } from "@/components/ui/cx";
import type { Clock } from "./clock";
import { dayStyle } from "./palette";
import { shortName } from "./places";
import type { TourStep } from "./scene/flight";
import { darkSince, type Drive } from "./scene/schedule";
import type { TourInfo } from "./scene/scene";

const ICONS = {
  previous: "M17 6v12l-8-6 8-6ZM7 6v12",
  next: "M7 6v12l8-6-8-6ZM17 6v12",
  play: "M8 5.500v13l10.500-6.500L8 5.500Z",
  pause: "M9 6v12M15 6v12",
  stop: "M7 7l10 10M17 7L7 17",
} as const;

function RoundButton({ icon, label, onClick, primary = false }: { icon: keyof typeof ICONS; label: string; onClick: () => void; primary?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cx(
        "grid size-11 shrink-0 place-items-center rounded-control",
        primary ? "bg-accent text-on-accent hover:brightness-110" : "bg-raised text-ink hover:bg-line",
      )}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill={icon === "play" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round">
        <path d={ICONS[icon]} />
      </svg>
    </button>
  );
}

type TourCardProps = {
  info: TourInfo;
  steps: readonly TourStep[];
  pois: readonly POI[];
  clock: Clock;
  reducedMotion: boolean;
  onToggle: () => void;
  onSkip: (direction: 1 | -1) => void;
  onStop: () => void;
};

/** The place or the road of the fly-through, and its controls. */
export function TourCard({ info, steps, pois, clock, reducedMotion, onToggle, onSkip, onStop }: TourCardProps) {
  const t = useMessages(mapMessages);
  const locale = useLocale();
  const moment = useSyncExternalStore(clock.subscribe, clock.get, clock.get);
  const step = steps[info.index];
  if (step === undefined) return null;
  const name = (id: string) => shortName(pois.find((poi) => poi.id === id)?.name ?? id);
  const stops = steps.filter((item) => item.kind === "stop");
  const number = steps.slice(0, info.index + 1).filter((item) => item.kind === "stop").length;
  const day = `${t.day(step.day)}, ${formatClock(moment.minute)}`;

  return (
    <section
      aria-label={t.tourControls}
      className="absolute inset-x-2 bottom-8 z-10 flex flex-col gap-3 rounded-card border border-line bg-surface p-3 sm:right-auto sm:left-3 sm:w-96"
    >
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm text-mute tabular-nums">
          <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: dayStyle(step.day).color }} />
          {day}
        </p>
        {step.kind === "stop" ? (
          <>
            <p lang="ru" className="mt-1 text-lg leading-snug font-semibold text-balance">
              {name(step.poiId)}
            </p>
            <p className="text-sm text-mute tabular-nums">
              {[t.tourStep(number, stops.length), ...stayFacts(step, t)].join(" · ")}
            </p>
          </>
        ) : (
          <>
            <p lang="ru" className="mt-1 text-lg leading-snug font-semibold text-balance">
              {name(step.drive.from)} → {name(step.drive.to)}
            </p>
            <p className="text-sm text-mute tabular-nums">
              {formatDistance(step.drive.distanceM, locale)}, {formatDuration(step.drive.end - step.drive.start, locale)}
              {step.drive.dark.length > 0 ? <span className="text-warn"> · {darkWords(step.drive, t)}</span> : null}
            </p>
          </>
        )}
        {/* Announced once per place, not with every minute of the clock. */}
        <p role="status" className="sr-only">
          {step.kind === "stop" ? name(step.poiId) : `${t.tourOnRoad}: ${name(step.drive.from)}, ${name(step.drive.to)}`}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <RoundButton icon="previous" label={t.tourPrevious} onClick={() => onSkip(-1)} />
        {reducedMotion ? null : <RoundButton icon={info.playing ? "pause" : "play"} label={info.playing ? t.tourPause : t.tourPlay} onClick={onToggle} primary />}
        <RoundButton icon="next" label={t.tourNext} onClick={() => onSkip(1)} />
        <div className="ml-auto">
          <RoundButton icon="stop" label={t.tourStop} onClick={onStop} />
        </div>
      </div>
      {reducedMotion ? <p className="text-sm text-mute">{t.tourReduced}</p> : null}
    </section>
  );
}

type Strings = (typeof mapMessages)["ru"];

function stayFacts(step: Extract<TourStep, { kind: "stop" }>, t: Strings): string[] {
  if (step.stay === null) return [];
  if (step.stay.overnight) return [t.arrival(formatClock(step.stay.start)), t.overnight];
  return [t.arrival(formatClock(step.stay.start)), t.departure(formatClock(step.stay.end))];
}

/** How much of a road is driven in the dark, in words. */
export function darkWords(drive: Drive, t: Pick<Strings, "darkWhole" | "darkFrom" | "darkUntil">): string {
  const first = drive.dark[0];
  if (first === undefined) return "";
  if (first.from <= 0.001 && first.to >= 0.999) return t.darkWhole;
  if (first.from <= 0.001) return t.darkUntil(formatClock(Math.round(drive.start + first.to * (drive.end - drive.start))));
  return t.darkFrom(formatClock(darkSince(drive) ?? drive.start));
}
