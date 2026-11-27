"use client";

import type { ReactNode } from "react";
import { minutesBetween } from "@/components/report/use-now";
import type { RegionPack } from "@/domain/types";
import { formatDuration, formatKzt } from "@/i18n/format";
import { relaySourceLabels, type RelayText } from "@/i18n/relay";
import { eventTypeLabels } from "@/i18n/report";
import { useLocale } from "@/i18n/use-locale";
import type { SignedEvent } from "./relay-port";
import { asUnverified } from "./incoming";
import { placeLabel } from "./relay-places";

type EventItemProps = { t: RelayText; item: SignedEvent; pack: RegionPack | null; now: number; children?: ReactNode };

/** One event with everything that is known about where it comes from. All text is plain text. */
export function EventItem({ t, item, pack, now, children }: EventItemProps) {
  const locale = useLocale();
  // What another phone signed is kept as it came; it is shown as one traveler's unverified word.
  const event = asUnverified(item.event);
  const { hops, polarity } = item;
  const place = placeLabel(event, pack);
  const age = minutesBetween(Date.parse(event.observedAt), now);
  const left = minutesBetween(now, Date.parse(event.expiresAt));
  const facts = [
    hops === 0 ? t.ownTag : t.receivedTag,
    age === 0 ? t.ageNow : t.age(formatDuration(age, locale)),
    ...(hops === 0 ? [] : [t.hops(hops)]),
    t.source(relaySourceLabels[locale][event.source]),
    t.left(formatDuration(left, locale)),
  ];
  const extras = [
    ...(polarity === "resolved" ? [t.resolved] : []),
    ...(event.waitMinutes === undefined ? [] : [t.wait(formatDuration(event.waitMinutes, locale))]),
    ...(event.priceKzt === undefined ? [] : [formatKzt(event.priceKzt)]),
  ];
  return (
    <li className="space-y-1.5 py-4">
      <p className="font-medium break-words">
        {eventTypeLabels[locale][event.type]}:{" "}
        <span lang={place !== null && locale !== "ru" ? "ru" : undefined}>{place ?? t.unknownPlace}</span>
      </p>
      <p className="break-words">{event.description}</p>
      {extras.length > 0 ? <p className="text-sm">{extras.join(", ")}</p> : null}
      <p className={event.source === "demo" ? "text-sm break-words text-warn" : "text-sm break-words text-mute"}>{facts.join(", ")}</p>
      {children}
    </li>
  );
}
