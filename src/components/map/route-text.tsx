"use client";

import { useId } from "react";
import type { POI, RegionPack } from "@/domain/types";
import { formatClock, formatDistance, formatDuration } from "@/i18n/format";
import { mapMessages } from "@/i18n/map";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { isOvernight, type Itinerary, type PlanDay, type PlanLeg } from "./itinerary";
import { ROUTE_LOOK } from "./palette";
import { PlaceGlyph } from "./place-glyph";
import { placeKind, type PlaceKind } from "./places";
import type { Drive } from "./scene/schedule";
import { darkWords } from "./tour-card";

type RouteTextProps = {
  pack: RegionPack;
  itinerary: Itinerary | null;
  /** Legs that the map could not draw. */
  edgeIdsWithoutLine: ReadonlySet<string>;
  /** Roads of the plan in order, with their parts in the dark. */
  drives: readonly Drive[];
};

/** Everything the map shows, as text: days, stops and legs, or the places when there is no plan. */
export function RouteText({ pack, itinerary, edgeIdsWithoutLine, drives }: RouteTextProps) {
  const t = useMessages(mapMessages);
  if (itinerary === null) return <PlaceGroups pack={pack} />;
  if (itinerary.days.length === 0) return <p className="text-mute">{t.emptyPlan}</p>;

  const poiById = new Map(pack.pois.map((poi) => [poi.id, poi]));
  const driveOf = new Map(itinerary.legs.map((leg, i) => [leg, drives[i]]));
  return (
    <div className="flex flex-col gap-5">
      {itinerary.days.map((day) => (
        <DayText key={day.day} day={day} poiById={poiById} edgeIdsWithoutLine={edgeIdsWithoutLine} driveOf={driveOf} />
      ))}
    </div>
  );
}

type DayTextProps = {
  day: PlanDay;
  poiById: ReadonlyMap<string, POI>;
  edgeIdsWithoutLine: ReadonlySet<string>;
  driveOf: ReadonlyMap<PlanLeg, Drive | undefined>;
};

function DayText({ day, poiById, edgeIdsWithoutLine, driveOf }: DayTextProps) {
  const t = useMessages(mapMessages);
  const locale = useLocale();
  const headingId = useId();
  const name = (id: string) => poiById.get(id)?.name ?? id;

  return (
    <section aria-labelledby={headingId}>
      <p id={headingId} className="font-medium">
        {t.day(day.day)}
        <span className="ml-2 font-normal text-mute tabular-nums">
          {formatDistance(day.distanceM, locale)}, {formatDuration(day.driveMinutes, locale)}
        </span>
      </p>
      <ol className="mt-2 flex flex-col gap-2 border-l border-line pl-4">
        {day.items.map((item, index) => {
          if (item.kind === "leg") {
            const { edge } = item.leg;
            const drive = driveOf.get(item.leg);
            return (
              <li key={`leg-${index}`} className="text-sm text-mute">
                {t.drive}: {name(edge.from)} → {name(edge.to)},{" "}
                <span className="tabular-nums">
                  {formatDistance(edge.distanceM, locale)}, {formatDuration(edge.durationMin, locale)}
                </span>
                {drive !== undefined && drive.dark.length > 0 ? <span style={{ color: ROUTE_LOOK.night.color }}>, {darkWords(drive, t)}</span> : null}
                {edgeIdsWithoutLine.has(edge.id) ? ` (${t.noLine})` : null}
              </li>
            );
          }
          const { stop } = item;
          const overnight = isOvernight(stop);
          const notes = [
            overnight ? t.overnight : null,
            stop.status === "visited" ? t.visited : null,
            stop.status === "skipped" ? t.skipped : null,
          ].filter((note) => note !== null);
          return (
            <li key={`stop-${index}`}>
              <span className="text-mute tabular-nums">
                {formatClock(stop.arrivalMinute)}
                {overnight ? null : `–${formatClock(stop.departureMinute)}`}
              </span>{" "}
              {name(stop.poiId)}
              {notes.length > 0 ? <span className="text-mute"> ({notes.join(", ")})</span> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const KINDS: readonly PlaceKind[] = ["attraction", "base", "display"];

function PlaceGroups({ pack }: { pack: RegionPack }) {
  const t = useMessages(mapMessages);
  return (
    <div className="flex flex-col gap-5">
      {KINDS.map((kind) => {
        const places = pack.pois.filter((poi) => placeKind(poi, pack.overnightBaseIds) === kind);
        if (places.length === 0) return null;
        return (
          <div key={kind}>
            <p className="flex items-center gap-2 font-medium">
              <PlaceGlyph kind={kind} className="size-6" />
              {t[kind]}
            </p>
            <ul className="mt-2 flex flex-col gap-1 border-l border-line pl-4">
              {places.map((poi) => (
                <li key={poi.id}>{poi.name}</li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
