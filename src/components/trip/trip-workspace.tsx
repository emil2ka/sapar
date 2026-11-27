"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AssistantSheet } from "@/components/assistant/assistant-sheet";
import { glassRef } from "@/components/glass/glass-registry";
import { DepartureCard } from "@/components/resilience/departure-card";
import { departureView, plannedDarkLegs, upcoming, type PlannedDarkLeg } from "@/components/resilience/departure";
import { PLAN_B_HEADING_ID, PlanBPanel } from "@/components/resilience/plan-b-panel";
import { phaseAt, REGION_CENTRE } from "@/components/scene/phase";
import { usePackGeometry } from "@/components/map/use-pack-geometry";
import { useScene } from "@/components/scene/scene-layer";
import { useSky } from "@/components/scene/sky-choice";
import type { SceneRoute } from "@/components/scene/scene-route";
import { useChrome } from "@/components/shell/use-chrome";
import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { sunTimes, tripDate } from "@/domain/daylight";
import type { Expense, RegionPack, Trip } from "@/domain/types";
import { formatClock, formatDistance, formatKzt } from "@/i18n/format";
import { assistantMessages } from "@/i18n/assistant";
import { placeForms } from "@/i18n/place-forms";
import { formatTripDate, tripMessages } from "@/i18n/trip";
import { tripScreenMessages } from "@/i18n/trip-screen";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { BudgetPanel } from "./budget-panel";
import { DayTimeline, stopElementId } from "./day-timeline";
import { EventList } from "./event-list";
import { EXPENSES_HEADING_ID, ExpensesPanel, type ExpenseDraft } from "./expenses-panel";
import { Notice, type NoticeState } from "./notice";
import { NowCard } from "./now-card";
import { placeNames } from "./place-names";
import { PlanWarnings } from "./plan-warnings";
import { ReplanSheet } from "./replan-sheet";
import { Revisions } from "./revisions";
import { StorageNote } from "./storage-note";
import { SunArc } from "./sun-arc";
import { heroView } from "./trip-hero";
import { TripSheet } from "./trip-sheet";
import { TripTop } from "./trip-top";
import { addExpense, markSkipped, markVisited, removeExpense, restoreExpense, setPosition, undoMark, type TripAction } from "./trip-actions";
import { runTripAction, type CommandResult } from "./trip-commands";
import { TripMapSlot } from "./trip-map-slot";
import { buildTimeline, currentOrNextIndex, isOvernight, stopStates, type StopState, type TimelineDay } from "./trip-progress";
import { activeEvents, EMPTY_DRAFT, type ReplanDraft } from "./trip-replan";
import { tripRepository } from "./trip-repository";
import { newId, useNow } from "./use-trip";

type TripWorkspaceProps = {
  trip: Trip;
  pack: RegionPack;
  sheetOpen: boolean;
  onOpenSheet: () => void;
  onCloseSheet: () => void;
};

