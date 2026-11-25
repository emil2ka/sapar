"use client";

import { Card } from "@/components/ui/card";
import type { Plan, RegionPack, Trip } from "@/domain/types";
import { formatDuration, formatKzt } from "@/i18n/format";
import { tripMessages } from "@/i18n/trip";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { isOvernight } from "./trip-progress";

export function Revisions({ trip, pack, nameOf }: { trip: Trip; pack: RegionPack; nameOf: (id: string) => string }) {
  const t = useMessages(tripMessages);
  const locale = useLocale();
  if (trip.previousPlans.length === 0) return null;
  const attractions = (plan: Plan) => plan.stops.filter((stop) => !isOvernight(stop, pack) && stop.status !== "skipped");
  return (
    <Card>
      <details>
        <summary className="min-h-11 cursor-pointer py-2 font-medium">{t.historyTitle}</summary>
        <ol className="mt-2 space-y-3">
          {[...trip.previousPlans].reverse().map((plan) => (
            <li key={plan.revision} className="border-l-2 border-line pl-3">
              <p>{t.revision(plan.revision)}</p>
              <p className="break-words text-sm">{attractions(plan).map((stop) => nameOf(stop.poiId)).join(", ")}</p>
              <p className="text-sm tabular-nums text-mute">
                {t.historyLine(t.places(attractions(plan).length), formatKzt(plan.cost.total), formatDuration(plan.driveMinutes, locale))}
              </p>
            </li>
          ))}
        </ol>
      </details>
    </Card>
  );
}
