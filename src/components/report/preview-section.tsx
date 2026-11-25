"use client";

import { Button } from "@/components/ui/button";
import type { EventCandidate } from "@/domain/contracts";
import { eventTypeLabels, type ReportText } from "@/i18n/report";
import { useLocale } from "@/i18n/use-locale";
import { CandidateEditor } from "./candidate-editor";
import { CANDIDATES_MAX, type DraftErrors } from "./draft-errors";
import type { ExtractionNote } from "./extract-candidates";
import { addCandidate, changeCandidate, removeCandidate } from "./form-actions";
import type { Review } from "./form-store";

const ADD_ID = "report-add";

type PreviewSectionProps = {
  t: ReportText;
  headingId: string;
  candidates: readonly EventCandidate[];
  review: Review;
  /** Why the server refused this report before; empty when it did not. */
  refusal: readonly string[];
  errors: DraftErrors | null;
};

export function PreviewSection({ t, headingId, candidates, review, refusal, errors }: PreviewSectionProps) {
  const locale = useLocale();

  const focusLater = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());

  return (
    <section aria-labelledby={headingId} className="space-y-5 border-t border-line pt-6">
      <div className="space-y-2">
        <h2 id={headingId} tabIndex={-1} className="scroll-my-28 text-xl font-semibold outline-none">
          {t.previewTitle}
        </h2>
        <p className="max-w-prose">{sourceText(review.source, t)}</p>
        {refusal.map((line) => (
          <p key={line} className="max-w-prose break-words text-warn">
            {line}
          </p>
        ))}
        {review.notes.length > 0 ? (
          <ul className="space-y-1 text-warn">
            {review.notes.map((note) => (
              <li key={note}>{noteText(note, t)}</li>
            ))}
          </ul>
        ) : null}
        <p className="max-w-prose text-sm text-mute">{t.previewHint}</p>
      </div>

      {review.resolved.length > 0 ? (
        <div className="space-y-1 border-l-2 border-line pl-3 text-sm">
          <p>{t.resolvedTitle}</p>
          <ul>
            {review.resolved.map((candidate, index) => (
              <li key={index} className="break-words text-mute">
                {eventTypeLabels[locale][candidate.type]}: {candidate.description}
              </li>
            ))}
          </ul>
          <p className="max-w-prose text-mute">{t.resolvedHint}</p>
        </div>
      ) : null}

      {candidates.length === 0 ? <p className="max-w-prose text-mute">{t.noEvents}</p> : null}
      {candidates.map((candidate, index) => (
        <CandidateEditor
          key={index}
          t={t}
          index={index}
          candidate={candidate}
          error={errors?.descriptions[index] ?? null}
          onChange={(patch) => changeCandidate(index, patch)}
          onRemove={() => {
            removeCandidate(index);
            focusLater(ADD_ID);
          }}
        />
      ))}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          id={ADD_ID}
          variant="secondary"
          aria-disabled={candidates.length >= CANDIDATES_MAX}
          className={candidates.length >= CANDIDATES_MAX ? "opacity-50" : undefined}
          onClick={() => {
            if (candidates.length >= CANDIDATES_MAX) return;
            addCandidate();
            focusLater(`candidate-${candidates.length}-type`);
          }}
        >
          {t.eventAdd}
        </Button>
        {candidates.length >= CANDIDATES_MAX ? <p className="text-sm text-mute">{t.eventLimit(CANDIDATES_MAX)}</p> : null}
      </div>
    </section>
  );
}

function sourceText(source: Review["source"], t: ReportText): string {
  const text: Record<Review["source"], string> = {
    device: t.sourceDevice,
    server: t.sourceServer,
    keywords: t.sourceKeywords,
    manual: t.sourceManual,
    edited: t.sourceEdited,
  };
  return text[source];
}

function noteText(note: ExtractionNote, t: ReportText): string {
  const text: Record<ExtractionNote, string> = {
    device_failed: t.noteDeviceFailed,
    device_malformed: t.noteDeviceMalformed,
    device_cut: t.noteDeviceCut,
    numbers_dropped: t.noteNumbersDropped,
    offline: t.noteOffline,
    server_not_configured: t.noteServerNotConfigured,
    server_limited: t.noteServerLimited,
    server_failed: t.noteServerFailed,
    cancelled: t.noteCancelled,
  };
  return text[note];
}
