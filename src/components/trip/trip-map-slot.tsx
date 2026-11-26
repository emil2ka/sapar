"use client";

import { RouteMap } from "@/components/map/route-map";
import { Card } from "@/components/ui/card";
import type { Plan, RegionPack } from "@/domain/types";
import { tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";

export type TripMapSlotProps = {
  pack: RegionPack;
  plan: Plan;
  selectedPoiId: string | null;
  onSelectPoi: (poiId: string) => void;
  day?: number;
  /** First day of the trip, for the sun of the 3D view. */
  startDate?: string;
};

/** The trip on the map (E3, E9), the current day in focus. */
export function TripMapSlot({ pack, plan, selectedPoiId, onSelectPoi, day, startDate }: TripMapSlotProps) {
  const t = useMessages(tripMessages);
  return (
    <Card data-slot="trip-map" className="p-3 sm:p-4">
      <h2 className="px-2 pt-1 pb-3 text-lg font-semibold">{t.mapTitle}</h2>
      <RouteMap pack={pack} plan={plan} day={day ?? null} selectedPoiId={selectedPoiId} onSelectPoi={onSelectPoi} startDate={startDate} className="min-h-[24rem]" />
    </Card>
  );
}
