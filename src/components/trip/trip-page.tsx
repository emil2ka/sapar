"use client";

import { useSearchParams } from "next/navigation";
import { Page } from "@/components/ui/page";
import { tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";
import { TripList } from "./trip-list";
import { TripScreen } from "./trip-screen";

/** `/trip` lists the trips, `/trip?id=` opens one, `&replan=1` opens the recompute sheet over it. */
export function TripPage() {
  const params = useSearchParams();
  const id = params.get("id");
  return id ? <TripScreen key={id} id={id} sheetOpen={params.get("replan") === "1"} /> : <TripList />;
}

export function TripPageFallback() {
  const t = useMessages(tripMessages);
  return (
    <Page title={t.title}>
      <p className="text-mute">{t.loading}</p>
    </Page>
  );
}
