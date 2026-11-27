"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import type { Plan, RegionPack } from "@/domain/types";
import { mapMessages } from "@/i18n/map";
import { useMessages } from "@/i18n/use-locale";
import { prefersReducedMotion, type CameraView } from "./camera";
import { almatyToday, carAt, createClock, type Moment } from "./clock";
import { buildItinerary } from "./itinerary";
import { DemoBadge, MapAttribution, MapControls, MapLegend, ModeSwitch, type MapMode } from "./map-overlay";
import { PlaceMarkers } from "./place-markers";
import { placeMarkers, type PlaceKind } from "./places";
import {
  arcRoads,
  EMPTY_NETWORK,
  EMPTY_PLAN_ROADS,
  focusBounds,
  networkRoads,
  planRoads,
  type GeometryIndex,
  type RoadLayers,
} from "./roads";
import { RouteText } from "./route-text";
import { tourSteps, type TourStep } from "./scene/flight";
import { buildSchedule, type Drive } from "./scene/schedule";
import type { TourInfo } from "./scene/scene";
import { addDays, sunTimes } from "./scene/sun";
import { TimeBar } from "./time-bar";
import { TourCard } from "./tour-card";
import { useMap } from "./use-map";
import { usePackGeometry } from "./use-pack-geometry";
import { useScene } from "./use-scene";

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
  /** First day of the trip (`TripInput.startDate`), for the sun. Without it: today. */
  startDate?: string;
  /** View the map opens with when the person has not chosen one before. */
  initialMode?: MapMode;
  /** false = no time slider and no fly-through under the map. */
  timeControls?: boolean;
};

