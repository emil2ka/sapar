"use client";

import type { EventType, SourceKind, TravelEvent } from "@/domain/types";
import { formatMoment, tripMessages, type TripMessages } from "@/i18n/trip";
import { useLocale, useMessages } from "@/i18n/use-locale";

const TYPE_KEY = {
  closure: "typeClosure",
  crowd: "typeCrowd",
  parking: "typeParking",
  toilet: "typeToilet",
  price: "typePrice",
  weather: "typeWeather",
  waste: "typeWaste",
  other: "typeOther",
} as const satisfies Record<EventType, keyof TripMessages>;

const SOURCE_KEY = {
  official: "sourceOfficial",
  provider: "sourceProvider",
  community: "sourceCommunity",
  demo: "sourceDemo",
} as const satisfies Record<SourceKind, keyof TripMessages>;

/** Active events with their status, source and expiry; nothing here claims a road is open or safe. */
export function EventList({ events, nameOf }: { events: readonly TravelEvent[]; nameOf: (id: string) => string }) {
  const t = useMessages(tripMessages);
  const locale = useLocale();
  if (events.length === 0) return <p className="text-mute">{t.eventsNone}</p>;
  return (
    <ul className="space-y-3">
      {events.map((event) => {
        const subject = event.poiId ? nameOf(event.poiId) : (event.edgeId ?? "").split("__").map(nameOf).join(" → ");
        const confirmed = event.status === "confirmed";
        return (
          <li key={event.id} className="border-l-2 border-warn pl-3">
            <p className="break-words font-medium">
              {t[TYPE_KEY[event.type]]}: {subject}
            </p>
            <p className="break-words">{event.description}</p>
            <p className="text-sm text-mute">
              {confirmed ? t.eventConfirmed : t.eventUnverified}, {t[SOURCE_KEY[event.source]]}, {t.eventUntil(formatMoment(event.expiresAt, locale))}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
