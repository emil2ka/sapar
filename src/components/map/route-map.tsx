"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import type { Plan, RegionPack } from "@/domain/types";
import { mapMessages } from "@/i18n/map";
import { useMessages } from "@/i18n/use-locale";
import { buildItinerary } from "./itinerary";
import { DemoBadge, MapAttribution, MapControls, MapLegend } from "./map-overlay";
import { PlaceMarker } from "./place-marker";
import { placeLabels, placeMarkers, type LabelSide, type PlaceKind } from "./places";
import { EMPTY_NETWORK, EMPTY_PLAN_ROADS, focusBounds, networkRoads, planRoads, type RoadLayers } from "./roads";
import { RouteText } from "./route-text";
import { useMap } from "./use-map";
import { usePackGeometry } from "./use-pack-geometry";

export type RouteMapProps = {
  pack: RegionPack;
  plan?: Plan | null;
  selectedPoiId?: string | null;
  /** Without it the markers are not buttons. */
  onSelectPoi?: (id: string) => void;
  /** Day in focus; null = all days. */
  day?: number | null;
  /** Sizes the whole block. With a height set here the map takes what the legend leaves. */
  className?: string;
  /** Places to show; undefined = all. The selected place is always shown. */
  visiblePoiIds?: ReadonlySet<string>;
  /** "external" = the page already shows the same information as text next to the map. */
  textAlternative?: "own" | "external";
};

const KINDS: readonly PlaceKind[] = ["attraction", "base", "display"];
const NO_LABELS: ReadonlyMap<string, LabelSide> = new Map();

