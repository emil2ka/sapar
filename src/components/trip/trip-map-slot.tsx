"use client";

import { Card } from "@/components/ui/card";
import type { Plan, RegionPack } from "@/domain/types";
import { tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";

/** Same props as E3's `RouteMap`, so wiring it is one line in this file. */
export type TripMapSlotProps = {
  pack: RegionPack;
  plan: Plan;
  selectedPoiId: string | null;
  onSelectPoi: (poiId: string) => void;
  day?: number;
};

/** MAP SLOT: at merge time return `<RouteMap {...props} className="..." />` (E3) instead of the note. */
export function TripMapSlot(props: TripMapSlotProps) {
  const t = useMessages(tripMessages);
  return (
    <Card data-slot="trip-map" data-selected-poi={props.selectedPoiId ?? undefined}>
      <h2 className="text-lg font-semibold">{t.mapTitle}</h2>
      <p className="mt-2 text-mute">{t.mapPending}</p>
    </Card>
  );
}
