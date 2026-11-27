"use client";

import type { CSSProperties } from "react";
import { cx } from "@/components/ui/cx";
import type { Proposal } from "@/domain/contracts";
import { explainDiff } from "@/domain/explain";
import type { Trip } from "@/domain/types";
import { formatClock, formatDuration, formatKzt, formatKztDelta } from "@/i18n/format";
import { resilienceMessages } from "@/i18n/resilience";
import { formatDurationDelta, formatTripDate, tripMessages, type TripMessages } from "@/i18n/trip";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { warningLines } from "./plan-warnings";
import type { ProposalReview, ReviewItem, ReviewMark } from "./trip-replan";

type ReplanPreviewProps = {
  headingId: string;
  trip: Trip;
  proposal: Proposal;
  review: ProposalReview;
  nameOf: (id: string) => string;
  acceptable: boolean;
  withDemoEvents: boolean;
  /** Plan B (E8): towns this answer assumes to have nowhere to stay. */
  assumedNights: readonly string[];
};

export function ReplanPreview({ headingId, trip, proposal, review, nameOf, acceptable, withDemoEvents, assumedNights }: ReplanPreviewProps) {
  const t = useMessages(tripMessages);
  const resilience = useMessages(resilienceMessages);
  const locale = useLocale();
  const { diff, plan } = proposal;
  const same = review.kind === "same";
  const title = same ? t.sameTitle : review.kind === "timing" ? t.timingTitle : t.changedTitle;
  const newWarnings = plan.warnings.filter((code) => !trip.activePlan.warnings.includes(code));

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h3 id={headingId} tabIndex={-1} className="text-lg font-semibold outline-none">
          {title}
        </h3>
        {same ? <p>{acceptable ? t.sameWithChanges : t.sameText}</p> : null}
        {withDemoEvents ? <p className="text-warn">{t.demoUsed}</p> : null}
        {assumedNights.length > 0 ? <p className="text-warn">{resilience.sheetNightUsed(assumedNights.map(nameOf).join(", "))}</p> : null}
        {same || review.coreDiffReliable ? null : <p className="text-warn">{t.unreliable}</p>}
      </div>

      {review.kind === "changed" ? (
        <dl className="space-y-3">
          <PlaceList label={t.added} ids={review.addedPoiIds} nameOf={nameOf} />
          <PlaceList label={t.removed} ids={review.removedPoiIds} nameOf={nameOf} />
          <PlaceList label={t.moved} ids={review.movedPoiIds} nameOf={nameOf} />
        </dl>
      ) : null}

      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
        {review.coreDiffReliable ? (
          <>
            <dt className="text-mute">{t.costDelta}</dt>
            <dd className="text-right">{diff.costDeltaKzt === 0 ? t.noDelta : formatKztDelta(diff.costDeltaKzt)}</dd>
            <dt className="text-mute">{t.driveDelta}</dt>
            <dd className="text-right">{diff.driveDeltaMin === 0 ? t.noDelta : formatDurationDelta(diff.driveDeltaMin, locale)}</dd>
          </>
        ) : null}
        <dt className="text-mute">{t.tripCost}</dt>
        <dd className="text-right">{fromTo(formatKzt(trip.activePlan.cost.total), formatKzt(plan.cost.total), t)}</dd>
        <dt className="text-mute">{t.tripDrive}</dt>
        <dd className="text-right">
          {fromTo(formatDuration(trip.activePlan.driveMinutes, locale), formatDuration(plan.driveMinutes, locale), t)}
        </dd>
      </dl>

      {/* The core's text lists places and deltas, so it is left out when its diff contradicts the plans. */}
      {/* It also knows nothing of nights and would say "nothing changed" about another town to sleep in. */}
      {review.coreDiffReliable && assumedNights.length === 0 ? (
        <section aria-labelledby={`${headingId}-why`}>
          <h4 id={`${headingId}-why`} className="font-medium">
            {t.whyTitle}
          </h4>
          {/* The core has no Kazakh text yet and answers in Russian. */}
          <p lang="ru" className="mt-1 text-mute">
            {explainDiff(diff, [], nameOf, locale)}
          </p>
        </section>
      ) : null}

      {newWarnings.length > 0 ? (
        <ul className="space-y-1 text-sm text-warn">
          {warningLines(newWarnings, nameOf, t).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}

      {same ? null : (
        <section aria-labelledby={`${headingId}-days`}>
          <h4 id={`${headingId}-days`} className="font-medium">
            {t.byDayTitle}
          </h4>
          <div className="mt-3 space-y-4">
            {review.days.map((day) => (
              <section key={day.day} className="rounded-card border border-line bg-surface p-4">
                <h5 className="font-medium">{t.day(day.day, formatTripDate(trip.input.startDate, day.day, locale))}</h5>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <Side title={t.before} items={day.before} nameOf={nameOf} />
                  <Side title={t.after} items={day.after} nameOf={nameOf} />
                </div>
              </section>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function fromTo(from: string, to: string, t: TripMessages): string {
  return from === to ? to : t.fromTo(from, to);
}

function PlaceList({ label, ids, nameOf }: { label: string; ids: readonly string[]; nameOf: (id: string) => string }) {
  if (ids.length === 0) return null;
  return (
    <div>
      <dt className="text-sm text-mute">{label}</dt>
      <dd className="break-words">{ids.map(nameOf).join(", ")}</dd>
    </div>
  );
}

function Side({ title, items, nameOf }: { title: string; items: readonly ReviewItem[]; nameOf: (id: string) => string }) {
  const t = useMessages(tripMessages);
  return (
    <div className="min-w-0">
      <h6 className="text-sm text-mute">{title}</h6>
      {items.length === 0 ? (
        <p className="mt-1 text-mute">{t.nothingThatDay}</p>
      ) : (
        <ol className="mt-1 space-y-2">
          {items.map(({ stop, overnight, mark }, i) => (
            <li
              key={`${stop.poiId}-${stop.arrivalMinute}-${stop.departureMinute}`}
              // A new stop glows gold once, a dropped one fades: the eye goes straight to what changed.
              className={cx("break-words", mark === "added" && "arrive -mx-2 rounded-xl px-2", mark === "removed" && "leave")}
              style={{ "--i": i } as CSSProperties}
            >
              <span className={cx(mark === "removed" && "line-through")}>{overnight ? t.nextNight(nameOf(stop.poiId)) : nameOf(stop.poiId)}</span>
              <span className="block text-sm tabular-nums text-mute">
                {overnight
                  ? t.nightNoDrive(formatClock(stop.departureMinute))
                  : t.stay(formatClock(stop.arrivalMinute), formatClock(stop.departureMinute))}
                {stop.status === "visited" ? `, ${(overnight ? t.stateSlept : t.stateVisited).toLowerCase()}` : null}
              </span>
              {mark ? <span className={cx("block text-sm", mark === "time" ? "text-mute" : "text-warn")}>{markLabel(mark, t)}</span> : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function markLabel(mark: Exclude<ReviewMark, null>, t: TripMessages): string {
  const key = { removed: "markRemoved", added: "markAdded", moved: "markMoved", time: "markTime" } as const;
  return t[key[mark]];
}
