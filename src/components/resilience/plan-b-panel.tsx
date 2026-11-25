"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import type { RegionPack, Trip } from "@/domain/types";
import { formatKztDelta } from "@/i18n/format";
import { resilienceMessages, type ResilienceMessages } from "@/i18n/resilience";
import { formatDurationDelta } from "@/i18n/trip";
import { useLocale, useMessages } from "@/i18n/use-locale";
import type { ReplanDraft } from "@/components/trip/trip-replan";
import type { ContingencyInput } from "./contingency-job";
import { planBView, type PlanBRow, type PlanBView } from "./contingency-view";
import { isFinished } from "./departure";
import { contingencyStepCount } from "./engine/resilience";
import { StateMark, type MarkState } from "./state-mark";
import { useContingencies } from "./use-contingencies";

type PlanBPanelProps = {
  trip: Trip;
  pack: RegionPack;
  now: string;
  nameOf: (id: string) => string;
  /** False when the plan belongs to another version of the pack. */
  canRecompute: boolean;
  /** Opens the recompute sheet with this question already asked. */
  onOpen: (draft: ReplanDraft) => void;
  onRecompute: () => void;
};

export const PLAN_B_HEADING_ID = "plan-b";

/** A calculation usually ends before this, and then the panel does not change twice in a blink. */
const SHOW_PROGRESS_AFTER_MS = 400;

export function PlanBPanel({ trip, pack, now, nameOf, canRecompute, onOpen, onRecompute }: PlanBPanelProps) {
  const t = useMessages(resilienceMessages);
  const hasCases = contingencyStepCount(trip, pack) > 0;
  const input = useMemo<ContingencyInput | null>(
    () => (canRecompute && hasCases ? { trip, pack, events: pack.events, now } : null),
    [trip, pack, now, canRecompute, hasCases],
  );
  const { snapshot, session } = useContingencies(input);
  const { status, key, progress, finished } = snapshot;
  const running = status === "running";
  const slow = useDelayed(running, SHOW_PROGRESS_AFTER_MS);

  // The answer belongs to the state it was computed from, also while a newer one is on its way.
  const shown = finished && finished.input.trip.id === trip.id && input ? finished : null;
  const view = useMemo(() => (shown ? planBView(shown.input.trip, shown.input.pack, shown.report) : null), [shown]);
  const current = shown !== null && shown.key === key && status === "ready";
  const empty = !canRecompute ? t.planBPackMismatch : isFinished(trip, pack) ? t.planBFinished : hasCases ? null : t.noneAhead;

  return (
    <section aria-labelledby={PLAN_B_HEADING_ID}>
      <Card>
        {/* Focus lands here when the row that opened the sheet is gone after accepting. */}
        <h2 id={PLAN_B_HEADING_ID} tabIndex={-1} className="text-lg font-semibold outline-none">
          {t.planBTitle}
        </h2>
        {empty ? (
          <p className="mt-2 text-mute">{empty}</p>
        ) : (
          <>
            <p className="mt-1 text-sm text-mute">{t.planBLead}</p>

            {/* Announced when the answer changes, not at every recalculation and not step by step. */}
            <p role="status" className="sr-only">
              {slow ? t.calculating : status === "failed" ? t.failed : view ? announcement(view, t) : ""}
            </p>

            {status === "cancelled" ? (
              <StatusLine text={view ? `${t.cancelled} ${t.staleNote}` : t.cancelled} action={t.calculate} onAction={() => session.restart()} />
            ) : status === "failed" ? (
              <StatusLine text={t.failed} action={t.retry} onAction={() => session.restart()} tone="danger" />
            ) : !current && (slow || !view) ? (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <p className="min-w-0 flex-1 basis-40 tabular-nums">
                    {t.calculating} {progress ? t.progress(progress.done, progress.total) : null}
                  </p>
                  <Button variant="secondary" onClick={() => session.cancel()}>
                    {t.cancel}
                  </Button>
                </div>
                <progress
                  aria-label={t.progressLabel}
                  value={progress?.done ?? 0}
                  max={Math.max(1, progress?.total ?? 1)}
                  className="block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-raised [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-raised [&::-webkit-progress-value]:bg-accent"
                />
                {view ? <p className="text-sm text-warn">{t.staleNote}</p> : null}
              </div>
            ) : null}

            {view ? <Result view={view} current={current} nameOf={nameOf} t={t} onOpen={onOpen} onRecompute={onRecompute} /> : null}
          </>
        )}
      </Card>
    </section>
  );
}