/** Map of the region and a plan. Works without a network; without WebGL it becomes a list. */
export function RouteMap({
  pack,
  plan = null,
  selectedPoiId = null,
  onSelectPoi,
  day = null,
  className,
  visiblePoiIds,
  textAlternative = "own",
}: RouteMapProps) {
  const t = useMessages(mapMessages);
  const { status: geometryStatus, lines, retry: retryGeometry } = usePackGeometry(pack.geometryAssetUrl);

  const itinerary = useMemo(() => (plan === null ? null : buildItinerary(plan, pack.edges)), [plan, pack]);
  const network = useMemo(
    () => (lines === null ? { roads: EMPTY_NETWORK, missing: [] } : networkRoads(pack.edges, lines)),
    [pack, lines],
  );
  const planLines = useMemo(
    () =>
      lines === null || itinerary === null
        ? { roads: EMPTY_PLAN_ROADS, missing: [] }
        : planRoads(itinerary.legs, lines, day),
    [itinerary, lines, day],
  );
  const roads = useMemo<RoadLayers>(() => ({ network: network.roads, plan: planLines.roads }), [network, planLines]);
  const markers = useMemo(() => placeMarkers(pack, itinerary, day), [pack, itinerary, day]);
  const bounds = useMemo(
    () => focusBounds(pack.pois, itinerary, planLines.roads, day),
    [pack, itinerary, planLines, day],
  );
  const shown = useMemo(
    () =>
      visiblePoiIds === undefined
        ? markers
        : markers.filter((marker) => visiblePoiIds.has(marker.id) || marker.id === selectedPoiId),
    [markers, visiblePoiIds, selectedPoiId],
  );

  const label = plan === null ? t.regionMap : t.planMap;
  const { containerRef, handle, status, retry } = useMap({ places: pack.pois, roads, bounds, label });

  // Fit once per plan and day. After the page was hidden the previous camera is kept instead.
  const fitKey = `${pack.regionId}@${pack.version}|${plan === null ? "" : `${plan.id}#${plan.revision}`}|${day ?? ""}`;
  const fittedRef = useRef<string | null>(null);
  useEffect(() => {
    if (handle === null || bounds === null || geometryStatus === "loading" || fittedRef.current === fitKey) return;
    handle.fit(bounds, fittedRef.current !== null);
    fittedRef.current = fitKey;
  }, [handle, bounds, geometryStatus, fitKey]);

  const selected = pack.pois.find((poi) => poi.id === selectedPoiId) ?? null;
  useEffect(() => {
    if (handle === null) return;
    handle.raise(selected?.id ?? null);
    if (selected !== null) handle.reveal(selected.coordinates);
  }, [handle, selected]);

  const [labels, setLabels] = useState(NO_LABELS);
  useEffect(() => {
    if (handle === null) return;
    return handle.watchView(({ size, project }) => setLabels(placeLabels(shown, selectedPoiId, size, project)));
  }, [handle, shown, selectedPoiId]);

  const demo = pack.version.startsWith("demo");
  const edgeIdsWithoutLine = useMemo(
    () => new Set(planLines.missing.map((leg) => leg.edge.id)),
    [planLines],
  );
  const text = <RouteText pack={pack} itinerary={itinerary} edgeIdsWithoutLine={edgeIdsWithoutLine} />;
  const failed = status === "failed";
  const days = (itinerary?.days ?? []).filter((planDay) => planDay.distanceM > 0).map((planDay) => planDay.day);

  return (
    <section aria-label={label} className={cx("flex min-w-0 flex-col gap-3", className)}>
      {/* Kept in the DOM while failed, so a retry has a container to start in. */}
      <div
        hidden={failed}
        className="relative min-h-72 flex-1 overflow-hidden rounded-card border border-line bg-ground"
      >
        {/* MapLibre's CSS sets `position: relative` on its container, so this wrapper gives the size;
            `isolate` keeps raised markers below the controls. */}
        <div className="absolute inset-0 isolate">
          <div ref={containerRef} className="h-full w-full" />
        </div>
        {status === "starting" ? (
          <p role="status" className="absolute inset-0 grid place-items-center bg-ground text-mute">
            {t.loading}
          </p>
        ) : null}
        {demo ? <DemoBadge className="pointer-events-none absolute top-2 left-2" /> : null}
        <MapControls
          disabled={status !== "ready"}
          fitLabel={plan === null ? t.fitRegion : t.fitPlan}
          onZoom={(step) => handle?.zoom(step)}
          onFit={() => {
            if (bounds !== null) handle?.fit(bounds, true);
          }}
        />
        <MapAttribution className="absolute right-0 bottom-0 max-w-full rounded-tl-control bg-ground/90 px-2 py-0.5 text-xs text-mute" />
      </div>

      {handle === null
        ? null
        : shown.map((marker) => {
            const host = handle.hosts.get(marker.id);
            if (host === undefined) return null;
            return createPortal(
              <PlaceMarker
                marker={marker}
                day={markerDay(marker.days, day)}
                selected={marker.id === selectedPoiId}
                labelSide={labels.get(marker.id)}
                onSelect={onSelectPoi}
                onFocus={() => handle.reveal(marker.coordinates)}
              />,
              host,
              marker.id,
            );
          })}

      {failed ? (
        <Card className="flex flex-col items-start gap-4">
          <p role="status">{textAlternative === "own" ? t.failed : t.failedExternal}</p>
          <Button variant="secondary" onClick={retry}>
            {t.retry}
          </Button>
          {demo ? <DemoBadge className="inline-block" /> : null}
          {textAlternative === "own" ? text : null}
          <MapAttribution className="text-xs text-mute" />
        </Card>
      ) : (
        <>
          <MapLegend
            kinds={KINDS.filter((kind) => shown.some((marker) => marker.kind === kind))}
            days={days}
          />
          <Notes>
            {geometryStatus === "ready" ? <li>{t.simplified}</li> : null}
            {geometryStatus === "loading" ? <li>{t.geometryLoading}</li> : null}
            {geometryStatus === "none" ? <li className="text-warn">{t.geometryNone}</li> : null}
            {geometryStatus === "error" ? (
              <li className="flex flex-wrap items-center gap-x-3 text-warn">
                {t.geometryFailed}
                <Button variant="quiet" onClick={retryGeometry}>
                  {t.retry}
                </Button>
              </li>
            ) : null}
            {network.missing.length > 0 ? <li className="text-warn">{t.roadsWithoutLine(network.missing.length)}</li> : null}
            {planLines.missing.length > 0 ? (
              <li className="text-warn">{t.legsWithoutLine(planLines.missing.length)}</li>
            ) : null}
          </Notes>
          {textAlternative === "own" ? (
            <details className="rounded-card border border-line bg-surface">
              <summary className="min-h-11 cursor-pointer px-4 py-2.5 font-medium">{t.asList}</summary>
              <div className="border-t border-line p-4">{text}</div>
            </details>
          ) : null}
        </>
      )}
      {itinerary !== null && itinerary.unknownEdgeIds.length > 0 ? (
        <p className="text-sm text-warn">{t.unknownLegs(itinerary.unknownEdgeIds.length)}</p>
      ) : null}
    </section>
  );
}

/** A place can be on several days: the one in focus wins, otherwise the first. */
function markerDay(days: readonly number[], focus: number | null): number | null {
  if (focus !== null) return days.includes(focus) ? focus : null;
  return days[0] ?? null;
}

function Notes({ children }: { children: ReactNode }) {
  return <ul className="flex flex-col gap-1 text-sm text-mute">{children}</ul>;
}
