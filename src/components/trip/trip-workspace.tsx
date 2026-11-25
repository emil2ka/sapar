"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DepartureCard } from "@/components/resilience/departure-card";
import { plannedDarkLegs, upcoming } from "@/components/resilience/departure";
import { PLAN_B_HEADING_ID, PlanBPanel } from "@/components/resilience/plan-b-panel";
import { Page } from "@/components/ui/page";
import { Card } from "@/components/ui/card";
import type { Expense, RegionPack, Trip } from "@/domain/types";
import { formatKzt } from "@/i18n/format";
import { formatTripDate, tripMessages } from "@/i18n/trip";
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
import { addExpense, markSkipped, markVisited, removeExpense, restoreExpense, setPosition, undoMark, type TripAction } from "./trip-actions";
import { runTripAction, type CommandResult } from "./trip-commands";
import { TripMapSlot } from "./trip-map-slot";
import { buildTimeline, isOvernight, stopStates } from "./trip-progress";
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
  const locale = useLocale();
  const now = useNow();
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [selectedPoiId, setSelectedPoiId] = useState<string | null>(null);
  const [sheetDraft, setSheetDraft] = useState<ReplanDraft>(EMPTY_DRAFT);

  const nameOf = useMemo(() => placeNames(pack), [pack]);
  const states = useMemo(() => stopStates(trip, pack), [trip, pack]);
  const days = useMemo(() => buildTimeline(trip.activePlan, trip.input, pack), [trip, pack]);
  const darkLegs = useMemo(() => plannedDarkLegs(trip.activePlan, trip.input, pack, upcoming(trip, pack)), [trip, pack]);
  const events = activeEvents(pack.events, now);
  const samePack = trip.activePlan.packVersion === pack.version;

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
  return (
    <Page title={t.route(nameOf(input.startId), nameOf(input.endId))}>
      <p className="-mt-4 text-mute">
        {formatTripDate(input.startDate, 1, locale)}, {t.days(input.days)}, {t.people(input.people)}. {t.revision(trip.activePlan.revision)}.
      </p>
      <div className="mt-6 space-y-4">
        <StorageNote />
        {samePack ? null : (
          <Card className="border-warn">
            <p>{t.packMismatch}</p>
          </Card>
        )}
        {events.length > 0 ? (
          <Card className="border-warn">
            <h2 className="mb-3 text-lg font-semibold">{t.eventsTitle}</h2>
            <EventList events={events} nameOf={nameOf} />
          </Card>
        ) : null}
      </div>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-6">
        <div className="min-w-0 space-y-4 lg:order-2">
          <DepartureCard trip={trip} pack={pack} now={now} nameOf={nameOf} />
          <NowCard
            trip={trip}
            pack={pack}
            states={states}
            days={days}
            nameOf={nameOf}
            canRecompute={samePack}
            onVisited={(index) => visit(index, "trip-now")}
            onSkipped={(index) => skip(index, "trip-now")}
            onPosition={(position) => {
              const at = new Date().toISOString();
              return run((current) => setPosition(current, position, pack, at), {
                text: t.noticePosition(nameOf(position.currentPoiId)),
                tone: "ok",
              });
            }}
            onRecompute={() => openSheet(EMPTY_DRAFT)}
          />
          <TripMapSlot
            pack={pack}
            plan={trip.activePlan}
            selectedPoiId={selectedPoiId}
            onSelectPoi={setSelectedPoiId}
            day={trip.currentDay}
          />
        </div>
        <div className="min-w-0 space-y-4 lg:order-1">
          <DayTimeline
            trip={trip}
            pack={pack}
            days={days}
            states={states}
            nameOf={nameOf}
            selectedPoiId={selectedPoiId}
            onSelectPoi={setSelectedPoiId}
            onVisited={(index) => visit(index, stopElementId(index))}
            onSkipped={(index) => skip(index, stopElementId(index))}
            onUndo={undo}
            darkLegs={darkLegs}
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
          <BudgetPanel trip={trip} />
          <ExpensesPanel trip={trip} onAdd={saveExpense} onRemove={(expense) => void deleteExpense(expense)} />
          <PlanWarnings codes={trip.activePlan.warnings} nameOf={nameOf} />
          <Revisions trip={trip} pack={pack} nameOf={nameOf} />
        </div>
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} />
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
    </Page>
  );
}

function expenseOf(trip: Trip, id: string): Expense {
  const expense = trip.expenses.find((row) => row.id === id);
  if (!expense) throw new Error("expense missing from its own trip");
  return expense;
}
