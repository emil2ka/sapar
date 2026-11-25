"use client";

import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import type { Failure, ReplanChanges } from "@/domain/contracts";
import type { RegionPack, Trip } from "@/domain/types";
import { formatClock, formatKzt } from "@/i18n/format";
import { tripMessages, type TripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";
import { failureCause, releasableRequired, type FailureCause } from "./trip-replan";

type ReplanFailureProps = {
  headingId: string;
  failure: Failure;
  trip: Trip;
  pack: RegionPack;
  changes: ReplanChanges;
  nameOf: (id: string) => string;
};

/** No route: the reason and what the traveler can relax. The trip keeps its active plan. */
export function ReplanFailure({ headingId, failure, trip, pack, changes, nameOf }: ReplanFailureProps) {
  const t = useMessages(tripMessages);
  const cause = failureCause(failure, trip, pack);
  const hints = relaxHints(cause, trip, changes, t);
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h3 id={headingId} tabIndex={-1} className="text-lg font-semibold outline-none">
          {cause.kind === "search_exhausted" ? t.failSearchTitle : t.failTitle}
        </h3>
        <p>{causeText(cause, nameOf, t)}</p>
        <p className="text-mute">{t.failKept}</p>
      </div>
      {hints.length > 0 ? (
        <div>
          <h4 className="font-medium">{t.relaxTitle}</h4>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-mute">
            {hints.map((hint) => (
              <li key={hint}>{hint}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {cause.kind === "pack_version" ? (
        <Link href="/plan" className={buttonClass("secondary")}>
          {t.startPlan}
        </Link>
      ) : null}
    </div>
  );
}

function causeText(cause: FailureCause, nameOf: (id: string) => string, t: TripMessages): string {
  switch (cause.kind) {
    case "pack_version":
      return t.failPack;
    case "past_daily_limit":
      return cause.lastDay ? t.failLateLastDay(formatClock(cause.limitMinute)) : t.failLateDay(formatClock(cause.limitMinute));
    case "required_blocked":
      return t.failRequired(cause.poiIds.map(nameOf).join(", "));
    case "budget_committed":
      return t.failBudget(formatKzt(cause.committedKzt), formatKzt(cause.reserveKzt), formatKzt(cause.budgetKzt));
    case "no_road":
      return t.failNoRoad;
    case "infeasible":
      return t.failInfeasible;
    case "search_exhausted":
      return t.failSearch;
    case "stale":
      return t.staleText;
    case "invalid":
      return t.failInvalid;
  }
}

function relaxHints(cause: FailureCause, trip: Trip, changes: ReplanChanges, t: TripMessages): string[] {
  const canRelease = releasableRequired(trip).some((id) => !changes.releaseRequiredPoiIds?.includes(id));
  const avoids = (changes.avoidPoiIds?.length ?? 0) > 0;
  switch (cause.kind) {
    case "past_daily_limit":
      return cause.lastDay ? [t.relaxPosition, t.relaxDaily] : [t.relaxMorning, t.relaxPosition, t.relaxDaily];
    case "required_blocked":
      return [t.relaxRelease];
    case "budget_committed":
      return [t.relaxBudget];
    case "no_road":
      return [t.relaxPosition];
    case "infeasible":
    case "search_exhausted":
      return [t.relaxBudget, ...(canRelease ? [t.relaxRelease] : []), ...(avoids ? [t.relaxAvoid] : []), t.relaxPosition, t.relaxDaily];
    case "pack_version":
    case "stale":
    case "invalid":
      return [];
  }
}