export function TripWorkspace({ trip, pack, sheetOpen, onOpenSheet, onCloseSheet }: TripWorkspaceProps) {
  const t = useMessages(tripMessages);
  const screen = useMessages(tripScreenMessages);
  const locale = useLocale();
  const now = useNow();
  const [expanded, setExpanded] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const assistant = useMessages(assistantMessages);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [selectedPoiId, setSelectedPoiId] = useState<string | null>(null);
  const [sheetDraft, setSheetDraft] = useState<ReplanDraft>(EMPTY_DRAFT);

  const nameOf = useMemo(() => placeNames(pack), [pack]);
  const states = useMemo(() => stopStates(trip, pack), [trip, pack]);
  const days = useMemo(() => buildTimeline(trip.activePlan, trip.input, pack), [trip, pack]);
  const darkLegs = useMemo(() => plannedDarkLegs(trip.activePlan, trip.input, pack, upcoming(trip, pack)), [trip, pack]);
  const events = activeEvents(pack.events, now);
  const samePack = trip.activePlan.packVersion === pack.version;
  const departure = useMemo(() => departureView(trip, pack, now), [trip, pack, now]);
  const hero = heroView(departure, nameOf, (id) => placeForms(id, locale)?.from ?? null, screen, locale);
  const day = departure.kind === "ready" ? departure.day : trip.currentDay;
  const date = tripDate(trip.input.startDate, day);
  const at = pack.pois.find((poi) => poi.id === trip.currentPoiId)?.coordinates ?? REGION_CENTRE;
  const clock = departure.kind === "ready" ? departure.reference.minute : trip.currentMinute;
  // The light of the trip's own clock, unless one is chosen by hand.
  const phase = useSky(phaseAt(date, clock, at));

  // Today's road and stops, painted into the scene as on the mockups; the current place gets the dot.
  const { geometry } = usePackGeometry(pack.geometryAssetUrl, pack.version);
  const sceneRoute = useMemo<SceneRoute | null>(() => {
    const today = days.find((item) => item.day === day);
    if (!today || !geometry) return null;
    const legs = [...today.stops.map((item) => item.leg), today.finish?.leg ?? null];
    const lines = legs.flatMap((leg) => {
      const line = leg?.edge ? geometry.lines.get(leg.edge.geometryId) : undefined;
      return line ? [line] : [];
    });
    const ids = [today.startPoiId, ...today.stops.filter((item) => item.stop.status !== "skipped").map((item) => item.stop.poiId)];
    if (today.finish) ids.push(today.finish.poiId);
    const stops = [...new Set(ids)].flatMap((id) => {
      const poi = pack.pois.find((item) => item.id === id);
      return poi ? [{ at: poi.coordinates, name: placeForms(id, locale)?.short ?? poi.name, current: id === trip.currentPoiId }] : [];
    });
    return lines.length > 0 ? { lines, stops } : null;
  }, [days, day, geometry, pack, trip.currentPoiId, locale]);

  useScene({ scene: "road", phase, route: sceneRoute, candidates: SCENES });

  // This screen draws its own top line; the header of the app steps aside on a phone.
  useChrome("bare");

  const openedFromPlanB = useRef(false);
  const accepted = useRef(false);

  const openSheet = (draft: ReplanDraft, fromPlanB = false) => {
    openedFromPlanB.current = fromPlanB;
    accepted.current = false;
    setSheetDraft(draft);
    onOpenSheet();
  };

  // The dialog gives focus back to the row that opened it; after accepting, that row is about to go away.
  useEffect(() => {
    if (sheetOpen || !openedFromPlanB.current) return;
    openedFromPlanB.current = false;
    if (accepted.current) document.getElementById(PLAN_B_HEADING_ID)?.focus();
  }, [sheetOpen]);

  const settle = (result: CommandResult, done: NoticeState, focusId?: string): boolean => {
    if (!result.ok) {
      const stale = result.code === "not_markable" || result.code === "not_undoable" || result.code === "stale_revision";
      setNotice({ text: stale ? t.noticeNotAllowed : t.noticeStorage, tone: "error" });
      return false;
    }
    setNotice(done);
    // The pressed button may be gone; keep keyboard and screen reader users in place.
    if (focusId) document.getElementById(focusId)?.focus();
    return true;
  };

  const run = async (action: TripAction, done: NoticeState, focusId?: string) =>
    settle(await runTripAction(tripRepository, trip.id, action), done, focusId);

  const visit = (index: number, focusId: string) => {
    const stop = trip.activePlan.stops[index];
    const text = isOvernight(stop, pack) ? t.noticeNight(stop.day + 1) : t.noticeVisited(nameOf(stop.poiId));
    const at = new Date().toISOString();
    void run((current) => markVisited(current, index, pack, at), { text, tone: "ok" }, focusId);
  };
  const skip = (index: number, focusId: string) => {
    const at = new Date().toISOString();
    void run(
      (current) => markSkipped(current, index, pack, at),
      { text: t.noticeSkipped(nameOf(trip.activePlan.stops[index].poiId)), tone: "ok" },
      focusId,
    );
  };
  const undo = (index: number) => {
    const at = new Date().toISOString();
    void run(
      (current) => undoMark(current, index, pack, at),
      { text: t.noticeUndone(nameOf(trip.activePlan.stops[index].poiId)), tone: "ok" },
      stopElementId(index),
    );
  };

  const setHere = (position: { currentPoiId: string; currentDay: number; currentMinute: number }) => {
    const at = new Date().toISOString();
    return run((current) => setPosition(current, position, pack, at), { text: t.noticePosition(nameOf(position.currentPoiId)), tone: "ok" });
  };

  const showPlanB = () => {
    setExpanded(true);
    window.setTimeout(() => {
      const heading = document.getElementById(PLAN_B_HEADING_ID);
      heading?.scrollIntoView({ block: "start", behavior: "smooth" });
      heading?.focus({ preventScroll: true });
    }, 480);
  };

  const saveExpense = async (draft: ExpenseDraft): Promise<boolean> => {
    const id = newId();
    const at = new Date().toISOString();
    const result = await runTripAction(
      tripRepository,
      trip.id,
      (current) => addExpense(current, { id, ...draft }, at),
      (next) => tripRepository.addExpense(next, expenseOf(next, id)),
    );
    return settle(result, { text: t.expenseAdded(formatKzt(draft.amountKzt)), tone: "ok" });
  };

  const bringBack = async (expense: Expense) => {
    const at = new Date().toISOString();
    const result = await runTripAction(
      tripRepository,
      trip.id,
      (current) => restoreExpense(current, expense, at),
      (next) => tripRepository.addExpense(next, expense),
    );
    settle(result, { text: t.expenseAdded(formatKzt(expense.amountKzt)), tone: "ok" }, EXPENSES_HEADING_ID);
  };

  const deleteExpense = async (expense: Expense) => {
    const at = new Date().toISOString();
    const result = await runTripAction(
      tripRepository,
      trip.id,
      (current) => removeExpense(current, expense.id, at),
      (next) => tripRepository.removeExpense(next, expense.id),
    );
    settle(
      result,
      {
        text: t.expenseDeleted(formatKzt(expense.amountKzt)),
        tone: "ok",
        action: { label: t.restore, run: () => void bringBack(expense) },
      },
      EXPENSES_HEADING_ID,
    );
  };

  const { input } = trip;
  const index = currentOrNextIndex(states);
  const stop = index === -1 ? null : trip.activePlan.stops[index];
  const here = index !== -1 && states[index] === "here";
  const overnight = stop !== null && isOvernight(stop, pack);
  const primary = stop === null ? null : here ? (overnight ? t.slept(stop.day + 1) : screen.leave) : screen.arrived;
  const onPrimary = () => {
    if (stop === null) return;
    if (here) visit(index, "trip-now");
    else void setHere({ currentPoiId: stop.poiId, currentDay: stop.day, currentMinute: Math.max(clock, trip.currentMinute) });
  };
  const sun = departure.kind === "ready" ? sunTimes(date, at) : null;

  const top = (
    <>
      {sun && departure.kind === "ready" ? (
        <SunArc sunriseMin={sun.sunriseMin} sunsetMin={sun.sunsetMin} nowMin={departure.reference.minute} endMin={departure.lastLeg.arrivalMin} />
      ) : null}
      <UpcomingRows days={days} day={day} states={states} nameOf={nameOf} darkLegs={darkLegs} overnight={screen.overnight} darkText={screen.darkMinutes} locale={locale} />
      <div className="mt-3 flex gap-2.5">
        {primary ? (
          <button
            ref={glassRef}
            data-glass="solid"
            type="button"
            onClick={onPrimary}
            aria-label={stop ? t.markAria(primary, nameOf(stop.poiId)) : undefined}
            className="glass min-h-[3.125rem] min-w-0 flex-1 rounded-full px-4 text-[1.0625rem] font-semibold"
          >
            {primary}
          </button>
        ) : null}
        <button
          ref={glassRef}
          data-glass="ghost"
          type="button"
          onClick={showPlanB}
          className={cx("glass min-h-[3.125rem] rounded-full px-5 text-base font-medium", primary ? "w-28" : "flex-1")}
        >
          {screen.planB}
        </button>
        {/* In the same row: one more line would raise the sheet into the plate under the big time. */}
        <button
          ref={glassRef}
          data-glass="ghost"
          type="button"
          aria-label={assistant.open}
          title={assistant.open}
          onClick={() => setAssistantOpen(true)}
          className="glass press grid size-[3.125rem] shrink-0 place-items-center rounded-full"
        >
          <Icon name="spark" className="size-6 text-accent" />
        </button>
      </div>
    </>
  );

  return (
    <>
      <TripTop
        dayLine={screen.dayOf(day, input.days)}
        dateLine={formatTripDate(input.startDate, day, locale)}
        hero={hero}
        covered={expanded}
      />

      <TripSheet expanded={expanded} onExpandedChange={setExpanded} top={top}>
        <div className="px-2 pt-2">
          <h1 className="text-2xl font-light tracking-tight text-balance">{t.route(nameOf(input.startId), nameOf(input.endId))}</h1>
          <p className="mt-1 text-sm text-mute">
            {formatTripDate(input.startDate, 1, locale)}, {t.days(input.days)}, {t.people(input.people)}. {t.revision(trip.activePlan.revision)}.
          </p>
        </div>
        <StorageNote />
        {samePack ? null : (
          <Card className="border border-warn">
            <p>{t.packMismatch}</p>
          </Card>
        )}
        {events.length > 0 ? (
          <Card className="border border-warn">
            <h2 className="mb-3 text-lg font-semibold">{t.eventsTitle}</h2>
            <EventList events={events} nameOf={nameOf} />
          </Card>
        ) : null}
        <DepartureCard trip={trip} pack={pack} now={now} nameOf={nameOf} />
        <NowCard
          trip={trip}
          pack={pack}
          states={states}
          days={days}
          nameOf={nameOf}
          canRecompute={samePack}
          onVisited={(i) => visit(i, "trip-now")}
          onSkipped={(i) => skip(i, "trip-now")}
          onPosition={setHere}
          onRecompute={() => openSheet(EMPTY_DRAFT)}
        />
        <PlanBPanel
          trip={trip}
          pack={pack}
          now={now}
          nameOf={nameOf}
          canRecompute={samePack}
          onOpen={(draft) => openSheet(draft, true)}
          onRecompute={() => openSheet(EMPTY_DRAFT)}
        />
        <TripMapSlot pack={pack} plan={trip.activePlan} selectedPoiId={selectedPoiId} onSelectPoi={setSelectedPoiId} day={trip.currentDay} startDate={input.startDate} />
        <DayTimeline
          trip={trip}
          pack={pack}
          days={days}
          states={states}
          nameOf={nameOf}
          selectedPoiId={selectedPoiId}
          onSelectPoi={setSelectedPoiId}
          onVisited={(i) => visit(i, stopElementId(i))}
          onSkipped={(i) => skip(i, stopElementId(i))}
          onUndo={undo}
          darkLegs={darkLegs}
        />
        <BudgetPanel trip={trip} />
        <ExpensesPanel trip={trip} onAdd={saveExpense} onRemove={(expense) => void deleteExpense(expense)} />
        <PlanWarnings codes={trip.activePlan.warnings} nameOf={nameOf} />
        <Revisions trip={trip} pack={pack} nameOf={nameOf} />
      </TripSheet>

      <Notice notice={notice} onClose={() => setNotice(null)} />
      {assistantOpen && samePack ? (
        <AssistantSheet
          trip={trip}
          pack={pack}
          nameOf={nameOf}
          onClose={() => setAssistantOpen(false)}
          onReplan={(draft) => {
            setAssistantOpen(false);
            openSheet(draft);
          }}
          onDeadline={() => {
            setAssistantOpen(false);
            showPlanB();
          }}
        />
      ) : null}
      {sheetOpen && samePack ? (
        <ReplanSheet
          trip={trip}
          pack={pack}
          nameOf={nameOf}
          initialDraft={sheetDraft}
          onClose={onCloseSheet}
          onAccepted={(next) => {
            accepted.current = true;
            setSheetDraft(EMPTY_DRAFT); // "forward" must not ask the answered question again
            setNotice({ text: t.noticeAccepted(next.activePlan.revision), tone: "ok" });
            onCloseSheet();
          }}
        />
      ) : null}
    </>
  );
}

