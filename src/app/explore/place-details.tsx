"use client";

import type { ReactNode } from "react";
import { PlaceGlyph } from "@/components/map/place-glyph";
import { placeKind, routeBlockers } from "@/components/map/places";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { OpeningWindow, POI, RegionPack } from "@/domain/types";
import { formatDuration, formatKzt } from "@/i18n/format";
import { categoryMessages, exploreMessages, tagMessages, WEEKDAYS, weekdayMessages } from "@/i18n/map";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { formatSourceDate, groupHours } from "./catalogue";
import { accessLabel, blockerLabel, feeLabel, presenceLabel, signalLabel, sourceLabel } from "./labels";

type PlaceDetailsProps = { poi: POI; pack: RegionPack; onClose: () => void };

export function PlaceDetails({ poi, pack, onClose }: PlaceDetailsProps) {
  const t = useMessages(exploreMessages);
  const tags: Record<string, string> = useMessages(tagMessages);
  const categories: Record<string, string> = useMessages(categoryMessages);
  const locale = useLocale();

  const kind = placeKind(poi, pack.overnightBaseIds);
  const isBase = pack.overnightBaseIds.includes(poi.id);
  const blockers = routeBlockers(poi, pack);
  const { infrastructure, provenance } = poi;
  const estimate = provenance.source === "demo" ? ` (${t.estimate})` : "";
  const interests = poi.tags.filter((tag) => tag !== "base").map((tag) => tags[tag] ?? tag);

  return (
    <Card>
      <div className="flex items-start gap-3">
        <PlaceGlyph kind={kind} className="mt-0.5 size-7" />
        <h2 lang="ru" className="min-w-0 flex-1 text-lg font-semibold text-balance">
          {poi.name}
        </h2>
        <Button variant="quiet" onClick={onClose}>
          {t.close}
        </Button>
      </div>
      <p lang="ru" className="mt-2 max-w-prose leading-relaxed">
        {poi.description}
      </p>

      {blockers.length > 0 ? (
        <div className="mt-4 rounded-control border border-warn p-3">
          <p className="font-medium">{t.notInRoute}</p>
          <ul className="mt-1 flex flex-col gap-1 text-mute">
            {blockers.map((blocker) => (
              <li key={blocker}>{blockerLabel(blocker, t)}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <dl className="mt-4 divide-y divide-line border-y border-line">
        <Fact name={t.category}>{categories[poi.category] ?? poi.category}</Fact>
        {interests.length > 0 ? <Fact name={t.tags}>{interests.join(", ")}</Fact> : null}
        <Fact name={t.access}>{accessLabel(poi.access, t)}</Fact>
        {poi.transfer === undefined ? null : (
          <Fact name={t.transfer}>
            {t.transferFacts(
              pack.pois.find((place) => place.id === poi.transfer?.fromPoiId)?.name ?? poi.transfer.fromPoiId,
              formatKzt(poi.transfer.priceKzt),
              formatDuration(poi.transfer.durationMin, locale),
            )}
            {poi.transfer.provenance.source === "demo" ? ` (${t.estimate})` : ""}
          </Fact>
        )}
        {isBase ? (
          <Fact name={t.lodging}>{t.lodgingUnknown}</Fact>
        ) : (
          <>
            <Fact name={t.visit}>
              {formatDuration(poi.visitMinutes, locale)}
              {estimate}
            </Fact>
            <Fact name={t.fee}>{feeLabel(poi, t)}</Fact>
            <Fact name={t.hours}>
              {poi.openingWindows === undefined ? t.unknown : <Hours windows={poi.openingWindows} />}
            </Fact>
          </>
        )}
        <Fact name={t.parking}>{presenceLabel(infrastructure.parking, t)}</Fact>
        <Fact name={t.toilet}>{presenceLabel(infrastructure.toilet, t)}</Fact>
        <Fact name={t.food}>{presenceLabel(infrastructure.food, t)}</Fact>
        <Fact name={t.signal}>{signalLabel(infrastructure.mobileSignal, t)}</Fact>
        <Fact name={t.source}>
          {sourceLabel(provenance.source, t)}
          {provenance.sourceUrl === undefined ? null : (
            <>
              {", "}
              <a
                href={provenance.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2"
              >
                {t.sourceLink}
              </a>
            </>
          )}
        </Fact>
        <Fact name={t.observed}>{formatSourceDate(provenance.observedAt)}</Fact>
        {provenance.expiresAt === undefined ? null : (
          <Fact name={t.expires}>{formatSourceDate(provenance.expiresAt)}</Fact>
        )}
      </dl>
      {poi.access === "car" ? <p className="mt-3 text-sm text-mute">{t.carMeaning}</p> : null}
      {poi.transfer === undefined ? null : <p className="mt-3 text-sm text-mute">{t.transferMeaning}</p>}
      {isBase ? <p className="mt-2 text-sm text-mute">{t.lodgingNotChecked}</p> : null}
    </Card>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(7rem,2fr)_3fr] gap-3 py-2">
      <dt className="text-mute">{name}</dt>
      <dd className="min-w-0 tabular-nums">{children}</dd>
    </div>
  );
}

function Hours({ windows }: { windows: readonly OpeningWindow[] }) {
  const t = useMessages(exploreMessages);
  const weekdays = useMessages(weekdayMessages);
  if (windows.length === 0) return t.unknown;
  return (
    <ul>
      {groupHours(windows).map(({ weekday, ranges }) => (
        <li key={weekday}>
          {weekdays[WEEKDAYS[weekday]]}: {ranges.join(", ")}
        </li>
      ))}
    </ul>
  );
}
