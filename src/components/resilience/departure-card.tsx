"use client";

import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import type { RegionPack, Trip } from "@/domain/types";
import { formatClock, formatDuration } from "@/i18n/format";
import type { Locale } from "@/i18n/messages";
import { resilienceMessages, type ResilienceMessages } from "@/i18n/resilience";
import { formatTripDate, tripMessages } from "@/i18n/trip";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { MINUTES_PER_DAY } from "@/components/trip/trip-progress";
import { departureView, type Departure, type DepartureView, type MissedLimit } from "./departure";
import type { DepartureLimit } from "./engine/slack";
import { StateMark, type MarkState } from "./state-mark";

type DepartureCardProps = {
  trip: Trip;
  pack: RegionPack;
  now: string;
  nameOf: (id: string) => string;
};

type Ready = Extract<DepartureView, { kind: "ready" }>;

const MARK = { ok: "good", short: "caution", late: "bad" } as const satisfies Record<Ready["state"], MarkState>;

/** The first thing on the page: fine, short of time or late, and the minute to leave by. */
export function DepartureCard({ trip, pack, now, nameOf }: DepartureCardProps) {
  const t = useMessages(resilienceMessages);
  const trips = useMessages(tripMessages);
  const locale = useLocale();
  const view = useMemo(() => departureView(trip, pack, now), [trip, pack, now]);

  return (
    <Card>
      <h2 className="text-lg font-semibold">{t.departureTitle}</h2>
      {view.kind === "ready" ? (
        <p className="text-sm text-mute">
          {trips.day(view.day, formatTripDate(trip.input.startDate, view.day, locale))}
          {view.current.tomorrow ? `, ${t.tomorrow}` : null}
        </p>
      ) : null}

      {/* Only the headline is announced, and it changes with the state, not with every minute. */}
      <p role="status" className="mt-3 text-xl font-semibold">
        {view.kind === "ready" ? (
          <span className="flex items-start gap-2">
            <StateMark state={MARK[view.state]} className="mt-0.5 size-6" />
            <span className="min-w-0 text-balance">{headline(view, t)}</span>
          </span>
        ) : (
          <span className="block text-base font-normal">{quietText(view, nameOf, t)}</span>
        )}
      </p>

      {view.kind === "ready" ? <ReadyBody view={view} trip={trip} nameOf={nameOf} t={t} locale={locale} /> : null}
    </Card>
  );
}

type BodyProps = { view: Ready; trip: Trip; nameOf: (id: string) => string; t: ResilienceMessages; locale: Locale };

