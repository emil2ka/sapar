"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { Loading } from "@/components/ui/loading";
import { Page } from "@/components/ui/page";
import { useRegionPack } from "@/components/pack/use-region-pack";
import { formatKzt } from "@/i18n/format";
import { formatTripDate, tripMessages } from "@/i18n/trip";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { StorageNote } from "./storage-note";
import { placeNames } from "./place-names";
import { useTrips } from "./use-trip";

export function TripList() {
  const t = useMessages(tripMessages);
  const locale = useLocale();
  const trips = useTrips();
  const { state } = useRegionPack();
  const nameOf = placeNames(state.status === "ready" ? state.pack : null);

  if (trips.status === "loading") {
    return (
      <Page title={t.title} panel={false}>
        <Loading label={t.loading} />
      </Page>
    );
  }
  if (trips.status === "error") {
    return (
      <Page title={t.title}>
        <Card className="flex flex-col items-start gap-4">
          <p role="alert">{t.listLoadError}</p>
          <Button variant="secondary" onClick={trips.retry}>
            {t.retry}
          </Button>
        </Card>
      </Page>
    );
  }
  if (trips.value.length === 0) {
    return (
      <Page title={t.title}>
        <EmptyState icon="car" text={t.listEmpty} action={{ href: "/plan", label: t.startPlan }} />
      </Page>
    );
  }
  return (
    <Page title={t.listTitle}>
      <div className="space-y-4">
        <StorageNote />
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {trips.value.map((trip) => (
              <li key={trip.id}>
                <Link href={`/trip?id=${encodeURIComponent(trip.id)}`} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-raised">
                  <span className="min-w-0 flex-1">
                    <span className="block break-words">{t.route(nameOf(trip.input.startId), nameOf(trip.input.endId))}</span>
                    <span className="block text-sm text-mute">
                      {formatTripDate(trip.input.startDate, 1, locale)}, {t.days(trip.input.days)}, {t.people(trip.input.people)},{" "}
                      {formatKzt(trip.input.budgetKzt)}
                    </span>
                  </span>
                  <Icon name="chevron" className="size-5 shrink-0 text-mute" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Page>
  );
}