function StatusLine({ text, action, onAction, tone }: { text: string; action: string; onAction: () => void; tone?: "danger" }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className={cx("min-w-0 flex-1 basis-48", tone === "danger" ? "text-danger" : "text-warn")}>{text}</p>
      <Button variant="secondary" onClick={onAction}>
        {action}
      </Button>
    </div>
  );
}

type ResultProps = {
  view: PlanBView;
  current: boolean;
  nameOf: (id: string) => string;
  t: ResilienceMessages;
  onOpen: (draft: ReplanDraft) => void;
  onRecompute: () => void;
};

function Result({ view, current, nameOf, t, onOpen, onRecompute }: ResultProps) {
  const { places, nights, uncheckedNights } = view.summary;
  return (
    <div className="mt-4 space-y-4">
      <div className="space-y-1">
        {places.total > 0 ? (
          <p aria-hidden="true" className="flex items-start gap-2 text-xl font-semibold">
            <StateMark state={summaryMark(view)} className="mt-0.5 size-6" />
            <span className="min-w-0 text-balance">{t.planBCount(places.withPlanB, places.total)}</span>
          </p>
        ) : null}
        {places.onlyByRelease > 0 ? <p>{t.planBRelease(places.onlyByRelease)}</p> : null}
        {places.roadOnly > 0 ? <p>{t.planBRoadOnly(places.roadOnly)}</p> : null}
        {nights.total > 0 ? <p>{t.nightCount(nights.withPlanB, nights.total)}</p> : null}
        {uncheckedNights.length > 0 ? <p className="text-sm text-mute">{t.nightsUnchecked(uncheckedNights.map(nameOf).join(", "))}</p> : null}
      </div>

      {view.baselineFailed ? (
        <div className="space-y-2">
          <p className="text-warn">{t.baselineFailed}</p>
          <Button variant="secondary" onClick={onRecompute}>
            {t.openRecompute}
          </Button>
        </div>
      ) : view.baselineChanges ? (
        <p className="text-sm text-warn">{t.baselineChanges}</p>
      ) : null}

      <RowList title={t.placesTitle} rows={view.places} current={current} nameOf={nameOf} t={t} onOpen={onOpen} />
      <RowList title={t.nightsTitle} rows={view.nights} current={current} nameOf={nameOf} t={t} onOpen={onOpen} />
    </div>
  );
}

type RowListProps = Omit<ResultProps, "view" | "onRecompute"> & { title: string; rows: readonly PlanBRow[] };