function ReadyBody({ view, trip, nameOf, t, locale }: BodyProps) {
  const { current, next, lastLeg, laterDark, reference } = view;
  const daylightMissed = current.missed.some((limit) => limit.kind === "daylight");
  return (
    <>
      <div className="mt-2 space-y-1">
        {current.missed.map((limit) => (
          <p key={limit.kind}>{missedText(limit, lastLeg.to, nameOf, t, locale)}</p>
        ))}
        {daylightMissed ? null : (
          <p className="text-mute">
            {lastLeg.sunsetMin === null
              ? t.lastDrive(nameOf(lastLeg.from), nameOf(lastLeg.to), formatClock(lastLeg.arrivalMin))
              : t.lastDriveSunset(nameOf(lastLeg.from), nameOf(lastLeg.to), formatClock(lastLeg.arrivalMin), formatClock(lastLeg.sunsetMin))}
          </p>
        )}
      </div>

      <div className="mt-4 space-y-4 border-t border-line pt-4">
        <DepartureRow label={current.tomorrow ? t.fromMorning : t.fromHere} departure={current} nameOf={nameOf} t={t} locale={locale} />
        {/* Once nothing of today can be met, the next departure has nothing to add. */}
        {next && current.leaveBy !== null ? (
          <DepartureRow
            label={next.tomorrow && !current.tomorrow ? t.fromMorning : t.fromNext}
            departure={next}
            showMissed
            nameOf={nameOf}
            t={t}
            locale={locale}
          />
        ) : null}
      </div>

      {view.headline ? <p className="mt-4 text-sm text-mute">{view.headline === "daylight" ? t.daylightHint : t.lateHint}</p> : null}

      {laterDark.length > 0 ? (
        <div className="mt-4 border-t border-line pt-4">
          <h3 className="flex items-start gap-2 font-medium">
            <StateMark state="caution" className="mt-0.5 size-5" />
            <span className="min-w-0">{t.laterDarkTitle}</span>
          </h3>
          <ul className="mt-1 space-y-1 text-sm">
            {laterDark.map((leg) => (
              <li key={`${leg.day}-${leg.from}-${leg.to}`} className="break-words">
                {t.laterDark(leg.day, nameOf(leg.from), nameOf(leg.to), formatClock(leg.arrivalMin), formatDuration(leg.afterSunsetMin, locale))}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-4 space-y-1 border-t border-line pt-4 text-sm text-mute">
        {current.tomorrow ? null : (
          <p>{reference.source === "clock" ? t.referenceClock(formatClock(reference.minute)) : t.referenceTrip(formatClock(reference.minute))}</p>
        )}
        {reference.calendarDay === null ? null : <p className="text-warn">{t.calendarMismatch(reference.calendarDay, trip.currentDay)}</p>}
        <p>{t.departureLimits}</p>
      </div>
    </>
  );
}

/** `showMissed`: the headline already says it for the current departure. */
type RowProps = { label: string; departure: Departure; showMissed?: boolean; nameOf: (id: string) => string; t: ResilienceMessages; locale: Locale };

function DepartureRow({ label, departure, showMissed = false, nameOf, t, locale }: RowProps) {
  const { poiId, leaveBy, reserveMin, expectedMin, missed } = departure;
  return (
    <div className="min-w-0">
      <p className="break-words text-sm text-mute">
        {label}: {nameOf(poiId)}
      </p>
      {leaveBy === null || reserveMin === null ? (
        <p className="font-medium">{t.nothingToMeet}</p>
      ) : (
        <>
          <p className="text-2xl font-semibold tabular-nums">{t.leaveBy(formatClock(leaveBy.latestMin))}</p>
          <p className="break-words">{reasonText(leaveBy, nameOf, t)}</p>
          <p className="tabular-nums text-mute">
            {reserveMin === 0 ? t.reserveNone(formatClock(expectedMin)) : t.reserve(formatDuration(reserveMin, locale), formatClock(expectedMin))}
          </p>
        </>
      )}
      {showMissed && leaveBy !== null && missed.some((limit) => limit.kind === "daylight") ? <p className="text-warn">{t.lateDaylight}.</p> : null}
    </div>
  );
}

function headline(view: Ready, t: ResilienceMessages): string {
  if (view.state === "ok") return t.stateOk;
  if (view.state === "short") return t.stateShort;
  if (view.headline === "opening_hours") return t.lateHours;
  return view.headline === "daylight" ? t.lateDaylight : t.lateDaily;
}

function quietText(view: Exclude<DepartureView, Ready>, nameOf: (id: string) => string, t: ResilienceMessages): string {
  if (view.kind === "unknown_road") return t.unknownRoad(nameOf(view.from), nameOf(view.to));
  return view.kind === "finished" ? t.finished : t.nothingToDrive;
}

function reasonText(limit: DepartureLimit, nameOf: (id: string) => string, t: ResilienceMessages): string {
  const clock = formatClock(limit.limitMin);
  switch (limit.kind) {
    case "daylight":
      return t.reasonDaylight(nameOf(limit.limitPoiId), clock);
    case "daily_limit":
      return t.reasonDaily(clock);
    case "opening_hours":
      return t.reasonHours(nameOf(limit.limitPoiId), clock);
  }
}

function missedText(limit: MissedLimit, endPoiId: string, nameOf: (id: string) => string, t: ResilienceMessages, locale: Locale): string {
  const clock = formatClock(limit.arrivalMin);
  const arrival = limit.arrivalMin >= MINUTES_PER_DAY ? t.nextDayClock(clock) : clock;
  const by = formatDuration(limit.byMin, locale);
  switch (limit.kind) {
    case "daylight":
      return t.missedDaylight(nameOf(limit.limitPoiId), arrival, formatClock(limit.limitMin), by);
    case "daily_limit":
      return t.missedDaily(nameOf(endPoiId), arrival, formatClock(limit.limitMin), by);
    case "opening_hours":
      return t.missedHours(nameOf(limit.limitPoiId), arrival, formatClock(limit.limitMin));
  }
}