const KINDS: readonly PlaceKind[] = ["attraction", "base", "display"];
const NO_LINES: GeometryIndex = new Map();
const NO_DRIVES: readonly Drive[] = [];
const NO_STEPS: readonly TourStep[] = [];
const MODE_KEY = "sapar.map.view";
/** Late morning: the sun is up everywhere and still low enough to shape the relief. */
const OPENING_MINUTE = 11 * 60;
const REGION_CENTRE: [number, number] = [78.05, 43.6];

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
  startDate,
  initialMode = "flat",
  timeControls = true,
}: RouteMapProps) {
  const t = useMessages(mapMessages);
  const { status: geometryStatus, geometry, retry: retryGeometry } = usePackGeometry(pack.geometryAssetUrl, pack.version);
  const lines = geometry?.lines ?? null;
  const today = useToday();
  const firstDate = startDate ?? today;
  const reducedMotion = useReducedMotion();

  const itinerary = useMemo(() => (plan === null ? null : buildItinerary(plan, pack.edges, pack.pois)), [plan, pack]);
  const schedule = useMemo(
    () => (itinerary === null || firstDate === null ? [] : buildSchedule({ itinerary, pois: pack.pois, lines: lines ?? NO_LINES, startDate: firstDate })),
    [itinerary, pack, lines, firstDate],
  );
  const drives = useMemo(
    () => (schedule.length === 0 ? NO_DRIVES : schedule.flatMap((item) => item.items.filter((entry): entry is Drive => entry.kind === "drive"))),
    [schedule],
  );
  const network = useMemo(() => {
    if (geometry === null) return { roads: EMPTY_NETWORK, missing: [] };
    const whole = networkRoads(pack.edges, geometry.lines);
    return geometry.arcs === null ? whole : { roads: arcRoads(geometry.arcs), missing: whole.missing };
  }, [pack, geometry]);
  const planLines = useMemo(
    () =>
      lines === null || itinerary === null
        ? { roads: EMPTY_PLAN_ROADS, missing: [] }
        : planRoads(itinerary.legs, lines, day, (leg) => drives[leg]?.dark ?? []),
    [itinerary, lines, day, drives],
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

  // ---- Flat map and 3D view, one WebGL context at a time ----
  const [mode, setMode] = useMode(initialMode);
  const viewRef = useRef<CameraView | null>(null);
  const [tour, setTour] = useState<TourInfo | null>(null);
  // Full screen without the Fullscreen API, which an iPhone does not give to a page: the map box covers
  // the app until closed (button, Esc). The maps follow the size of their box on their own.
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return undefined;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    root.dataset.mapFull = "";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      root.style.overflow = before;
      delete root.dataset.mapFull;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);
  const [clock] = useState(() => createClock({ day: 1, minute: OPENING_MINUTE }));
  const {
    containerRef: sceneRef,
    handle: scene,
    status: sceneStatus,
    progress,
  } = useScene({
    enabled: mode === "relief",
    places: pack.pois,
    roads,
    bounds,
    label,
    help: t.reliefHelp,
    viewRef,
    currentView: () => flat?.view() ?? null,
    onTour: (info) => {
      setTour((before) => (info === null || before === null || info.index !== before.index || info.playing !== before.playing || info.done !== before.done ? info : before));
      if (info !== null) clock.set({ day: info.day, minute: Math.round(info.minute) });
    },
  });
  const reliefReady = mode === "relief" && sceneStatus === "ready";
  const reliefFailed = mode === "relief" && sceneStatus === "failed";
  // The flat map stays on the screen until the 3D view has its first picture, and comes back when that fails.
  const {
    containerRef,
    handle: flat,
    status: flatStatus,
    retry,
  } = useMap({ enabled: !reliefReady, places: pack.pois, roads, bounds, label, viewRef });
  const handle = reliefReady ? scene : flat;
  const status = reliefReady ? "ready" : flatStatus;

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
    if (selected !== null) handle.visit(selected.id);
  }, [handle, selected]);

  // ---- Time of day ----
  const dateOf = useCallback((planDay: number) => (firstDate === null ? null : addDays(firstDate, planDay - 1)), [firstDate]);
  const showMoment = useEffectEvent((moment: Moment) => {
    if (handle === null) return;
    const date = dateOf(moment.day);
    if (date !== null) handle.setTime(date, moment.minute);
    handle.setCar(carAt(schedule.find((item) => item.day === moment.day), moment.minute, lines ?? NO_LINES, pack.pois));
  });
  useEffect(() => {
    showMoment(clock.get());
    return clock.subscribe(() => {
      // The fly-through moves the sun and the car itself, every frame.
      if (tour === null || !tour.playing) showMoment(clock.get());
    });
  }, [clock, handle, schedule, lines, tour]);

  // The day in focus is the day of the clock.
  useEffect(() => {
    if (day === null || clock.get().day === day) return;
    clock.set({ day, minute: clock.get().minute });
  }, [clock, day]);

  const steps = useMemo(() => {
    const inFocus = schedule.filter((item) => day === null || item.day === day);
    return inFocus.length === 0 ? NO_STEPS : tourSteps(inFocus);
  }, [schedule, day]);
  const canTour = lines !== null && steps.some((step) => step.kind === "drive");
  // The fly-through was asked for on the flat map: it starts when the 3D view is there.
  const pendingTour = useRef(false);
  const startTour = () => {
    if (scene !== null && reliefReady) {
      scene.tour.start(steps, lines ?? NO_LINES, new Map(schedule.map((item) => [item.day, item.date])));
      return;
    }
    pendingTour.current = true;
    setMode("relief");
  };
  const beginPending = useEffectEvent(() => {
    if (!pendingTour.current) return;
    pendingTour.current = false;
    startTour();
  });
  useEffect(() => {
    if (reliefReady && scene !== null) beginPending();
  }, [reliefReady, scene]);

  const changeMode = (next: MapMode) => {
    if (next === mode) return;
    pendingTour.current = false;
    setTour(null);
    setMode(next);
  };
  const changeTime = (planDay: number, minute: number) => {
    scene?.tour.stop();
    setTour(null);
    clock.set({ day: planDay, minute });
  };

  const demo = pack.version.startsWith("demo");
  const edgeIdsWithoutLine = useMemo(
    () => new Set(planLines.missing.map((leg) => leg.edge.id)),
    [planLines],
  );
  const text = <RouteText pack={pack} itinerary={itinerary} edgeIdsWithoutLine={edgeIdsWithoutLine} drives={drives} />;
  const failed = status === "failed";
  const tourCard =
    tour !== null && reliefReady && scene !== null ? (
      <TourCard
        info={tour}
        steps={steps}
        pois={pack.pois}
        clock={clock}
        reducedMotion={reducedMotion}
        onToggle={scene.tour.toggle}
        onSkip={scene.tour.skip}
        onStop={scene.tour.stop}
      />
    ) : null;
  const days = (itinerary?.days ?? []).filter((planDay) => planDay.distanceM > 0).map((planDay) => planDay.day);
  const anyDark = planLines.roads.features.some((feature) => feature.properties.dark === true);

  return (
    <section aria-label={label} className={cx("flex min-w-0 flex-col gap-3", className)}>
      {/* Kept in the DOM while failed, so a retry has a container to start in. */}
      {expanded ? <div aria-hidden="true" className="fixed inset-x-0 top-0 z-[60] h-[env(safe-area-inset-top)] bg-ground" /> : null}
      <div
        hidden={failed}
        data-map-box={expanded ? "full" : undefined}
        className={cx(
          "overflow-hidden bg-ground",
          expanded
            ? "fixed inset-x-0 top-[env(safe-area-inset-top)] bottom-0 z-[60]"
            : cx("relative flex-1 rounded-card border border-line lg:min-h-[32rem]", mode === "relief" ? "min-h-[26rem]" : "min-h-[22rem]"),
        )}
      >
        {/* MapLibre's CSS sets `position: relative` on its container, so this wrapper gives the size;
            `isolate` keeps raised markers below the controls. */}
        <div className={cx("absolute inset-0 isolate", reliefReady && "invisible")}>
          <div ref={containerRef} className="h-full w-full" />
        </div>
        <div ref={sceneRef} className={cx("absolute inset-0 isolate", !reliefReady && "invisible")} />
        {status === "starting" && !reliefReady ? (
          <p role="status" className="absolute inset-0 grid place-items-center bg-ground text-mute">
            {t.loading}
          </p>
        ) : null}
        <div className="pointer-events-none absolute top-2 left-2 flex flex-col items-start gap-2">
          <div className="pointer-events-auto">
            <ModeSwitch mode={mode} onChange={changeMode} />
          </div>
          {demo ? <DemoBadge className="" /> : null}
          {mode === "relief" && sceneStatus === "loading" ? (
            <p role="status" className="rounded-control bg-ground px-2.5 py-1 text-sm text-ink tabular-nums">
              {t.reliefLoading(progress)}
            </p>
          ) : null}
        </div>
        <MapControls
          disabled={status !== "ready"}
          expanded={expanded}
          onExpand={() => setExpanded((open) => !open)}
          fitLabel={plan === null ? t.fitRegion : t.fitPlan}
          onZoom={(step) => handle?.zoom(step)}
          onFit={() => {
            if (bounds !== null) handle?.fit(bounds, true);
          }}
          {...(reliefReady && scene !== null
            ? {
                onNorth: () => scene.rotate(-scene.view().bearing),
                onTilt: (degrees: number) => scene.tilt(degrees),
              }
            : {})}
        />
        {tourCard === null ? null : <div className="absolute bottom-3 left-3 hidden w-96 sm:block">{tourCard}</div>}
        <MapAttribution className="absolute right-0 bottom-0 max-w-full rounded-tl-control bg-ground/90 px-2 py-0.5 text-xs text-mute" />
      </div>

      {/* On a phone the card would cover the picture, so it stands under it. */}
      {tourCard === null ? null : <div className="sm:hidden">{tourCard}</div>}

      {handle === null ? null : (
        <PlaceMarkers handle={handle} markers={shown} selectedId={selectedPoiId} day={day} onSelect={onSelectPoi} />
      )}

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
          {reliefFailed ? (
            <p role="status" className="text-sm text-warn">
              {t.reliefFailed}
            </p>
          ) : null}
          {timeControls && firstDate !== null ? (
            <TimeBar
              clock={clock}
              days={day === null ? schedule : schedule.filter((item) => item.day === day)}
              today={sunOf(firstDate)}
              pois={pack.pois}
              dayLocked={day !== null}
              onChange={changeTime}
              action={
                canTour && tour === null ? (
                  <Button onClick={startTour} disabled={reliefFailed}>
                    {t.tour}
                  </Button>
                ) : null
              }
            />
          ) : null}
          <MapLegend
            kinds={KINDS.filter((kind) => shown.some((marker) => marker.kind === kind))}
            days={days}
            dark={anyDark}
          />
          <Notes>
            {reliefReady ? <li>{t.reliefNote}</li> : null}
            {geometryStatus === "ready" ? <li>{geometry?.arcs === null ? t.simplified : t.notNavigation}</li> : null}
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

function sunOf(date: string) {
  const { sunriseMin, sunsetMin } = sunTimes(date, REGION_CENTRE);
  return { sunrise: sunriseMin, sunset: sunsetMin };
}

const subscribeNever = () => () => {};

/** Today in Almaty; null while the page is prerendered, where the date would be the date of the build. */
function useToday(): string | null {
  return useSyncExternalStore(
    subscribeNever,
    () => almatyToday(new Date()),
    () => null,
  );
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia("(prefers-reduced-motion: reduce)");
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    prefersReducedMotion,
    () => false,
  );
}

const modeListeners = new Set<() => void>();
let chosenMode: MapMode | null | undefined;

function readMode(): MapMode | null {
  if (chosenMode !== undefined) return chosenMode;
  chosenMode = null;
  try {
    const stored = window.localStorage.getItem(MODE_KEY);
    if (stored === "flat" || stored === "relief") chosenMode = stored;
  } catch {
    // Storage can be blocked; the choice then lives until the page is closed.
  }
  return chosenMode;
}

/** The person's choice, shared by all maps of the app. */
function useMode(initial: MapMode): [MapMode, (mode: MapMode) => void] {
  const chosen = useSyncExternalStore(
    (listener) => {
      modeListeners.add(listener);
      return () => modeListeners.delete(listener);
    },
    readMode,
    () => null,
  );
  const set = useCallback((mode: MapMode) => {
    chosenMode = mode;
    try {
      window.localStorage.setItem(MODE_KEY, mode);
    } catch {
      // Not persisted, but applied for this visit.
    }
    for (const listener of modeListeners) listener();
  }, []);
  return [chosen ?? initial, set];
}

function Notes({ children }: { children: ReactNode }) {
  return <ul className="flex flex-col gap-1 text-sm text-mute">{children}</ul>;
}