function RowList({ title, rows, ...props }: RowListProps) {
  if (rows.length === 0) return null;
  return (
    <div>
      <h3 className="text-sm text-mute">{title}</h3>
      <ul className="mt-1 divide-y divide-line border-y border-line">
        {rows.map((row) => (
          <li key={`${row.source.kind}-${row.source.poiId}`}>
            <Row row={row} {...props} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ row, current, nameOf, t, onOpen }: Omit<RowListProps, "title" | "rows"> & { row: PlanBRow }) {
  const { source } = row;
  const name = nameOf(source.poiId);
  return (
    <details className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-start gap-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <StateMark state={rowMark(row)} className="mt-0.5 size-5" />
        <span className="flex min-w-0 flex-1 flex-wrap gap-x-3">
          <span className="min-w-0 break-words font-medium">
            {name} <span className="font-normal text-mute">{t.days(source.days)}</span>
          </span>
          <span className="text-mute sm:ml-auto">{outcomeText(row, t)}</span>
        </span>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="mt-1 size-4 shrink-0 text-mute group-open:rotate-90">
          <path d="M9 6l6 6-6 6" />
        </svg>
      </summary>
      <div className="space-y-3 pb-4 pl-8">
        <RowDetail row={row} nameOf={nameOf} t={t} />
        {row.draft ? (
          <div className="space-y-2">
            <Button variant="secondary" disabled={!current} aria-label={t.openAria(name)} onClick={() => row.draft && onOpen(row.draft)}>
              {t.open}
            </Button>
            <p className="text-sm text-mute">{source.kind === "night" ? t.openNightNote : t.openPlaceNote}</p>
          </div>
        ) : null}
      </div>
    </details>
  );
}

function RowDetail({ row, nameOf, t }: { row: PlanBRow; nameOf: (id: string) => string; t: ResilienceMessages }) {
  const locale = useLocale();
  if (row.kind === "none") return <p className="text-mute">{noneText(row, t)}</p>;

  const names = (ids: readonly string[]) => ids.map(nameOf).join(", ");
  const night = (id: string | null) => (id === null ? t.noNight : nameOf(id));
  return (
    <div className="space-y-2">
      {row.source.outcome === "drops_required" ? <p>{t.releaseNote}</p> : null}
      {row.kind === "road_only" ? <p>{t.roadOnlyNote}</p> : row.droppedPoiIds.length === 0 ? <p>{t.detailOnlyThis}</p> : null}
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
        {row.droppedPoiIds.length > 0 ? <Pair label={t.detailDropped} value={names(row.droppedPoiIds)} /> : null}
        {row.addedPoiIds.length > 0 ? <Pair label={t.detailAdded} value={names(row.addedPoiIds)} /> : null}
        {row.movedPoiIds.length > 0 ? <Pair label={t.detailMoved} value={names(row.movedPoiIds)} /> : null}
        {row.nightChanges.length > 0 ? (
          <Pair
            label={t.detailNight}
            value={row.nightChanges.map((change) => t.nightChange(change.day, night(change.before), night(change.after))).join("; ")}
          />
        ) : null}
        {row.delta ? (
          <>
            <Pair label={t.detailCost} value={row.delta.costKzt === 0 ? t.noDelta : formatKztDelta(row.delta.costKzt)} />
            <Pair label={t.detailDrive} value={row.delta.driveMin === 0 ? t.noDelta : formatDurationDelta(row.delta.driveMin, locale)} />
          </>
        ) : null}
        <Pair label={t.detailPlacesAhead} value={String(row.placesAhead)} />
      </dl>
      {row.delta ? null : <p className="text-sm text-warn">{t.deltaUnreliable}</p>}
    </div>
  );
}

function Pair({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-sm text-mute sm:leading-6">{label}</dt>
      <dd className="break-words tabular-nums">{value}</dd>
    </>
  );
}

function announcement(view: PlanBView, t: ResilienceMessages): string {
  const { places, nights } = view.summary;
  return places.total > 0 ? t.planBCount(places.withPlanB, places.total) : t.nightCount(nights.withPlanB, nights.total);
}

function summaryMark(view: PlanBView): MarkState {
  const { places } = view.summary;
  if (places.withPlanB === 0) return "bad";
  return places.withPlanB === places.total && places.onlyByRelease === 0 ? "good" : "caution";
}

function rowMark(row: PlanBRow): MarkState {
  if (row.kind === "none") return "bad";
  return row.kind === "route" && row.source.outcome === "ok" ? "good" : "caution";
}

function outcomeText(row: PlanBRow, t: ResilienceMessages): string {
  if (row.kind === "none") return row.failure === "search_exhausted" ? t.outcomeUnproven : t.outcomeNone;
  if (row.kind === "road_only") return t.outcomeRoadOnly;
  return row.source.outcome === "drops_required" ? t.outcomeRelease : t.outcomeRoute;
}

function noneText(row: PlanBRow, t: ResilienceMessages): string {
  if (row.failure === "search_exhausted") return t.unprovenNote;
  if (row.failure !== "infeasible") return t.failedNote;
  return row.source.required ? t.noneRequiredNote : t.noneNote;
}

/** True once `active` has lasted `delayMs`. */
function useDelayed(active: boolean, delayMs: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setElapsed(true), delayMs);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [active, delayMs]);
  return active && elapsed;
}