/** Scenes the trip can be shown on; the one with most of today's road in sight wins. */
const SCENES = ["road", "region"] as const;

type UpcomingRowsProps = {
  days: readonly TimelineDay[];
  day: number;
  states: readonly StopState[];
  nameOf: (id: string) => string;
  darkLegs: readonly PlannedDarkLeg[];
  overnight: (place: string) => string;
  darkText: (minutes: number) => string;
  locale: ReturnType<typeof useLocale>;
};

/** The next three stops of the day; a drive that ends after sunset is lavender. */
function UpcomingRows({ days, day, states, nameOf, darkLegs, overnight, darkText, locale }: UpcomingRowsProps) {
  const today = days.find((item) => item.day === day);
  if (!today) return null;
  const rows = today.stops
    .filter((item) => states[item.index] === "here" || states[item.index] === "next" || states[item.index] === "ahead")
    .map((item) => ({
      key: `s${item.index}`,
      time: item.stop.arrivalMinute,
      name: item.overnight ? overnight(nameOf(item.stop.poiId)) : nameOf(item.stop.poiId),
      distance: item.leg?.edge?.distanceM ?? null,
      dark: darkLegs.find((leg) => leg.day === day && leg.stopIndex === item.index)?.afterSunsetMin ?? 0,
    }));
  if (today.finish && today.finish.arrivalMinute !== null) {
    rows.push({
      key: "finish",
      time: today.finish.arrivalMinute,
      name: nameOf(today.finish.poiId),
      distance: today.finish.leg?.edge?.distanceM ?? null,
      dark: darkLegs.find((leg) => leg.day === day && leg.stopIndex === null)?.afterSunsetMin ?? 0,
    });
  }
  if (rows.length === 0) return null;
  return (
    <ol className="mt-1">
      {rows.slice(0, 3).map((row, i, shown) => (
        <li
          key={row.key}
          className={cx(
            "grid min-h-[2.625rem] grid-cols-[4.25rem_minmax(0,1fr)_auto] items-center gap-2",
            i < shown.length - 1 ? "border-b border-ink/18" : null,
            row.dark > 0 ? "text-night" : null,
          )}
        >
          <span className="figure-sm text-xl">{formatClock(row.time)}</span>
          <span className="truncate font-medium">{row.name}</span>
          <span className={cx("text-sm", row.dark > 0 ? null : "text-mute")}>
            {row.dark > 0 ? darkText(row.dark) : row.distance === null ? null : formatDistance(row.distance, locale)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function expenseOf(trip: Trip, id: string): Expense {
  const expense = trip.expenses.find((row) => row.id === id);
  if (!expense) throw new Error("expense missing from its own trip");
  return expense;
}
