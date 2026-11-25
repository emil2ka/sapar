"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Proposal, ReplanChanges, ReplanResult } from "@/domain/contracts";
import { assumedClosure } from "@/components/resilience/engine/resilience";
import { planner } from "@/domain/planner";
import type { RegionPack, Trip } from "@/domain/types";
import { formatClock } from "@/i18n/format";
import { tripMessages } from "@/i18n/trip";
import { useMessages } from "@/i18n/use-locale";
import { ReplanFailure } from "./replan-failure";
import { REMAINING_FIELD_ID, ReplanForm } from "./replan-form";
import { ReplanPreview } from "./replan-preview";
import { acceptPreview } from "./trip-commands";
import {
  changesFromDraft,
  demoClosures,
  hasChanges,
  reviewProposal,
  unmarkedAttractions,
  type BudgetFieldError,
  type PreviewBase,
  type ReplanDraft,
} from "./trip-replan";
import { tripRepository } from "./trip-repository";

const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

type Preview = { base: PreviewBase; changes: ReplanChanges; result: ReplanResult; withDemoEvents: boolean; assumedNights: readonly string[] };

type ReplanSheetProps = {
  trip: Trip;
  pack: RegionPack;
  nameOf: (id: string) => string;
  /** A plan B opens the sheet with its question; it is answered at once, and accepted only here. */
  initialDraft: ReplanDraft;
  onClose: () => void;
  onAccepted: (trip: Trip) => void;
};

