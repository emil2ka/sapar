"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import type { RegionPack, Trip } from "@/domain/types";
import { formatClock, formatDistance, formatDuration } from "@/i18n/format";
import type { PlannedDarkLeg } from "@/components/resilience/departure";
import { resilienceMessages } from "@/i18n/resilience";
import { formatTripDate, tripMessages, type TripMessages } from "@/i18n/trip";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { canUndo } from "./trip-actions";
import type { Leg, StopState, TimelineDay, TimelineStop } from "./trip-progress";

type DayTimelineProps = {
  trip: Trip;
  pack: RegionPack;
  days: readonly TimelineDay[];
  states: readonly StopState[];
  nameOf: (id: string) => string;
  selectedPoiId: string | null;
  onSelectPoi: (poiId: string) => void;
  onVisited: (index: number) => void;
  onSkipped: (index: number) => void;
  onUndo: (index: number) => void;
  /** Drives still ahead that end after sunset (E8). */
  darkLegs: readonly PlannedDarkLeg[];
};

/** Focus target that survives the buttons of a stop being replaced. */
export function stopElementId(index: number): string {
  return `trip-stop-${index}`;
}

export function DayTimeline(props: DayTimelineProps) {
  const { trip, days, nameOf, darkLegs } = props;
  const t = useMessages(tripMessages);
  const locale = useLocale();
  return (
    <section aria-labelledby="trip-days" className="space-y-4">
      <h2 id="trip-days" className="text-lg font-semibold">
        {t.daysTitle}
      </h2>
      {days.map((day) => (
        <Card key={day.day} aria-current={day.day === trip.currentDay ? "date" : undefined}>
          <h3 className="font-medium">{t.day(day.day, formatTripDate(trip.input.startDate, day.day, locale))}</h3>
          <p className="mt-1 text-sm text-mute">{t.startFrom(nameOf(day.startPoiId))}</p>
          {day.stops.length === 0 ? <p className="mt-3 text-mute">{t.emptyDay}</p> : null}
          <ol className="mt-3 space-y-4">
            {day.stops.map((item) => (
              <StopRow key={item.index} item={item} {...props} />
            ))}
            {day.finish ? (
              <li>
                <LegLine leg={day.finish.leg} dark={darkLegs.find((leg) => leg.day === day.day && leg.stopIndex === null)} />
                <p className="break-words font-medium">{t.finish(nameOf(day.finish.poiId))}</p>
                {day.finish.arrivalMinute === null ? null : (
                  <p className="text-sm text-mute">{t.finishAt(formatClock(day.finish.arrivalMinute))}</p>
                )}
              </li>
            ) : null}
          </ol>
        </Card>
      ))}
      <p className="text-sm text-mute">
        {t.totals(formatDistance(trip.activePlan.distanceM, locale), formatDuration(trip.activePlan.driveMinutes, locale))}
      </p>
    </section>
  );
}

function StopRow({
  item,
  trip,
  pack,
  states,
  nameOf,
  selectedPoiId,
  onSelectPoi,
  onVisited,
  onSkipped,
  onUndo,
  darkLegs,
}: DayTimelineProps & { item: TimelineStop }) {
  const t = useMessages(tripMessages);
  const { stop, index, overnight, leg } = item;
  const state = states[index];
  const name = nameOf(stop.poiId);
  const label = stateLabel(state, overnight, t);
  const undoable = canUndo(trip, index, pack);

  return (
    <li>
      <LegLine leg={leg} dark={darkLegs.find((dark) => dark.stopIndex === index)} />
      <div
        id={stopElementId(index)}
        tabIndex={-1}
        className={cx("border-l-2 pl-3 outline-none", state === "here" || state === "next" ? "border-accent" : "border-line")}
      >
        <div className="flex flex-wrap items-baseline gap-x-3">
          <button
            type="button"
            aria-pressed={selectedPoiId === stop.poiId}
            aria-label={t.showOnMap(name)}
            onClick={() => onSelectPoi(stop.poiId)}
            className={cx(
              "min-h-11 min-w-0 break-words text-left font-medium underline-offset-4 hover:underline",
              state === "skipped" && "text-mute line-through",
              selectedPoiId === stop.poiId && "underline",
            )}
          >
            {name}
          </button>
          {label ? <span className={cx("text-sm", state === "unmarked" ? "text-warn" : "text-mute")}>{label}</span> : null}
          {trip.input.requiredPoiIds.includes(stop.poiId) && !overnight ? <span className="text-sm text-mute">{t.required}</span> : null}
        </div>
        <p className="text-sm tabular-nums text-mute">
          {overnight
            ? leg
              ? t.night(formatClock(stop.arrivalMinute), formatClock(stop.departureMinute))
              : t.nightNoDrive(formatClock(stop.departureMinute))
            : t.stay(formatClock(stop.arrivalMinute), formatClock(stop.departureMinute))}
        </p>
        {state === "unmarked" ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => onVisited(index)} aria-label={t.markAria(t.visited, name)}>
              {t.visited}
            </Button>
            <Button variant="quiet" onClick={() => onSkipped(index)} aria-label={t.markAria(t.skipped, name)}>
              {t.skipped}
            </Button>
          </div>
        ) : undoable ? (
          <Button variant="quiet" className="-ml-4" onClick={() => onUndo(index)} aria-label={t.markAria(t.undo, name)}>
            {t.undo}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function LegLine({ leg, dark }: { leg: Leg | null; dark?: PlannedDarkLeg }) {
  const t = useMessages(tripMessages);
  const resilience = useMessages(resilienceMessages);
  const locale = useLocale();
  if (leg === null) return null;
  return (
    <div className="mb-2 text-sm tabular-nums">
      <p className={leg.edge ? "text-mute" : "text-warn"}>
        {leg.edge ? t.drive(formatDuration(leg.edge.durationMin, locale), formatDistance(leg.edge.distanceM, locale)) : t.driveUnknown}
      </p>
      {dark ? (
        <p className="text-warn">
          {resilience.legDark(formatClock(dark.arrivalMin), formatClock(dark.sunsetMin as number), formatDuration(dark.afterSunsetMin, locale))}
        </p>
      ) : null}
    </div>
  );
}

function stateLabel(state: StopState, overnight: boolean, t: TripMessages): string | null {
  switch (state) {
    case "visited":
      return overnight ? t.stateSlept : t.stateVisited;
    case "skipped":
      return t.stateSkipped;
    case "unmarked":
      return t.stateUnmarked;
    case "here":
      return t.stateHere;
    case "next":
      return t.stateNext;
    case "ahead":
      return null;
  }
}
