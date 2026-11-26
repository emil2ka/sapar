"use client";

import { glassRef } from "@/components/glass/glass-registry";
import { PlaceGlyph } from "@/components/map/place-glyph";
import type { PlaceKind } from "@/components/map/places";
import { cx } from "@/components/ui/cx";
import type { POI, RegionPack } from "@/domain/types";
import { formatDuration } from "@/i18n/format";
import { categoryMessages, exploreMessages } from "@/i18n/map";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { groupPlaces } from "./catalogue";
import { accessLabel, feeLabel } from "./labels";

type PlaceListProps = {
  places: readonly POI[];
  pack: RegionPack;
  selectedId: string | null;
  /** `row` is where focus returns when the details are closed. */
  onSelect: (id: string, row: HTMLElement) => void;
};

export function PlaceList({ places, pack, selectedId, onSelect }: PlaceListProps) {
  const t = useMessages(exploreMessages);
  const titles: Record<PlaceKind, string> = {
    attraction: t.groupAttraction,
    base: t.groupBase,
    display: t.groupDisplay,
  };

  if (places.length === 0) return <p className="glass rounded-[1.75rem] p-5 text-mute lg:col-start-1 lg:row-start-2">{t.nothing}</p>;
  return (
    <div className="flex min-w-0 flex-col gap-6 lg:col-start-1 lg:row-start-2">
      {groupPlaces(places, pack).map((group) => (
        <section key={group.kind} ref={glassRef} data-glass="pane" aria-labelledby={`places-${group.kind}`} className="glass overflow-hidden rounded-[1.75rem]">
          <h2 id={`places-${group.kind}`} className="px-5 pt-4 pb-1 text-lg font-semibold">
            {titles[group.kind]}
          </h2>
          <ul className="divide-y divide-line">
            {group.places.map((poi) => (
              <li key={poi.id}>
                <PlaceRow
                  poi={poi}
                  kind={group.kind}
                  selected={poi.id === selectedId}
                  onSelect={(row) => onSelect(poi.id, row)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

type PlaceRowProps = { poi: POI; kind: PlaceKind; selected: boolean; onSelect: (row: HTMLElement) => void };

function PlaceRow({ poi, kind, selected, onSelect }: PlaceRowProps) {
  const t = useMessages(exploreMessages);
  const categories: Record<string, string> = useMessages(categoryMessages);
  const locale = useLocale();
  const facts = [
    categories[poi.category] ?? poi.category,
    kind === "display" ? accessLabel(poi.access, t) : null,
    kind === "base" ? null : formatDuration(poi.visitMinutes, locale),
    kind === "base" ? null : feeLabel(poi, t),
  ].filter((fact) => fact !== null);

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={(event) => onSelect(event.currentTarget)}
      className={cx(
        "flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left -outline-offset-2 hover:bg-raised",
        selected && "bg-raised",
      )}
    >
      <PlaceGlyph kind={kind} selected={selected} className="size-7" />
      <span className="min-w-0">
        <span lang="ru" className={cx("block", selected && "font-medium")}>
          {poi.name}
        </span>
        <span className="block text-sm text-mute tabular-nums">{facts.join(" · ")}</span>
      </span>
    </button>
  );
}
