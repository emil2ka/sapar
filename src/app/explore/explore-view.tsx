"use client";

import { useMemo, useRef, useState } from "react";
import { RouteMap } from "@/components/map/route-map";
import { useRegionPack } from "@/components/pack/use-region-pack";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Reveal } from "@/components/ui/loading";
import { Page } from "@/components/ui/page";
import type { RegionPack } from "@/domain/types";
import { exploreMessages } from "@/i18n/map";
import { useMessages } from "@/i18n/use-locale";
import { matchesFilter, NO_FILTER } from "./catalogue";
import { Filters } from "./filters";
import { PlaceDetails } from "./place-details";
import { PlaceList } from "./place-list";

export function ExploreView() {
  const t = useMessages(exploreMessages);
  const { state, retry } = useRegionPack();

  return (
    <Page title={t.title} panel={false}>
      {state.status === "error" ? (
        <Card className="flex flex-col items-start gap-4">
          <p role="alert">{t.loadFailed}</p>
          <Button variant="secondary" onClick={retry}>
            {t.retry}
          </Button>
        </Card>
      ) : null}
      {state.status === "error" ? null : (
        <Reveal ready={state.status === "ready"} label={t.loading} rows={4}>
          {state.status === "ready" ? <Catalogue pack={state.pack} /> : null}
        </Reveal>
      )}
    </Page>
  );
}

function Catalogue({ pack }: { pack: RegionPack }) {
  const t = useMessages(exploreMessages);
  const [filter, setFilter] = useState(NO_FILTER);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailsRef = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLElement | null>(null);

  const places = useMemo(() => pack.pois.filter((poi) => matchesFilter(poi, filter)), [pack, filter]);
  const visiblePoiIds = useMemo(() => new Set(places.map((poi) => poi.id)), [places]);
  const selected = pack.pois.find((poi) => poi.id === selectedId) ?? null;

  // The details are far from the list on a phone: choosing a row moves there, closing moves back.
  const chooseFromList = (id: string, row: HTMLElement) => {
    setSelectedId(id);
    rowRef.current = row;
    detailsRef.current?.focus();
  };
  const chooseOnMap = (id: string) => {
    setSelectedId(id);
    rowRef.current = null;
  };
  const close = () => {
    setSelectedId(null);
    rowRef.current?.focus();
    rowRef.current = null;
  };

  return (
    <>
      {/* The document order is the phone order; on a wide screen the map moves to the right column. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:grid-rows-[auto_1fr] lg:items-start">
        <Filters pack={pack} filter={filter} shown={places.length} onChange={setFilter} note={pack.version.startsWith("demo") ? t.demoNote : null} />

        {/* The map's legend and notes are text: they lie on the glass, not on the scene. */}
        <Card className="flex min-w-0 flex-col gap-4 p-3 sm:p-4 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto">
          <RouteMap
            pack={pack}
            selectedPoiId={selectedId}
            onSelectPoi={chooseOnMap}
            visiblePoiIds={visiblePoiIds}
            textAlternative="external"
            className="min-h-[28rem] shrink-0 lg:min-h-[min(36rem,68dvh)]"
          />
          <p role="status" className="sr-only">
            {selected?.name}
          </p>
          <section ref={detailsRef} tabIndex={-1} aria-label={t.details} className="scroll-mt-20 px-2 pb-2 outline-none">
            {selected === null ? (
              <p className="text-mute">{t.chooseHint}</p>
            ) : (
              <PlaceDetails poi={selected} pack={pack} onClose={close} />
            )}
          </section>
        </Card>

        <PlaceList places={places} pack={pack} selectedId={selectedId} onSelect={chooseFromList} />
      </div>
    </>
  );
}
