"use client";

import Link from "next/link";
import { useRef } from "react";
import { useRegionPack } from "@/components/pack/use-region-pack";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Loading } from "@/components/ui/loading";
import { Page } from "@/components/ui/page";
import { tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";
import { TRIP_STORAGE_PERSISTS } from "./trip-repository";
import { TripWorkspace } from "./trip-workspace";
import { useTrip } from "./use-trip";

/** Loads the trip and the region pack, and keeps the sheet in the URL so that "back" closes it. */
export function TripScreen({ id, sheetOpen }: { id: string; sheetOpen: boolean }) {
  const t = useMessages(tripMessages);
  const trip = useTrip(id);
  const { state: pack, retry: retryPack } = useRegionPack();
  const pushedByUs = useRef(false);

  const url = (withSheet: boolean) => `/trip?id=${encodeURIComponent(id)}${withSheet ? "&replan=1" : ""}`;

  const openSheet = () => {
    pushedByUs.current = true;
    window.history.pushState(null, "", url(true));
  };
  const closeSheet = () => {
    if (pushedByUs.current) window.history.back();
    else window.history.replaceState(null, "", url(false)); // opened straight from a link
    pushedByUs.current = false;
  };

  if (trip.status === "error") {
    return (
      <Page title={t.title}>
        <Card className="flex flex-col items-start gap-4">
          <p role="alert">{t.readError}</p>
          <Button variant="secondary" onClick={trip.retry}>
            {t.retry}
          </Button>
        </Card>
      </Page>
    );
  }
  if (trip.status === "ready" && trip.value === null) {
    return (
      <Page title={t.title}>
        <EmptyState icon="car" text={TRIP_STORAGE_PERSISTS ? t.missing : t.missingMemory} action={{ href: "/plan", label: t.startPlan }} />
        <Link href="/trip" className={buttonClass("quiet", "mt-4")}>
          {t.allTrips}
        </Link>
      </Page>
    );
  }
  if (pack.status === "error") {
    return (
      <Page title={t.title}>
        <Card className="flex flex-col items-start gap-4">
          <p role="alert">{t.packError}</p>
          <Button variant="secondary" onClick={retryPack}>
            {t.retry}
          </Button>
        </Card>
      </Page>
    );
  }
  if (trip.status === "loading" || trip.value === null || pack.status === "loading") {
    return (
      <Page title={t.title} panel={false}>
        <Loading label={trip.status === "loading" ? t.loading : t.packLoading} rows={4} />
      </Page>
    );
  }
  return <TripWorkspace trip={trip.value} pack={pack.pack} sheetOpen={sheetOpen} onOpenSheet={openSheet} onCloseSheet={closeSheet} />;
}