/** "Before and after". Computing only reads the trip; it changes solely through Accept. */
export function ReplanSheet({ trip, pack, nameOf, initialDraft, onClose, onAccepted }: ReplanSheetProps) {
  const t = useMessages(tripMessages);
  const titleId = useId();
  const resultId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<ReplanDraft>(initialDraft);
  const [fieldError, setFieldError] = useState<BudgetFieldError | null>(null);
  const [preview, setPreview] = useState<Preview | null>(() => (asksSomething(initialDraft) ? computePreview(trip, pack, initialDraft) : null));
  const [outcome, setOutcome] = useState<"idle" | "saving" | "stale" | "failed">("idle");

  // A native modal dialog: focus stays inside and returns to the button that opened it.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    if (preview || outcome === "stale") document.getElementById(resultId)?.focus();
  }, [preview, outcome, resultId]);

  const edit = (next: ReplanDraft) => {
    setDraft(next);
    setFieldError(null);
    setPreview(null); // an answer to other conditions must not stay on screen
    setOutcome("idle");
  };

  const compute = () => {
    const changes = changesFromDraft(trip, draft);
    if (!changes.ok) {
      setFieldError(changes.code);
      document.getElementById(REMAINING_FIELD_ID)?.focus();
      return;
    }
    setPreview(computePreview(trip, pack, draft));
    setOutcome("idle");
  };

  const accept = async (current: Preview, proposal: Proposal) => {
    setOutcome("saving");
    const accepted = await acceptPreview(tripRepository, current.base, proposal, new Date().toISOString());
    if (accepted.ok) onAccepted(accepted.trip);
    else setOutcome(accepted.code === "stale" ? "stale" : "failed");
  };

  const proposal = preview?.result.ok ? preview.result.proposal : null;
  const review = preview && proposal ? reviewProposal(preview.base.trip, proposal, pack) : null;
  const canAccept = review !== null && preview !== null && (review.kind !== "same" || hasChanges(preview.changes));
  const dropped = unmarkedAttractions(trip, pack).map((stop) => nameOf(stop.poiId));

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        // The browser may close it by itself; the check skips the close of our own cleanup.
        if (dialogRef.current && !dialogRef.current.open) onClose();
      }}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-none overflow-hidden border-line bg-ground p-0 text-ink backdrop:bg-ground/80 lg:w-[46rem] lg:border-l"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] lg:px-6">
          <h2 id={titleId} className="py-2 text-lg font-semibold">
            {t.sheetTitle}
          </h2>
          <Button variant="quiet" className="shrink-0" onClick={onClose}>
            {t.close}
          </Button>
        </header>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 py-4 lg:px-6">
          <div className="space-y-2">
            <p>{t.sheetLead}</p>
            <p className="text-mute">{t.sheetFrom(nameOf(trip.currentPoiId), trip.currentDay, formatClock(trip.currentMinute))}</p>
            {dropped.length > 0 ? <p className="text-warn">{t.dropped(dropped.join(", "))}</p> : null}
          </div>

          <ReplanForm
            trip={trip}
            pack={pack}
            nameOf={nameOf}
            draft={draft}
            error={fieldError}
            addedPoiIds={review?.addedPoiIds ?? []}
            demoMode={DEMO_MODE}
            assumableNights={initialDraft.noNightPoiIds}
            onChange={edit}
            onSubmit={compute}
          />

          {preview ? (
            <section aria-labelledby={resultId} className="border-t border-line pt-6">
              {outcome === "stale" ? (
                <div className="space-y-3">
                  <h3 id={resultId} tabIndex={-1} className="text-lg font-semibold outline-none">
                    {t.staleTitle}
                  </h3>
                  <p>{t.staleText}</p>
                  <Button onClick={compute}>{t.recomputeAgain}</Button>
                </div>
              ) : review && proposal ? (
                <ReplanPreview
                  headingId={resultId}
                  trip={preview.base.trip}
                  proposal={proposal}
                  review={review}
                  nameOf={nameOf}
                  acceptable={canAccept}
                  withDemoEvents={preview.withDemoEvents}
                  assumedNights={preview.assumedNights}
                />
              ) : preview.result.ok ? null : (
                <ReplanFailure
                  headingId={resultId}
                  failure={preview.result}
                  trip={preview.base.trip}
                  pack={pack}
                  changes={preview.changes}
                  nameOf={nameOf}
                />
              )}
              {outcome === "failed" ? (
                <p role="alert" className="mt-4 text-danger">
                  {t.acceptError}
                </p>
              ) : null}
            </section>
          ) : null}
        </div>

        {preview && proposal && outcome !== "stale" ? (
          <footer className="flex flex-wrap gap-2 border-t border-line px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 lg:px-6">
            {canAccept ? (
              <Button className="flex-1 basis-56" disabled={outcome === "saving"} onClick={() => void accept(preview, proposal)}>
                {outcome === "saving" ? t.accepting : review?.kind === "same" ? t.acceptConditions : review?.kind === "timing" ? t.acceptTiming : t.accept}
              </Button>
            ) : null}
            <Button variant="secondary" className="flex-1 basis-40" disabled={outcome === "saving"} onClick={onClose}>
              {canAccept ? t.reject : t.close}
            </Button>
          </footer>
        ) : null}
      </div>
    </dialog>
  );
}

/** Null when the draft has an invalid field; the form shows which. */
function computePreview(trip: Trip, pack: RegionPack, draft: ReplanDraft): Preview | null {
  const changes = changesFromDraft(trip, draft);
  if (!changes.ok) return null;
  const now = new Date().toISOString();
  const demo = DEMO_MODE ? demoClosures(draft.demoClosedPoiIds, now) : [];
  // Assumptions stay inside this calculation: never stored, never sent, never shown as events.
  const assumed = draft.noNightPoiIds.map((id) => assumedClosure(id, now));
  const events = [...pack.events, ...demo, ...assumed];
  const result = planner.replan(trip, pack, events, changes.changes, now);
  return { base: { trip, events, now }, changes: changes.changes, result, withDemoEvents: demo.length > 0, assumedNights: draft.noNightPoiIds };
}

function asksSomething(draft: ReplanDraft): boolean {
  return draft.avoidPoiIds.length + draft.releasePoiIds.length + draft.noNightPoiIds.length > 0;
}
